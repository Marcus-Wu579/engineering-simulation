"""Paired comparisons using identical inputs, arrival traces and physical buffers."""
import argparse
import json
import math
import random
import statistics
import sys
from collections import Counter
from copy import deepcopy
from time import perf_counter

sys.dont_write_bytecode = True
from truck import HERE, POLICIES, compile_order, new_run, read_json, save_json
from dispatch import simulate
from geometry import validate_layout
from replay_check import audit

SEEDS = (11, 17, 23, 31, 41, 47, 53, 59)


def narrow_truck(sample):
    raw = deepcopy(sample)
    mat = deepcopy(raw["materials"][0])
    first = dict(mat, sku="DEEP", name="深位试件", dims_mm=[300, 200, 120], orientations=["XYZ"])
    second = dict(first, sku="NEAR", name="近门试件")
    raw.update(materials=[first, second], manifest=[{"sku": "DEEP", "quantity": 1}, {"sku": "NEAR", "quantity": 1}])
    raw["truck"].update(length_mm=710, width_mm=320, height_mm=180, wall_mm=30,
                        gap_mm=30, door_width_mm=320, door_height_mm=180, obstacles=[])
    raw["equipment"].update(grip_side_mm=5, grip_top_mm=5)
    raw["metadata"] = {"case_name":"单通道构造反例", "source_kind":"人工构造仿真",
                       "assumptions":"两件、单列、无叠层空间。设备节拍沿用企业教学样例中的假设。"}
    return raw


def stacked_truck(sample):
    raw = narrow_truck(sample)
    raw["truck"].update(length_mm=410, height_mm=440, door_height_mm=440)
    raw["metadata"] = {"case_name":"强制三层构造反例","source_kind":"人工构造仿真",
                       "assumptions":"仅能使用一个底面位置，顶部承重按样例。"}
    raw["manifest"] = [{"sku": "DEEP", "quantity": 2}, {"sku": "NEAR", "quantity": 1}]
    return raw


def trace_for(order, kind, seed=None):
    ids = list(order)
    times = [float(i * 5) for i in range(len(ids))]
    if kind == "early21":
        ids[19], ids[20] = ids[20], ids[19]
        times[20] += 2
    elif kind == "reverse":
        ids.reverse()
    elif kind == "missing":
        ids.pop(0)
    elif kind == "burst":
        rng = random.Random(seed)
        first = rng.randrange(1, len(ids) - 5)
        block = ids[first:first + 5]
        rng.shuffle(block)
        ids[first:first + 5] = block
        t = 0.0
        for i in range(len(times)):
            times[i] = t
            t += rng.choice((1.0, 3.0, 5.0, 9.0, 16.0))
    return list(zip(times, ids))


def percentile(values, level):
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(level * len(ordered)) - 1)]


def paired_intervals(rows):
    pairs = []
    for cap in (0, 1):
        series = {(r["seed"], r["policy"]): r for r in rows
                  if r["buffer"] == cap and r["kind"] == "burst"}
        for other in ("fixed", "online", "repair"):
            diffs = []
            for seed in SEEDS:
                left, right = series.get((seed, "hybrid")), series.get((seed, other))
                if left and right and left["status"] == right["status"] == "complete":
                    diffs.append(left["makespan_s"] - right["makespan_s"])
            record = {"buffer": cap, "comparison": f"hybrid - {other}", "both_complete": len(diffs),
                      "total_traces": len(SEEDS), "mean_delta_s": statistics.mean(diffs) if diffs else None}
            if len(diffs) >= 5:
                rng = random.Random(621)
                means = [statistics.mean(rng.choices(diffs, k=len(diffs))) for _ in range(1000)]
                record["bootstrap_95pct_mean_delta_s"] = [percentile(means, .025), percentile(means, .975)]
            pairs.append(record)
    return pairs


