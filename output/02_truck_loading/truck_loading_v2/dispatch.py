"""Single-lane truck loading, with a FIFO gate and an optional physical side buffer.

arrivals are (release time in simulation seconds, physical unit id). By default a
release starts the upstream picking pipeline. arrival_boundary='truck_gate'
instead means the vehicle has already delivered the unit; upstream times then
do not apply. Output decisions measure real CPU/wall latency separately from
the reproducible material-flow clock. Successful loading reserves the gate,
robot and confirmation in sequence; only confirmation changes the frozen load.
"""
from collections import deque
from itertools import chain
from math import isfinite
from time import perf_counter

from geometry import plan_layout, ready_pose, validate_layout


def _signature(unit):
    # Equivalent physical units must share unloading destination, handling rules,
    # contents and ratings. Extra manifest fields conservatively narrow exchange.
    return {key: value for key, value in unit.items() if key != "id"}


def _finite_duration(value):
    return type(value) in (int, float) and isfinite(value) and value >= 0


def _event(stage, start, finish, key=None, resource=None, **details):
    return {"type": stage, "stage": stage, "id": key, "start_s": start,
            "end_s": finish, "time_s": finish, "resource": resource, **details}


def valid_confirmation(command, receipt, current_version, loaded_ids):
    """A receipt may acknowledge only its issued unit and the still-current version."""
    return (isinstance(command, dict) and isinstance(receipt, dict)
            and type(command.get("version")) is int and type(receipt.get("version")) is int
            and command["version"] == receipt["version"] == current_version
            and command.get("id") is not None and command["id"] == receipt.get("id")
            and command["id"] not in loaded_ids)


def _gate_schedule(arrivals, units, timing, boundary, events):
    """Separate single-server FIFO queues. Assembly-free units bypass assembly."""
    jobs = [(release, seq, key) for seq, (release, key) in enumerate(arrivals)]
    jobs.sort()
    if boundary != "truck_gate":
        for stage, field in (("pick", "pick_s"), ("assemble", "assemble_s"), ("agv", "agv_s")):
            free = 0.0
            next_jobs = []
            for release, seq, key in jobs:
                if stage == "assemble" and not units[key].get("assemble", False):
                    next_jobs.append((release, seq, key))
                    continue
                start = max(release, free)
                free = start + timing[field]
                events.append(_event(stage, start, free, key, stage, queued_s=start-release))
                next_jobs.append((free, seq, key))
            jobs = sorted(next_jobs)
    for arrival, seq, key in jobs:
        events.append(_event("arrive_gate", arrival, arrival, key, "gate"))
    return deque(jobs)


