"""Rear-door loading of rigid, axis-aligned boxes (mm and kg).

X increases from front wall to rear door. The door is centred in Y, with its
sill at Z=0. Horizontal side clearance applies to the moving jaws, overhead
clearance to the tool. The reverse of a certified loading path is the removal
path; wall-to-wall cargo restraint and dynamic vehicle loads are outside this model.
"""
from math import ceil, floor
from time import perf_counter

from static_load import StabilityState


def _expired(deadline):
    return deadline is not None and perf_counter() >= deadline


def _cargo_limit(case):
    truck = case["truck"]
    return truck["payload_kg"] - truck.get("carrier_kg", 0)


def _dims(unit, orientation):
    return tuple(unit["dims_mm"]["XYZ".index(axis)] for axis in orientation)


def _rect(p):
    return (p["x"], p["y"], p["z"], p["x"] + p["dx"], p["y"] + p["dy"], p["z"] + p["dz"])


def _hits(a, b):
    return all(a[i] < b[i+3] and b[i] < a[i+3] for i in range(3))


def _sweep(case, p):
    t, e = case["truck"], case["equipment"]
    x, y, z, _, yy, zz = _rect(p)
    return (x, y-e["grip_side_mm"], z, t["length_mm"], yy+e["grip_side_mm"], zz+e["grip_top_mm"])


def _obstacles(case):
    return list(case["truck"].get("obstacles", ())) + list(case.get("obstacles", ()))


def _kinematic(case, u, p):
    t, e = case["truck"], case["equipment"]
    if (p["id"] != u["id"] or p["orientation"] not in u["orientations"]
            or sorted(p["orientation"]) != ["X", "Y", "Z"]
            or (p["dx"], p["dy"], p["dz"]) != _dims(u, p["orientation"])):
        return "orientation"
    if (min(p["dx"],p["dy"],p["dz"]) <= 0 or u["weight_kg"] <= 0
            or (u.get("top_load_kg") is not None and u["top_load_kg"] < 0)):
        return "invalid_unit"
    if (u["weight_kg"] > e["robot_max_kg"]
            or u["weight_kg"] + e.get("agv_carrier_kg", 0) > e["agv_max_kg"]):
        return "equipment"
    if any(a > b for a,b in zip((p["dx"],p["dy"],p["dz"]), e["robot_max_dims_mm"])):
        return "equipment"
    wall = t["wall_mm"]
    x,y,z,xx,yy,zz = _rect(p)
    if (x < wall or y < wall or z < 0 or xx > t["length_mm"]-wall
            or yy > t["width_mm"]-wall or zz > t["height_mm"]):
        return "bounds"
    sweep = _sweep(case,p)
    jamb = max(0., (t["width_mm"] - t["door_width_mm"]) / 2)
    if (sweep[1] < jamb or sweep[4] > t["width_mm"]-jamb
            or sweep[5] > min(t["door_height_mm"], t["height_mm"])):
        return "door"
    if any(_hits(sweep, _rect(b)) for b in _obstacles(case)):
        return "obstacle"
    return None


def _pair(gap, a, b):
    """Disjoint boxes can touch vertically; horizontally adjacent ones need gap."""
    if a[2] >= b[5] or b[2] >= a[5]:
        return None
    if _hits(a,b):
        return "overlap"
    if not (a[3]+gap <= b[0] or b[3]+gap <= a[0] or a[4]+gap <= b[1] or b[4]+gap <= a[1]):
        return "gap"
    return None


def _contact(p, q):
    if p["z"] != q["z"]+q["dz"]:
        return None
    x, y = max(p["x"],q["x"]), max(p["y"],q["y"])
    xx, yy = min(p["x"]+p["dx"],q["x"]+q["dx"]), min(p["y"]+p["dy"],q["y"]+q["dy"])
    return (q["id"], x,y,xx,yy) if x < xx and y < yy else None


def _support(case, p, rects):
    if p["z"] == 0:
        return True
    area = sum((xx-x)*(yy-y) for _,x,y,xx,yy in rects)
    cx,cy = 2*p["x"]+p["dx"],2*p["y"]+p["dy"]
    return (area >= case.get("min_support", .8)*p["dx"]*p["dy"]
            and any(2*x<=cx<=2*xx and 2*y<=cy<=2*yy for _,x,y,xx,yy in rects))


def _physical(state, u, p, contacts, commit):
    return state.try_box(u["id"], p["x"],p["y"],p["z"],p["dx"],p["dy"],p["dz"],contacts,
                         weight=u["weight_kg"], max_load=u.get("top_load_kg"), commit=commit)


