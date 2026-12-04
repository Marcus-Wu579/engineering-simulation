"""Independent replay of a truck simulation's recorded events and confirmed geometry.

Does not invoke either scheduling or layout search. Time is in simulation seconds.
The shared static-load solver is used only to verify vertical equilibrium.
"""
from collections import defaultdict, deque
from math import isclose, isfinite, prod

from static_load import StabilityState


def _check(condition, message):
    if not condition:
        raise AssertionError(message)


def _bounds(pose):
    return tuple((pose[a],pose[a]+pose["d"+a]) for a in "xyz")


def _intersection(a,b):
    return all(max(lo,left)<min(hi,right) for (lo,hi),(left,right) in zip(a,b))


def _corridor(box,truck,equipment):
    (x,_),(y,yy),(z,zz) = box
    side = equipment["grip_side_mm"]
    return ((x,truck["length_mm"]),(y-side,yy+side),(z,zz+equipment["grip_top_mm"]))


def _geometry(case, catalog, placements):
    truck,equip = case["truck"],case["equipment"]
    wall,gap = truck["wall_mm"],truck["gap_mm"]
    jamb = (truck["width_mm"]-truck["door_width_mm"])/2
    obstacles = [_bounds(o) for o in (*truck.get("obstacles",()),*case.get("obstacles",()))]
    state = StabilityState(1000)
    loaded = []
    mass = truck.get("carrier_kg",0)
    threshold = case.get("min_support",.8)
    volume = 0
    for p in placements:
        key = p["id"]
        u = catalog[key]
        orient = p["orientation"]
        _check(orient in u["orientations"],f"{key}: prohibited orientation")
        dims = tuple(p["d"+a] for a in "xyz")
        _check(dims==tuple(u["dims_mm"]["XYZ".index(a)] for a in orient),f"{key}: dimensions changed")
        _check(all(type(p[a]) is int for a in ("x","y","z","dx","dy","dz")),f"{key}: expected integer mm")
        _check(all(a<=b for a,b in zip(dims,equip["robot_max_dims_mm"])),f"{key}: gripper size")
        _check(u["weight_kg"]<=equip["robot_max_kg"],f"{key}: robot load")
        _check(u["weight_kg"]+equip.get("agv_carrier_kg",0)<=equip["agv_max_kg"],f"{key}: AGV load")
        b = _bounds(p)
        (x,xx),(y,yy),(z,zz) = b
        _check(wall<=x<xx<=truck["length_mm"]-wall and wall<=y<yy<=truck["width_mm"]-wall
               and 0<=z<zz<=truck["height_mm"],f"{key}: cargo bounds")
        swept = _corridor(b,truck,equip)
        _check(jamb<=swept[1][0] and swept[1][1]<=truck["width_mm"]-jamb and
               swept[2][1]<=truck["door_height_mm"],f"{key}: door clearance")
        _check(not any(_intersection(swept,o) for o in obstacles),f"{key}: obstacle on loading path")
        contacts = []
        for old_key,old in loaded:
            _check(not _intersection(swept,old),f"{key}: rear-door path crosses {old_key}")
            if max(z,old[2][0])<min(zz,old[2][1]):
                _check(any(old[j][0]-b[j][1]>=gap or b[j][0]-old[j][1]>=gap for j in (0,1)),
                       f"{key}: insufficient horizontal clearance from {old_key}")
            left,right = max(x,old[0][0]),min(xx,old[0][1])
            front,back = max(y,old[1][0]),min(yy,old[1][1])
            touches = left<right and front<back
            _check(not (touches and zz==old[2][0]),f"{key}: inserted beneath confirmed cargo")
            if touches and z==old[2][1]:
                contacts.append((old_key,left,front,right,back))
            if u["stop"]>catalog[old_key]["stop"]:
                _check(not ((touches and z==old[2][1]) or _intersection(b,_corridor(old,truck,equip))),
                       f"{key}: blocks earlier unloading stop {old_key}")
        if z:
            area = sum((c-a)*(d-b0) for _,a,b0,c,d in contacts)
            _check(area>=threshold*dims[0]*dims[1] and any(2*a<=x+xx<=2*c and 2*b0<=y+yy<=2*d
                   for _,a,b0,c,d in contacts),f"{key}: unsupported base")
        _check(state.try_box(key,x,y,z,*dims,contacts,weight=u["weight_kg"],
                             max_load=u["top_load_kg"],commit=True),f"{key}: stack equilibrium/load")
        mass += u["weight_kg"]
        _check(mass<=truck["payload_kg"]+1e-9,f"{key}: truck payload including carriers")
        volume += prod(dims)
        loaded.append((key,b))
    _check(state.verify(),"independent final static equilibrium check")
    return volume,mass