def simulate(case, units, poses, arrivals, policy="hybrid", buffer_capacity=0, repair_budget_ms=200):
    """Return a JSON-ready plan execution and trace. Inputs are never mutated."""
    events, confirmed, fixed = [], [], []
    decisions = []
    metrics = {"makespan_s": None, "loaded_count": 0, "repairs": 0, "repair_attempts": 0,
               "repair_timeouts": 0, "reorder_only": 0, "equivalent_swaps": 0, "waits": 0,
               "wait_s": 0., "buffer_peak": 0, "fifo_peak": 0, "buffer_moves": 0, "decision_ms": decisions,
               "loaded_volume_mm3": 0, "clock_s": 0.}
    clock = 0.
    revision = 0
    manifest, loaded = {}, set()

    def finish(status, reason="", code=""):
        # Event ordering is stable at equal timestamps and replay can also use end_s.
        if status != "complete":
            # Planned upstream service beyond a stopped simulation is not execution.
            events[:] = [e for e in events if e["start_s"] <= clock]
            for e in events:
                if e["end_s"] > clock:
                    e["scheduled_end_s"] = e["end_s"]
                    e["end_s"] = e["time_s"] = clock
                    e["interrupted"] = True
        events.sort(key=lambda e: e["start_s"])
        metrics["loaded_count"] = len(confirmed)
        metrics["clock_s"] = clock
        if status == "complete":
            metrics["makespan_s"] = clock
        return {"status": status, "reason": reason, "reason_code": code or status, "policy": policy, "version": revision,
                "loaded_ids": [p["id"] for p in confirmed], "placements": confirmed,
                "remaining_ids": [key for key in manifest if key not in loaded],
                "events": events, "metrics": metrics}

    try:
        if policy not in ("fixed","online","repair","hybrid"):
            return finish("invalid", "unknown policy")
        if type(buffer_capacity) is not int or buffer_capacity < 0 or not _finite_duration(repair_budget_ms):
            return finish("invalid", "invalid buffer capacity or repair time budget")
        boundary = case.get("arrival_boundary", "upstream")
        if boundary not in ("upstream", "pick_release", "truck_gate"):
            return finish("invalid", "arrival_boundary must be upstream or truck_gate")
        metrics["arrival_boundary"] = boundary
        timing = case["timing"]
        if any(not _finite_duration(timing.get(field)) for field in
               ("pick_s","assemble_s","agv_s","handoff_s","robot_s","confirm_s")):
            return finish("invalid", "missing or invalid stage duration")
        buffer_move = timing.get("buffer_move_s", 0.)
        buffer_wait = timing.get("buffer_wait_s", timing["agv_s"])
        local_limit = case.get("repair_neighborhood_limit",6)
        if type(local_limit) is not int or not 1 <= local_limit <= 6 or not _finite_duration(buffer_wait):
            return finish("invalid","invalid repair neighborhood or buffer wait")
        metrics.update(neighborhood_limit=local_limit, buffer_wait_s=buffer_wait, timed_buffer_waits=0)
        if not _finite_duration(buffer_move):
            return finish("invalid", "invalid buffer move duration")
        manifest = {u["id"]: u for u in units}
        slots = {p["id"]: dict(p) for p in poses}
        if len(manifest) != len(units) or len(slots) != len(poses) or set(slots) != set(manifest):
            return finish("invalid", "nominal pose ids must match the unique manifest ids")
        releases = list(arrivals)
        seen = set()
        for release, key in releases:
            if key not in manifest or key in seen or not _finite_duration(release):
                return finish("invalid", "unknown, duplicate or invalid arrival")
            seen.add(key)
        # Admission is identical for all four baselines. The online decision
        # function below receives only the gate unit and the confirmed geometry.
        dag, reason = validate_layout(case, units, poses)
        if reason:
            return finish("invalid", str(reason))
        jobs = _gate_schedule(releases, manifest, timing, boundary, events)
        gate_times = {key:release for release,_,key in jobs}
        metrics["missing_ids"] = [k for k in manifest if k not in seen]
    except (AttributeError, KeyError, TypeError, ValueError) as exc:
        return finish("invalid", str(exc))

    order = list(slots)
    done_slots = set()
    owner = {s:s for s in order}
    park_until = {}
    fifo, buffer = deque(), []

    def at_slot(key, slot_id):
        return dict(slots[slot_id], id=key)

    def permitted(key, slot_id):
        return dag.get(slot_id, set()) <= done_slots and ready_pose(case, manifest[key], at_slot(key, slot_id), fixed)

    def online_pose(key):
        result, error = plan_layout(case,[manifest[key]],fixed=fixed,strategy="compact")
        if error or len(result) != len(fixed)+1:
            return None
        pose = next((p for p in result if p["id"] == key), None)
        if pose is None or not ready_pose(case, manifest[key], pose, fixed):
            return None
        return dict(pose)

    def repair(key, deadline, base_version):
        """Alter only a bounded unconfirmed predecessor closure; reserve all outside slots."""
        metrics["repair_attempts"] += 1
        began = perf_counter()
        # Rebuild all nominal positions and dependencies using *physical* IDs.
        # owner is a bijection, including the slots vacated by prior SKU substitutions.
        by_unit = {owner[s]:dict(slots[s],id=owner[s]) for s in order}
        pred = {owner[s]:{owner[t] for t in dag[s]} for s in order}
        region, frontier = set(), [key]
        reason = "no feasible local replacement"
        while frontier and len(region) <= local_limit:
            k = frontier.pop()
            if k not in loaded and k not in region:
                region.add(k)
                frontier.extend(sorted(pred[k]-loaded-region, reverse=True))
        frozen_outside = [k for k in by_unit if k not in loaded and k not in region]
        details = {"neighborhood_ids":[k for k in by_unit if k in region],
                   "frozen_unloaded_count":len(frozen_outside), "frozen_loaded_count":len(loaded),
                   "requested_id":key, "strategies_tried":[], "budget_ms":repair_budget_ms}
        if len(region) <= local_limit:
            # The current head must go first, original relative ordering stays as
            # a preference for other members of the local neighborhood.
            local = [manifest[key]]+[manifest[k] for k in by_unit if k in region and k!=key]
            reserved = [(manifest[k],by_unit[k]) for k in frozen_outside]
            for strategy in ("keep","compact","rows"):
                if perf_counter() >= deadline:
                    break
                if strategy == "keep" and not pred[key] <= loaded:
                    continue
                details["strategies_tried"].append(strategy)
                candidate = dict(by_unit)
                if strategy != "keep":
                    result,error = plan_layout(case,local,fixed=fixed,deadline=deadline,
                                               strategy=strategy,reserved=reserved)
                    if error or len(result) != len(fixed)+len(region):
                        reason = str(error or "incomplete neighborhood")
                        continue
                    updated = {p["id"]:p for p in result}
                    if set(updated) != loaded|region or any(updated[p["id"]] != p for p in confirmed):
                        reason = "frozen placement mismatch"
                        continue
                    candidate.update((k,dict(updated[k])) for k in region)
                if perf_counter() >= deadline:
                    break
                new_dag,error = validate_layout(case, list(manifest.values()), list(candidate.values()), deadline=deadline)
                if error:
                    reason = str(error)
                    continue
                checked = set()
                prefix = []
                for p in confirmed:
                    k = p["id"]
                    if (perf_counter() >= deadline or candidate[k] != p or
                        not new_dag[k] <= checked or not ready_pose(case,manifest[k],p,prefix,deadline=deadline)):
                        break
                    checked.add(k)
                    prefix.append((manifest[k],p))
                if checked != loaded or not new_dag[key] <= checked or not ready_pose(case,manifest[key],candidate[key],prefix,deadline=deadline):
                    reason = "invalid execution prefix or inaccessible head"
                    continue
                # Certify an executable continuation from the *actual* frozen
                # prefix, not merely some topological order from an empty truck.
                execution = [p["id"] for p in confirmed]+[key]
                prefix.append((manifest[key],candidate[key]))
                checked.add(key)
                while len(checked)<len(manifest) and perf_counter()<deadline:
                    options = [k for k in by_unit if k not in checked and new_dag[k] <= checked]
                    options.sort(key=lambda k:-manifest[k]["stop"])
                    choice = next((k for k in options if perf_counter()<deadline and
                                   ready_pose(case,manifest[k],candidate[k],prefix,deadline=deadline)),None)
                    if choice is None:
                        break
                    checked.add(choice)
                    execution.append(choice)
                    prefix.append((manifest[choice],candidate[choice]))
                if len(checked) != len(manifest):
                    reason = "no certified continuation of the frozen prefix"
                    continue
                if revision != base_version or perf_counter() >= deadline:
                    break
                details["moved_ids"] = [k for k in by_unit if candidate[k] != by_unit[k]]
                details["elapsed_ms"] = (perf_counter()-began)*1000
                details["moved_from"] = {k:by_unit[k] for k in details["moved_ids"]}
                details["moved_to"] = {k:candidate[k] for k in details["moved_ids"]}
                details["reserved_ids"] = frozen_outside
                details["completed_prefix"] = [p["id"] for p in confirmed]
                return {k:candidate[k] for k in execution},new_dag,details
        else:
            reason = "predecessor closure exceeds the neighborhood limit"
        if perf_counter() >= deadline:
            metrics["repair_timeouts"] += 1
            reason = "repair deadline expired"
        details["moved_ids"] = []
        details["elapsed_ms"] = (perf_counter()-began)*1000
        events.append(_event("repair_rejected", clock, clock, key, version=base_version, reason=reason, **details))
        return None

    while len(loaded) < len(manifest):
        while jobs and jobs[0][0] <= clock:
            fifo.append(jobs.popleft()[2])
        metrics["fifo_peak"] = max(metrics["fifo_peak"], len(fifo))
        accessible = [*buffer, *([fifo[0]] if fifo else [])]
        if not accessible:
            if not jobs:
                return finish("incomplete", "manifest units never arrived", "missing_arrival")
            next_time = jobs[0][0]
            metrics["waits"] += 1
            metrics["wait_s"] += next_time-clock
            events.append(_event("wait_arrival",clock,next_time,resource="loader",version=revision))
            clock = next_time
            continue

        timeouts_before = metrics["repair_timeouts"]
        start_decision = perf_counter()
        deadline = start_decision + repair_budget_ms/1000.
        base_version = revision
        chosen = None
        repaired = False
        next_slot = next((key for key in order if key not in done_slots),None) if policy != "online" else None

        if policy == "online":
            for key in accessible:
                pose = online_pose(key)
                if pose is not None:
                    chosen = (key,key,pose)
                    break
        else:
            expected_id = owner[next_slot]
            if expected_id in accessible and permitted(expected_id,next_slot):
                chosen = (expected_id,next_slot,at_slot(expected_id,next_slot))
            if chosen is None and policy == "hybrid":
                # Prefer each unit's own slot, then fully interchangeable units.
                for key in accessible:
                    own_slot = next(s for s in order if owner[s] == key)
                    candidate_slots = chain([own_slot], (s for s in order if s != own_slot))
                    for slot in candidate_slots:
                        if slot in done_slots or _signature(manifest[key]) != _signature(manifest[owner[slot]]):
                            continue
                        if permitted(key,slot):
                            chosen = (key,slot,at_slot(key,slot))
                            break
                    if chosen:
                        break

        # In hybrid mode a real side buffer can expose a successor before we
        # spend a repair budget. Fixed never changes a slot or its planned order.
        can_park = bool(fifo and len(buffer) < buffer_capacity)
        # Ask for a bounded wait based only on the stored units' timers.
        # The event loop wakes the policy at the next real gate event or timer;
        # the policy cannot inspect which unit is still in transit.
        if chosen is None and buffer and not fifo and policy in ("repair","hybrid"):
            wake = min(park_until[k] for k in buffer)
            if wake > clock:
                next_time = min(wake, jobs[0][0]) if jobs else wake
                decisions.append((perf_counter()-start_decision)*1000)
                metrics["waits"] += 1
                metrics["timed_buffer_waits"] += 1
                metrics["wait_s"] += next_time-clock
                events.append(_event("wait_buffer",clock,next_time,resource="loader",version=revision,
                                     timer_deadline_s=wake))
                clock = next_time
                continue
        if chosen is None and (policy == "repair" or (policy == "hybrid" and not can_park)):
            for key in accessible:
                fixed_plan = repair(key,deadline,base_version)
                if fixed_plan is not None and (perf_counter() >= deadline or revision != base_version):
                    metrics["repair_timeouts"] += int(perf_counter() >= deadline)
                    events.append(_event("repair_rejected",clock,clock,key,version=base_version,
                                         reason="expired or stale local plan",**fixed_plan[2]))
                    break
                if fixed_plan is not None:
                    slots, dag, details = fixed_plan
                    owner = {s:s for s in slots}
                    order = list(slots)
                    done_slots = set(loaded)
                    revision += 1
                    repaired = True
                    if details["moved_ids"]:
                        metrics["repairs"] += 1
                    else:
                        metrics["reorder_only"] += 1
                    events.append(_event("repair_commit",clock,clock,key,
                                         previous_version=base_version,version=revision,**details))
                    chosen = (key,key,at_slot(key,key))
                    break
                if perf_counter() >= deadline:
                    break

        decisions.append((perf_counter()-start_decision)*1000)
        if chosen is None and can_park:
            key = fifo.popleft()
            buffer.append(key)
            park_until[key] = clock + buffer_move + buffer_wait
            metrics["buffer_moves"] += 1
            metrics["buffer_peak"] = max(metrics["buffer_peak"],len(buffer))
            events.append(_event("buffer_in",clock,clock+buffer_move,key,"gate",version=revision))
            clock += buffer_move
            continue
        if chosen is None:
            metrics["waiting_fifo"] = list(fifo)
            metrics["side_buffer"] = list(buffer)
            metrics["future_gate_arrivals"] = [job[2] for job in jobs]
            if policy != "online":
                metrics["expected_slot"] = next_slot
            # Future arrivals join behind a physically blocked head. If the gate
            # is empty, a later delivery can unlock units already in the buffer.
            if not fifo and jobs:
                next_time = jobs[0][0]
                metrics["waits"] += 1
                metrics["wait_s"] += next_time-clock
                events.append(_event("wait_arrival",clock,next_time,resource="loader",version=revision))
                clock = next_time
                continue
            status = "incomplete" if seen != set(manifest) else "blocked"
            code = ("missing_arrival" if status == "incomplete" else
                    "repair_timeout" if metrics["repair_timeouts"] > timeouts_before else
                    "buffer_full" if buffer_capacity and len(buffer) == buffer_capacity else "fifo_blocked")
            return finish(status,"no executable move at FIFO head or side buffer",code)

        key, slot, pose = chosen
        if key in buffer:
            buffer.remove(key)
            del park_until[key]
            events.append(_event("buffer_out",clock,clock+buffer_move,key,"gate",version=revision))
            clock += buffer_move
        else:
            assert fifo and fifo[0] == key
            fifo.popleft()
        substituted = policy == "hybrid" and owner[slot] != key
        if policy == "hybrid" and not repaired and (slot != next_slot or substituted):
            metrics["reorder_only"] += 1
        if substituted:
            own_slot = next(s for s in order if owner[s] == key)
            owner[own_slot], owner[slot] = owner[slot], key
            metrics["equivalent_swaps"] += 1
        issue_version = revision
        command = _event("dispatch",clock,clock,key,slot_id=slot,version=issue_version,
                         gate_wait_s=clock-gate_times[key],pose=dict(pose))
        events.append(command)
        for stage in ("handoff","robot","confirm"):
            end = clock + timing[stage+"_s"]
            events.append(_event(stage,clock,end,key,stage,slot_id=slot,version=issue_version))
            clock = end
        receipt = {"id":key,"version":issue_version}
        if not valid_confirmation(command,receipt,revision,loaded):
            return finish("invalid","stale or duplicated placement confirmation","stale_confirmation")
        loaded.add(key)
        done_slots.add(slot)
        confirmed.append(dict(pose))
        fixed.append((manifest[key],dict(pose)))
        metrics["loaded_volume_mm3"] += pose["dx"]*pose["dy"]*pose["dz"]
        revision += 1
        events.append(_event("loaded",clock,clock,key,slot_id=slot,
                             previous_version=issue_version,version=revision))

    return finish("complete")