def _append(case, fixed, state, u, p, commit):
    reason = _kinematic(case,u,p)
    if reason:
        return reason
    r, sweep = _rect(p), _sweep(case,p)
    contacts = []
    for old, q in fixed:
        s = _rect(q)
        reason = _pair(case["truck"]["gap_mm"],r,s)
        if reason:
            return reason
        if _hits(sweep,s):
            return "path"
        contact = _contact(p,q)
        if _contact(q,p):
            return "support_precedence"
        if contact:
            contacts.append(contact)
        # Later stops may not block extraction of an earlier stop, including
        # boxes above it that would lose their support upon its removal.
        if u["stop"] > old["stop"] and (contact or _hits(_sweep(case,q),r)):
            return "unload_order"
    if not _support(case,p,contacts):
        return "support"
    if not _physical(state,u,p,contacts,commit):
        return "stability"
    return None


def _seed(case, fixed, deadline=None):
    state = StabilityState(1000)
    loaded, keys, mass = [], set(), 0.
    if _cargo_limit(case) < 0:
        return loaded,state,mass,"payload"
    for u,p in fixed:
        if _expired(deadline):
            return loaded,state,mass,"timeout"
        if u["id"] in keys:
            return loaded,state,mass,"duplicate_id"
        mass += u["weight_kg"]
        if mass > _cargo_limit(case) + 1e-9:
            return loaded,state,mass,"payload"
        reason = _append(case,loaded,state,u,p,True)
        if _expired(deadline):
            return loaded,state,mass,"timeout"
        if reason:
            return loaded,state,mass,reason
        loaded.append((u,p))
        keys.add(u["id"])
    return loaded,state,mass,None


def ready_pose(case, unit, pose, fixed, deadline=None):
    """fixed is the executed prefix, in execution order. No inputs are mutated."""
    loaded,state,mass,error = _seed(case,fixed,deadline)
    if error or _expired(deadline) or mass+unit["weight_kg"] > _cargo_limit(case)+1e-9:
        return False
    if any(u["id"] == unit["id"] for u,_ in loaded):
        return False
    valid = _append(case,loaded,state,unit,pose,False) is None
    return valid and not _expired(deadline)


def _validate(case, units, poses, deadline=None, witness=None):
    by_id = {u["id"]:u for u in units}
    by_pose = {p["id"]:p for p in poses}
    deps = {k:set() for k in by_pose}
    if _expired(deadline):
        return deps,"timeout"
    if len(by_id)!=len(units) or len(by_pose)!=len(poses) or set(by_id)!=set(by_pose):
        return deps,"id_mismatch"
    if sum(u["weight_kg"] for u in units) > _cargo_limit(case)+1e-9:
        return deps,"payload"
    prior = []
    contacts = {k:[] for k in by_pose}
    for p in poses:
        if _expired(deadline):
            return deps,"timeout"
        k = p["id"]
        error = _kinematic(case,by_id[k],p)
        if error:
            return deps,error
        r, sweep = _rect(p), _sweep(case,p)
        for q,s,other_sweep in prior:
            j = q["id"]
            error = _pair(case["truck"]["gap_mm"],r,s)
            if error:
                return deps,error
            # q occupies the path to p -> p must be inserted before q.
            if _hits(sweep,s):
                deps[j].add(k)
            if _hits(other_sweep,r):
                deps[k].add(j)
            for upper,lower in ((p,q),(q,p)):
                contact = _contact(upper,lower)
                if contact:
                    deps[upper["id"]].add(lower["id"])
                    contacts[upper["id"]].append(contact)
        prior.append((p,r,sweep))
    for key,p in by_pose.items():
        if not _support(case,p,contacts[key]):
            return deps,"support"
        if any(by_id[pred]["stop"] < by_id[key]["stop"] for pred in deps[key]):
            return deps,"unload_order"

    # A loading certificate ordered from last delivery stop to first reverses
    # into a valid unloading sequence whose remaining stacks are these same
    # already-verified prefixes. Within a stop, try other ready nodes if needed.
    state = StabilityState(1000)
    todo, done = dict(by_pose), set()
    loading_order = []
    while todo:
        if _expired(deadline):
            return deps,"timeout"
        stop = max(by_id[k]["stop"] for k in todo)
        available = [k for k in todo if by_id[k]["stop"] == stop and deps[k] <= done]
        if not available:
            return deps,"dependency_cycle"
        for k in available:
            feasible = _physical(state,by_id[k],todo[k],contacts[k],True)
            if _expired(deadline):
                return deps,"timeout"
            if feasible:
                break
        else:
            return deps,"stability"
        done.add(k)
        loading_order.append(k)
        del todo[k]
    if _expired(deadline):
        return deps,"timeout"
    feasible = state.verify()
    # Verification can include a native LP solve. Discard a late answer even
    # when the non-preemptible call itself has already finished successfully.
    if _expired(deadline):
        return deps,"timeout"
    if not feasible:
        return deps,"stability"
    if witness is not None:
        witness.extend(reversed(loading_order))
    return deps,None


def validate_layout(case, units, poses, deadline=None):
    """Validate a matching subset of units and poses, independent of list order."""
    return _validate(case,list(units),list(poses),deadline)


def certified_unload(case, units, poses, deadline=None):
    """Return the verified removal order, starting with the earliest delivery stop."""
    removal = []
    _, reason = _validate(case, list(units), list(poses), deadline, removal)
    if reason:
        raise ValueError(reason)
    return removal