def _replay(case,units,result,cap):
    _check(type(cap) is int and cap>=0,"invalid buffer capacity")
    catalog = {u["id"]:u for u in units}
    _check(len(catalog)==len(units),"repeated manifest ID")
    status = result["status"]
    _check(status in ("complete","blocked","incomplete"),"no accepted execution to audit")
    poses, ids = result["placements"],result["loaded_ids"]
    _check([p["id"] for p in poses]==ids and len(set(ids))==len(ids) and set(ids)<=catalog.keys(),
           "confirmed pose IDs differ from loaded IDs or manifest")
    missing = result["remaining_ids"]
    _check(len(missing)==len(set(missing)) and set(missing)==catalog.keys()-set(ids),"remaining IDs inconsistent")
    _check(status!="complete" or not missing,"complete status with outstanding units")
    volume,mass = _geometry(case,catalog,poses)

    queue,buffer,unparked = deque(),set(),set()
    intervals = defaultdict(list)
    upstream = defaultdict(dict)
    events = result["events"]
    m = result["metrics"]
    signed = []
    command = None
    phase_index = 0
    finished = 0.
    buffered_peak = parked = checks = version = 0
    arrived = set()
    stages = ("handoff","robot","confirm")
    resource_for = {"pick":"pick","assemble":"assemble","agv":"agv","arrive_gate":"gate",
                    "buffer_in":"gate","buffer_out":"gate","wait_arrival":"loader","wait_buffer":"loader",
                    **{k:k for k in stages}}
    previous_start = -1.
    for event in events:
        name,key = event["type"],event["id"]
        start,end = event["start_s"],event["end_s"]
        _check(isfinite(start) and isfinite(end) and previous_start<=start<=end and start>=0 and
               isclose(event["time_s"],end,abs_tol=1e-8),"invalid event time or ordering")
        previous_start = start
        if key is not None:
            _check(key in catalog,f"unknown event ID {key}")
        resource = event["resource"]
        _check(resource==resource_for.get(name),f"{name}: incorrect resource")
        if resource and start<end:
            intervals[resource].append((start,end,key))
        if name in ("buffer_in","buffer_out","handoff") and start<end:
            intervals["gate_and_handoff"].append((start,end,key))
        if name in ("buffer_in","buffer_out"):
            expected = case["timing"].get("buffer_move_s",0.)
            _check(isclose(start+expected,end,abs_tol=1e-7),f"{key}: incorrect buffer transfer time")
        _check(end<=m["clock_s"]+1e-8,f"{key}: event beyond simulation cutoff")
        if name in ("pick","assemble","agv"):
            _check(name not in upstream[key],f"{key}: repeated {name}")
            if name=="assemble":
                _check(catalog[key]["assemble"],f"{key}: unexpected assembly")
            prior_name = (("assemble" if catalog[key]["assemble"] else "pick") if name=="agv"
                          else "pick" if name=="assemble" else None)
            if prior_name:
                prev = upstream[key].get(prior_name)
                _check(prev and prev[1]<=start and not prev[2],f"{key}: {name} started before {prior_name}")
            duration = case["timing"][name+"_s"]
            planned_end = event.get("scheduled_end_s",end)
            _check(isclose(planned_end,start+duration,abs_tol=1e-7),f"{key}: incorrect {name} duration")
            upstream[key][name] = (start,end,event.get("interrupted",False))
        elif name=="arrive_gate":
            _check(key not in arrived and start==end,f"{key}: duplicate/invalid arrival")
            if m.get("arrival_boundary","upstream")!="truck_gate":
                agv = upstream[key].get("agv")
                _check(agv and not agv[2] and isclose(agv[1],start,abs_tol=1e-7),f"{key}: missing AGV delivery")
            arrived.add(key)
            queue.append(key)
        elif name=="buffer_in":
            _check(queue and queue.popleft()==key and key not in buffer,f"{key}: illegal buffer entry")
            buffer.add(key)
            parked += 1
            buffered_peak = max(buffered_peak,len(buffer))
            _check(buffered_peak<=cap,"side buffer capacity exceeded")
        elif name=="buffer_out":
            _check(key in buffer,f"{key}: absent from side buffer")
            buffer.remove(key)
            unparked.add(key)
        elif name=="repair_commit":
            _check(command is None and event["previous_version"]==version and event["version"]==version+1,
                   "stale repair")
            version += 1
        elif name=="dispatch":
            _check(command is None and key not in signed and key in arrived and event["version"]==version,
                   f"{key}: command issued for wrong state")
            if key in unparked:
                unparked.remove(key)
            else:
                _check(queue and queue.popleft()==key,f"{key}: bypassed FIFO")
            _check(event["pose"]["id"]==key,f"{key}: command pose mismatch")
            command,finished,phase_index = event,end,0
        elif name in stages:
            _check(command and key==command["id"] and event["version"]==version and phase_index<len(stages)
                   and name==stages[phase_index] and start>=finished and command["slot_id"]==event["slot_id"],
                   f"{key}: out-of-sequence {name}")
            _check(isclose(start+case["timing"][name+"_s"],end,abs_tol=1e-7),f"{key}: incorrect {name} duration")
            phase_index += 1
            finished = end
        elif name=="loaded":
            _check(command and key==command["id"] and phase_index==len(stages) and
                   isclose(start,finished,abs_tol=1e-7) and command["slot_id"]==event["slot_id"] and
                   event["previous_version"]==version and event["version"]==version+1,f"{key}: invalid confirmation")
            _check(len(signed)<len(poses) and command["pose"]==poses[len(signed)],f"{key}: frozen pose mismatch")
            signed.append(key)
            version += 1
            command = None
        else:
            _check(name in ("wait_arrival","wait_buffer","repair_rejected"),f"unrecognized event {name}")

    _check(signed==ids and command is None and version==result["version"],"event confirmations differ from frozen result")
    _check(not unparked,"buffer retrieval lacks dispatch")
    if "side_buffer" in m:
        _check(set(m["side_buffer"])==buffer,"reported side-buffer contents differ from replay")
    if status=="complete":
        _check(not buffer and not queue,"complete run left waiting cargo")
    for resource,periods in intervals.items():
        last_end = 0.
        for left,right,key in sorted(periods):
            _check(left>=last_end-1e-8,f"{key}: simultaneous reservations on {resource}")
            last_end = right
            checks += 1
    _check(m["loaded_count"]==len(ids) and m["loaded_volume_mm3"]==volume,"count or volume metric mismatch")
    _check(m["buffer_peak"]==buffered_peak and m["buffer_moves"]==parked,"buffer metrics mismatch")
    if status=="complete":
        _check(isclose(m["makespan_s"],m["clock_s"],abs_tol=1e-7) and
               isclose(m["clock_s"],finished,abs_tol=1e-7),"makespan mismatch")
    else:
        _check(m["makespan_s"] is None,"partial run reported a finished makespan")
    return {"status":status,"loaded_count":len(ids),"remaining_count":len(missing),
            "loaded_volume_mm3":volume,"gross_payload_kg":mass,"events_checked":len(events),
            "resource_intervals_checked":checks,"buffer_peak":buffered_peak,"buffer_moves":parked}


def audit(case,units,result,cap):
    """Verify a complete or stopped run; raise AssertionError on the first discrepancy."""
    try:
        return _replay(case,units,result,cap)
    except (KeyError,IndexError,TypeError,ValueError) as error:
        raise AssertionError(f"Malformed replay: {error}") from error
