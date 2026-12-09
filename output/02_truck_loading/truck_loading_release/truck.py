"""Plan one truck, or replay the arrival of its handling units. All distances in mm."""
import argparse
import json
import math
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter

sys.dont_write_bytecode = True
from dispatch import simulate
from geometry import certified_unload, plan_layout, validate_layout
from model import prepare, summary

HERE = Path(__file__).resolve().parent
POLICIES = ("fixed", "online", "repair", "hybrid")


def read_json(path):
    return Path(path).read_text(encoding="utf-8-sig")


def new_run(label):
    root = HERE / "runs"
    root.mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    destination = root / f"{label}-{stamp}-{uuid.uuid4().hex[:8]}"
    destination.mkdir()
    return destination


def save_json(path, value):
    with path.open("x", encoding="utf-8") as stream:
        json.dump(value, stream, indent=2, ensure_ascii=False, allow_nan=False)
        stream.write("\n")


def topological_order(poses, deps):
    """Preserve solver preference among ready slots, including on independent lanes."""
    pending = [p["id"] for p in poses]
    done = set()
    result = []
    while pending:
        chosen = next((k for k in pending if set(deps[k]) <= done), None)
        if chosen is None:
            raise ValueError("dependency cycle")
        done.add(chosen)
        result.append(chosen)
        pending.remove(chosen)
    return result


def compile_order(raw, strategy="compact"):
    case, units, alerts = prepare(raw)
    report = {"status": "invalid" if alerts else "unplanned", "alerts": alerts,
              "stats": summary(units), "units": units, "placements": [], "depends_on": {},
              "recommended_order": [], "candidates": [], "data_notes": raw.get("metadata", {}) if isinstance(raw, dict) else {}}
    if alerts:
        return case, units, report
    trial_names = ("compact", "rows") if strategy == "best" else (strategy,)
    best_key = None
    by_stop = sorted(units, key=lambda u: -u["stop"])
    orders = [("late_stops_first", by_stop)]
    by_size = sorted(units, key=lambda u: (-u["stop"], -math.prod(u["dims_mm"])))
    if strategy == "best" and by_size != by_stop:
        orders.append(("large_first_within_stop", by_size))
    by_capacity = sorted(units, key=lambda u: (-u["stop"], -u["top_load_kg"], -math.prod(u["dims_mm"])))
    if strategy == "best" and all(by_capacity != seq for _, seq in orders):
        orders.append(("strong_base_first_within_stop", by_capacity))
    for name, order_name, candidate_units in ((n, o, seq) for n in trial_names for o, seq in orders):
        start = perf_counter()
        poses, reason = plan_layout(case, candidate_units, strategy=name)
        if not reason and (len(poses) != len(units) or {p["id"] for p in poses} != {u["id"] for u in units}):
            reason = "incomplete_manifest"
        deps = {}
        if not reason:
            deps, reason = validate_layout(case, units, poses)
        elapsed = (perf_counter() - start) * 1000
        report["candidates"].append({"strategy": name, "order": order_name, "ms": elapsed, "reason": reason, "placed": len(poses)})
        if reason:
            continue
        order = topological_order(poses, deps)
        used_x = max((p["x"] + p["dx"] for p in poses), default=0)
        height = max((p["z"] + p["dz"] for p in poses), default=0)
        key = (used_x, height, sum(map(len, deps.values())))
        if best_key is None or key < best_key:
            best_key = key
            by_id = {p["id"]: p for p in poses}
            report.update(status="complete", strategy=name, construction_order=order_name,
                          unloading_order=certified_unload(case,units,poses), placements=[by_id[k] for k in order],
                          recommended_order=order, depends_on={k: sorted(deps[k]) for k in order},
                          occupied_to_x_mm=used_x, max_height_mm=height,
                          rear_free_length_mm=max(0, case["truck"]["length_mm"] - case["truck"]["wall_mm"] - used_x))
    if best_key is None:
        report["status"] = "no_complete_plan"
        report["alerts"].append({"code": "no_complete_plan", "message": "搜索未取得经过校验的整单布局。"})
    return case, units, report


def arrival_trace(data, order):
    if data is None:
        return [(float(i), k) for i, k in enumerate(order)]
    if not isinstance(data, list):
        raise ValueError("到达轨迹必须是包含 time_s、id 的数组")
    trace = []
    seen = set()
    known = set(order)
    for event in data:
        k, t = event["id"], event["time_s"]
        if k not in known or k in seen or type(t) not in (float, int) or not math.isfinite(t) or t < 0:
            raise ValueError("未知、重复的到货箱号或非法到货时刻")
        seen.add(k)
        trace.append((float(t), k))
    if any(b[0] < a[0] for a, b in zip(trace, trace[1:])):
        raise ValueError("到达轨迹须按时间单调排列；同时到达沿输入顺序入队")
    return trace


def main():
    parser = argparse.ArgumentParser(description="整车布局及机器人物流离散事件仿真")
    parser.add_argument("command", choices=("plan", "simulate"))
    parser.add_argument("--case", type=Path, default=HERE / "example.json")
    parser.add_argument("--strategy", choices=("compact", "rows", "best"), default="compact")
    parser.add_argument("--policy", choices=POLICIES, default="hybrid")
    parser.add_argument("--buffer", type=int, default=0, help="车门旁可独立存取的等待位数")
    parser.add_argument("--arrivals", type=Path, help='按时间排序的 JSON 数组 [{"time_s":0,"id":"…"}]')
    parser.add_argument("--repair-ms", type=float, default=200.0)
    parser.add_argument("--boundary", choices=("upstream", "truck_gate"), default="upstream")
    args = parser.parse_args()
    if args.buffer < 0 or not math.isfinite(args.repair_ms) or args.repair_ms < 0:
        parser.error("缓存数和修复预算须为非负有限值")
    try:
        data = json.loads(read_json(args.case))
        case, units, report = compile_order(data, args.strategy)
        result = None
        trace = None
        if args.command == "simulate" and report["status"] == "complete":
            trace_data = json.loads(read_json(args.arrivals)) if args.arrivals else None
            trace = arrival_trace(trace_data, report["recommended_order"])
            case["arrival_boundary"] = args.boundary
            result = simulate(case, units, report["placements"], trace, args.policy, args.buffer, args.repair_ms)
    except (ValueError, KeyError, OSError, TypeError) as exc:
        parser.exit(2, f"输入或仿真错误：{exc}\n")
    directory = new_run(args.command)
    save_json(directory / "input.json", data)
    save_json(directory / "plan.json", report)
    if result is not None:
        save_json(directory / "replay.json", {"policy": args.policy, "boundary": args.boundary, "buffer": args.buffer,
                  "repair_budget_ms": args.repair_ms, "arrivals": trace, "result": result})
    status = result["status"] if result else report["status"]
    print(json.dumps({"status": status, "directory": str(directory)}, ensure_ascii=False))
    return 0 if status == "complete" else 2


if __name__ == "__main__":
    raise SystemExit(main())