def _ranked(case,u,fixed,strategy,deadline,reserved):
    t,e = case["truck"],case["equipment"]
    wall,gap = t["wall_mm"], t["gap_mm"]
    jamb = max(0., (t["width_mm"]-t["door_width_mm"])/2)
    ymin = max(wall, jamb+e["grip_side_mm"])
    # Anchor to integer millimetres even for an odd-width centred opening.
    ymin = ceil(ymin)
    ymax = floor(t["width_mm"]-max(wall,jamb+e["grip_side_mm"]))
    boxes = [p for _,p in fixed]
    objects = boxes + list(_obstacles(case))
    reserved_poses = [q for _,q in reserved]
    extents = tuple(max((p[a]+p["d"+a] for p in boxes),default=0) for a in "xyz")
    options = []
    seen_dims = set()
    same_rows = {(p["y"],p["z"],p["dy"]) for old,p in fixed if old["sku"] == u["sku"]}
    for orientation in u["orientations"]:
        dims = _dims(u,orientation)
        if dims in seen_dims:
            continue
        seen_dims.add(dims)
        dx,dy,dz = dims
        sep = max(gap,e["grip_side_mm"])
        xs, ys, zs = {wall}, {ymin}, {0}
        for q in objects + reserved_poses:
            x,y,z,xx,yy,zz = _rect(q)
            xs.update((x, xx-dx, xx+gap, x-dx-gap))
            ys.update((y, yy-dy, yy+sep, y-dy-sep))
        zs.update(q["z"]+q["dz"] for q in boxes)
        top = min(t["height_mm"],t["door_height_mm"])-e["grip_top_mm"]
        xs = sorted(a for a in xs if wall<=a<=t["length_mm"]-wall-dx)
        ys = sorted(a for a in ys if ymin<=a<=ymax-dy)
        zs = sorted(a for a in zs if 0<=a<=top-dz)
        for x in xs:
            for y in ys:
                if _expired(deadline):
                    return [],"timeout"
                for z in zs:
                    bounds = max(extents[0],x+dx), max(extents[1],y+dy), max(extents[2],z+dz)
                    volume = (bounds[0]-wall)*(bounds[1]-ymin)*bounds[2]
                    score = ((z, bool(same_rows) and (y,z,dy) not in same_rows, y,x,volume)
                             if strategy=="rows" else (bounds[0],bounds[2],volume,z,x,y))
                    options.append((score,{"id":u["id"],"x":x,"y":y,"z":z,
                                           "dx":dx,"dy":dy,"dz":dz,"orientation":orientation}))
    options.sort(key=lambda item:item[0])
    return options,None


def plan_layout(case, units, fixed=(), deadline=None, strategy="compact", reserved=()):
    """Append to a frozen execution prefix. Failure returns that valid prefix
    plus any feasible new steps already found, with a bounded-search reason.
    The returned poses exclude reserved slots. A reserved slot provides no
    support and occupies no current sweep volume, but a new box must remain
    clear of its final volume and horizontal gap. The caller validates the
    whole manifest after recombining those slots. deadline is absolute.
    """
    if strategy not in ("compact","rows"):
        raise ValueError("unknown packing strategy")
    loaded,state,mass,reason = _seed(case,fixed,deadline)
    poses = [p for _,p in loaded]
    if reason:
        return poses,reason
    keys = {u["id"] for u,_ in loaded}
    reserved = tuple(reserved)
    reserved_keys = {u["id"] for u,_ in reserved}
    if (len(reserved_keys) != len(reserved) or reserved_keys & keys
            or any(u["id"] != p["id"] for u,p in reserved)):
        return poses,"invalid_reservation"
    reserved_rects = [_rect(p) for _,p in reserved]
    gap = case["truck"]["gap_mm"]
    if any(_pair(gap,_rect(p),r) for _,p in loaded for r in reserved_rects):
        return poses,"reserved_conflict"
    for u in units:
        if _expired(deadline):
            return poses,"timeout"
        if u["id"] in keys or u["id"] in reserved_keys:
            return poses,"duplicate_id"
        if mass+u["weight_kg"] > _cargo_limit(case)+1e-9:
            return poses,"payload"
        options,reason = _ranked(case,u,loaded,strategy,deadline,reserved)
        if reason:
            return poses,reason
        if not options:
            return poses,"no_candidate"
        for _,p in options:
            if _expired(deadline):
                return poses,"timeout"
            rect = _rect(p)
            if any(_pair(gap,rect,r) for r in reserved_rects):
                continue
            reason = _append(case,loaded,state,u,p,True)
            if _expired(deadline):
                return poses,"timeout"
            if reason is None:
                break
        else:
            return poses,"no_placement"
        loaded.append((u,p))
        keys.add(u["id"])
        poses.append(p)
        mass += u["weight_kg"]
    _, reason = _validate(case,[u for u,_ in loaded],poses,deadline)
    return poses,reason
