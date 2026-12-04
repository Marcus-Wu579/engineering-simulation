"""Paired end-to-end benchmark. Each seed has one sequential worker."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
import json
import os
from pathlib import Path
from statistics import median
import subprocess
import sys
import time
from uuid import uuid4

ROOT = Path(__file__).resolve().parent
SEEDS = (42, 7, 2024)


def run_seed(script, root, seed, repeats):
    results = []
    for repetition in range(1, repeats + 1):
        run = root / f"seed{seed}-r{repetition}"
        run.mkdir()
        cmd = [sys.executable, "-B", str(script), "--count", "1000", "--seed",
               str(seed), "--iterations", "6", "--candidates", "500", "--output", str(run / "output")]
        env = dict(os.environ, OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1",
                   OMP_NUM_THREADS="1", PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
        with (run / "console.log").open("x", encoding="utf-8") as log:
            start = time.perf_counter()
            result = subprocess.run(cmd, cwd=run, env=env, stdout=log, stderr=subprocess.STDOUT)
            seconds = time.perf_counter() - start
        metrics = {"seed": seed, "repeat": repetition, "exit": result.returncode, "wall_seconds": seconds}
        if result.returncode == 0:
            data = json.loads(next(run.rglob("summary.json")).read_text(encoding="utf-8"))
            with next(run.rglob("placements.csv")).open(encoding="utf-8-sig", newline="") as file:
                metrics["placed"] = sum(1 for _ in csv.DictReader(file))
            metrics["envelope_m3"] = data["occupied_envelope_volume_m3"]
        with (run / "metrics.json").open("x", encoding="utf-8") as file:
            json.dump(metrics, file, indent=2)
        print(metrics, flush=True)
        results.append(metrics)
        if result.returncode:
            break
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", choices=["baseline", "v2"])
    parser.add_argument("--repeats", type=int, default=3)
    args = parser.parse_args()
    script = (ROOT.parents[1] / "Stocking" if args.version == "baseline" else ROOT / "offline") / "warehouse_packing.py"
    root = ROOT / "measurements" / f"{args.version}-{uuid4().hex[:10]}"
    root.mkdir(parents=True)
    print(root, flush=True)
    with ThreadPoolExecutor(max_workers=len(SEEDS)) as pool:
        all_results = list(pool.map(lambda seed: run_seed(script, root, seed, args.repeats), SEEDS))
    summary = {str(group[0]["seed"]): {"runs": group, "median_seconds": median(m["wall_seconds"] for m in group)}
               for group in all_results}
    with (root / "results.json").open("x", encoding="utf-8") as file:
        json.dump(summary, file, indent=2)
    if any(row["exit"] for group in all_results for row in group):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
