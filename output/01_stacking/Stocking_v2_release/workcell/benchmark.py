"""Direct solver timings and per-box parity against the v1.6 public fixtures."""
import argparse
import importlib.util
import json
import math
import statistics
from pathlib import Path
from time import perf_counter
from uuid import uuid4

import solver


def run(repetitions):
    root = Path(__file__).resolve().parents[2]
    source = root / "ThreeJS工位模型_v1.6"
    spec = importlib.util.spec_from_file_location("workcell_v16", source / "run" / "solver.py")
    original = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(original)
    rows = []
    for path in sorted((source / "02_接口与联调样例").glob("*/case.json")):
        case = json.loads(path.read_text(encoding="utf-8-sig"))
        modes = ("v1.6","fast-only","stable","full")
        observations = {mode: [] for mode in modes}
        for repeat in range(repetitions):
            placements = {}
            for i in range(len(modes)):
                mode = modes[(i + repeat) % len(modes)]
                engine = original if mode == "v1.6" else solver
                data = case if mode == "v1.6" else {**case,"solverMode":mode}
                started = perf_counter()
                try:
                    plan = engine.solve_case(data)
                except engine.InvalidCase as exc:
                    ms = (perf_counter()-started)*1000
                    assert "EX-002" in str(exc) and path.parent.name.startswith("03_")
                    n = None
                    placements[mode] = None
                else:
                    ms = (perf_counter()-started)*1000
                    assert not path.parent.name.startswith("03_")
                    n = len(plan["placements"])
                    assert n == (10 if path.parent.name.startswith("01_") else 6)
                    assert plan["stateVersion"] == case["actualState"]["version"]
                    assert n+len(plan["unplaced"]) == len(case["incomingBoxes"])
                    placements[mode] = plan["placements"]
                observations[mode].append(ms)
            assert placements["fast-only"] == placements["v1.6"]
        for mode, values in observations.items():
            row = {"caseId":case["caseId"],"mode":mode,"repetitions":repetitions,
                   "medianMs":round(statistics.median(values),3),
                   "p95Ms":round(sorted(values)[math.ceil(.95*len(values))-1],3),
                   "rawMs":[round(ms,3) for ms in values]}
            print(row["caseId"],mode,row["medianMs"],row["p95Ms"],flush=True)
            rows.append(row)
    folder = Path(__file__).resolve().parents[1] / "measurements" / ("workcell-" + uuid4().hex[:10])
    folder.mkdir(parents=True,exist_ok=False)
    path = folder / "solver_timings.json"
    with path.open("x",encoding="utf-8") as stream:
        json.dump(rows,stream,ensure_ascii=False,indent=2)
    print(path,flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--repetitions",type=int,default=30)
    args = parser.parse_args()
    if args.repetitions < 1:
        parser.error("repetitions must be positive")
    run(args.repetitions)
