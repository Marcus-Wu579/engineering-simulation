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
        """Replan a complete suffix, then validate against the same frozen state."""
        metrics["repair_attempts"] += 1
        # Unfilled physical units after possible equivalent-SKU permutations.
        pending = [k for k in order if k != key and k not in loaded]
        pending += [k for k in manifest if k not in loaded and k != key and k not in pending]
        remaining_units = [manifest[k] for k in [key, *pending]]
        reason = "no feasible remaining layout"
        for strategy in ("compact","rows"):
            if perf_counter() >= deadline:
                break
            result, error = plan_layout(case, remaining_units, fixed=fixed, deadline=deadline, strategy=strategy)
            if error or len(result) != len(manifest):
                reason = str(error or "incomplete repair")
                continue
            new_slots = {p["id"]:dict(p) for p in result}
            if set(new_slots) != set(manifest) or any(new_slots[p["id"]] != p for p in confirmed):
                reason = "repair changed frozen poses or manifest"; continue
            new_dag, error = validate_layout(case, list(manifest.values()), result)
            if error:
                reason = str(error); continue
            completed_prefix = set()
            for p in confirmed:
                if not new_dag.get(p["id"],set()) <= completed_prefix:
                    break
                completed_prefix.add(p["id"])
            if (completed_prefix != loaded or not new_dag.get(key,set()) <= loaded
                    or not ready_pose(case, manifest[key], new_slots[key], fixed)):
                reason = "repair requires a new predecessor or a blocked next move"; continue
            if perf_counter() < deadline and revision == base_version:
                return new_slots, new_dag
            break
        if perf_counter() >= deadline:
            metrics["repair_timeouts"] += 1
            reason = "repair deadline expired"
        events.append(_event("repair_rejected", clock, clock, key, version=base_version, reason=reason))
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
            if next_slot in accessible and permitted(next_slot,next_slot):
                chosen = (next_slot,next_slot,at_slot(next_slot,next_slot))
            if chosen is None and policy == "hybrid":
                # Prefer each unit's own slot, then fully interchangeable units.
                for key in accessible:
                    candidate_slots = chain([key], (s for s in order if s != key))
                    for slot in candidate_slots:
                        if slot in done_slots or _signature(manifest[key]) != _signature(manifest[slot]):
                            continue
                        if permitted(key,slot):
                            chosen = (key,slot,at_slot(key,slot))
                            break
                    if chosen:
                        break

        # In hybrid mode a real side buffer can expose a successor before we
        # spend a repair budget. Fixed never changes a slot or its planned order.
        can_park = bool(fifo and len(buffer) < buffer_capacity)
        if chosen is None and (policy == "repair" or (policy == "hybrid" and not can_park)):
            for key in accessible:
                fixed_plan = repair(key,deadline,base_version)
                if fixed_plan is not None:
                    slots, dag = fixed_plan
                    order = list(slots)
                    done_slots = set(loaded)
                    revision += 1
                    repaired = True
                    metrics["repairs"] += 1
                    events.append(_event("repair_commit",clock,clock,key,
                                         previous_version=base_version,version=revision))
                    chosen = (key,key,at_slot(key,key))
                    break
                if perf_counter() >= deadline:
                    break

        decisions.append((perf_counter()-start_decision)*1000)
        if chosen is None and can_park:
            key = fifo.popleft()
            buffer.append(key)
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
            events.append(_event("buffer_out",clock,clock+buffer_move,key,"gate",version=revision))
            clock += buffer_move
        else:
            assert fifo and fifo[0] == key
            fifo.popleft()
        if policy == "hybrid" and not repaired and (slot != next_slot or key != slot):
            metrics["reorder_only"] += 1
        if policy == "hybrid" and key != slot:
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

