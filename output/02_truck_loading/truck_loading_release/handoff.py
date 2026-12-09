"""Export task dependencies from a verified plan and optional queues from its recorded simulation."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
from truck import POLICIES, new_run, read_json, save_json

STAGES = ("pick", "assemble", "agv", "handoff", "robot", "confirm")


def queues(plan):
    if plan["status"] != "complete":
        raise ValueError("整单尚未完成布局，不能生成任务队列")
    units = {u["id"]: u for u in plan["units"]}
    poses = {p["id"]: p for p in plan["placements"]}
    order = plan["recommended_order"]
    if len(set(order)) != len(order) or set(order) != units.keys() or set(order) != poses.keys():
        raise ValueError("方案中的箱号未能逐一匹配")
    tasks = []
    visited = set()
    for rank, key in enumerate(order, 1):
        dependencies = plan["depends_on"][key]
        if not set(dependencies) <= visited:
            raise ValueError("装车参考顺序违反前置依赖")
        prior = []
        for stage in STAGES:
            if stage == "assemble" and not units[key]["assemble"]:
                continue
            needs = list(prior)
            if stage == "robot":
                needs += [f"{k}/confirm" for k in dependencies]
            task_id = f"{key}/{stage}"
            row = {"task_id": task_id, "unit_id": key, "sku": units[key]["sku"],
                   "resource": stage, "preferred_load_rank": rank, "requires": needs}
            if stage == "robot":
                row["target_mm"] = poses[key]
            tasks.append(row)
            prior = [task_id]
        visited.add(key)
    return tasks


def recorded(trace, policy, buffer):
    if "comparisons" in trace:
        return next(e["result"] for e in trace["comparisons"]
                    if e["policy"] == policy and e["buffer"] == buffer)
    if trace["policy"] != policy or trace["buffer"] != buffer:
        raise ValueError("指定的回放策略或旁路容量与记录不一致")
    return trace["result"]


def main():
    parser = argparse.ArgumentParser(description="从已有布局生成仿真任务队列，可附已有运行的实际分拣和装车时段")
    parser.add_argument("plan", type=Path)
    parser.add_argument("--trace", type=Path)
    parser.add_argument("--policy", choices=POLICIES, default="hybrid")
    parser.add_argument("--buffer", type=int, default=0)
    args = parser.parse_args()
    try:
        source = read_json(args.plan)
        plan = json.loads(source)
        tasks = queues(plan)
        data = {"units": "mm, kg, s", "source_plan_sha256": hashlib.sha256(args.plan.read_bytes()).hexdigest(),
                "policy": "simulation_only", "nominal_dispatch_tasks": tasks,
                "nominal_loading_order": plan["recommended_order"], "nominal_unloading_order": plan["unloading_order"]}
        if args.trace:
            run = recorded(json.loads(read_json(args.trace)), args.policy, args.buffer)
            known = {u["id"] for u in plan["units"]}
            if known != set(run["loaded_ids"]) | set(run["remaining_ids"]):
                raise ValueError("回放箱号与原方案不匹配")
            data["replay"] = {"source_trace_sha256": hashlib.sha256(args.trace.read_bytes()).hexdigest(),
                              "policy": args.policy, "side_buffer": args.buffer, "status": run["status"],
                              "actual_loaded_order": run["loaded_ids"], "confirmed_placements": run["placements"],
                              "executed_resource_queues": {s: [e for e in run["events"] if e["type"] == s
                                                               and not e.get("interrupted")] for s in STAGES}}
        directory = new_run("handoff")
        save_json(directory / "queues.json", data)
        print(directory)
    except (StopIteration, OSError, KeyError, ValueError) as exc:
        parser.exit(2, f"任务导出失败：{exc}\n")


if __name__ == "__main__":
    main()