def run():
    parser = argparse.ArgumentParser(description="四种算法 × 两种入口的配对离散事件实验")
    parser.add_argument("--repair-ms", type=float, default=150.0)
    args = parser.parse_args()
    if not math.isfinite(args.repair_ms) or args.repair_ms < 0:
        parser.error("invalid repair budget")
    sample = json.loads(read_json(HERE / "example.json"))
    inputs = {"enterprise": sample, "one_lane": narrow_truck(sample), "stack": stacked_truck(sample)}
    directory = new_run("evaluation")
    rows = []
    baselines = {}
    for name, raw in inputs.items():
        case, units, layout = compile_order(raw, "best")
        save_json(directory / f"{name}-input.json", raw)
        save_json(directory / f"{name}-plan.json", layout)
        if layout["status"] != "complete":
            raise ValueError((name, layout["alerts"], layout["candidates"]))
        baselines[name] = {"stats": layout["stats"], "candidates": layout["candidates"],
                           "selected": layout["strategy"], "max_height_mm": layout["max_height_mm"],
                           "occupied_to_x_mm": layout["occupied_to_x_mm"]}
        kinds = ([("ordered", None), ("early21", None)] + [("burst", seed) for seed in SEEDS]
                 if name == "enterprise" else [("ordered", None), ("reverse", None), ("missing", None)])
        for kind, seed in kinds:
            trace = trace_for(layout["recommended_order"], kind, seed)
            trace_results = []
            for cap in (0, 1):
                for policy in POLICIES:
                    case["arrival_boundary"] = "upstream"
                    begin = perf_counter()
                    outcome = simulate(case, units, layout["placements"], trace, policy, cap, args.repair_ms)
                    wall_ms = (perf_counter() - begin) * 1000
                    loaded = outcome["loaded_ids"]
                    actual = outcome["placements"]
                    if set(loaded) != {p["id"] for p in actual} or len(loaded) != len(set(loaded)):
                        raise AssertionError((name, kind, policy, "ID mismatch"))
                    selected = [u for u in units if u["id"] in loaded]
                    _, reason = validate_layout(case, selected, actual) if actual else ({}, None)
                    if reason or (outcome["status"] == "complete" and len(loaded) != len(units)):
                        raise AssertionError((name, kind, policy, reason or "incomplete"))
                    checked = audit(case, units, outcome, cap)
                    m = outcome["metrics"]
                    row = {"case": name, "kind": kind, "seed": seed, "policy": policy, "buffer": cap,
                           "status": outcome["status"], "count": len(loaded), "wall_ms": wall_ms,
                           "makespan_s": m.get("makespan_s"), "decision_ms": m["decision_ms"],
                           "audit": checked, "repair_attempts": m["repair_attempts"], "repair_timeouts": m["repair_timeouts"],
                           "repairs": m["repairs"], "reorder_only": m["reorder_only"],
                           "waits": m["waits"], "buffer_peak": m["buffer_peak"]}
                    rows.append(row)
                    trace_results.append({"policy": policy, "buffer": cap, "result": outcome})
            suffix = str(seed) if seed is not None else "case"
            save_json(directory / f"{name}-{kind}-{suffix}.json", {"arrival_boundary": "upstream",
                      "arrivals": trace, "comparisons": trace_results})
    grouped = []
    for cap in (0, 1):
        for policy in POLICIES:
            cohort = [r for r in rows if r["buffer"] == cap and r["policy"] == policy]
            samples = [v for r in cohort for v in r["decision_ms"]]
            spans = [r["makespan_s"] for r in cohort if r["status"] == "complete"]
            grouped.append({"buffer": cap, "policy": policy, "status_counts": dict(Counter(r["status"] for r in cohort)),
                            "runs": len(cohort), "complete": len(spans), "repairs": sum(r["repairs"] for r in cohort),
                            "attempts": sum(r["repair_attempts"] for r in cohort),
                            "timeouts": sum(r["repair_timeouts"] for r in cohort),
                            "reorder_only": sum(r["reorder_only"] for r in cohort), "waits": sum(r["waits"] for r in cohort),
                            "decision_percentiles_ms": [percentile(samples, q) for q in (.5, .95, .99)]})
    save_json(directory / "summary.json", {"repair_budget_ms": args.repair_ms, "seeds": SEEDS,
              "baselines": baselines, "groups": grouped, "paired": paired_intervals(rows), "runs": rows})
    print(directory)


if __name__ == "__main__":
    run()
