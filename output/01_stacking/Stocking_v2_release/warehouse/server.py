from __future__ import annotations

import argparse
import csv
import gzip
import json
import threading
import time
import uuid
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

from warehouse_packing import (
    generate_parcels,
    optimize,
    validate_result,
    write_outputs,
)

PROJECT_DIR = Path(__file__).resolve().parent
WEB_DIR = PROJECT_DIR / "web"

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".map": "application/json; charset=utf-8",
    ".woff2": "font/woff2",
}


class DatasetRepository:
    def __init__(self, root: Path, job_root: Path | None = None):
        self.root = root
        self.job_root = job_root or root
        self._cache: dict[str, tuple[tuple[int, int], dict]] = {}
        self._lock = threading.Lock()

    def _entries(self) -> dict[str, Path]:
        found: dict[str, Path] = {}

        def is_dataset(directory: Path) -> bool:
            return (directory / "placements.csv").is_file() and (directory / "summary.json").is_file()

        for item in self.root.iterdir():
            if not item.is_dir() or item.name.startswith(".") or item.name in {"web", "runs"}:
                continue
            if is_dataset(item):
                found[item.name] = item
        runs = self.root / "runs"
        if runs.is_dir():
            for item in runs.iterdir():
                if item.is_dir() and is_dataset(item):
                    found[f"runs:{item.name}"] = item
        if self.job_root != self.root:
            generated = self.job_root / "runs"
            if generated.is_dir():
                for item in generated.iterdir():
                    if item.is_dir() and is_dataset(item):
                        found[f"runs:{item.name}"] = item
        return found

    def names(self) -> list[str]:
        entries = self._entries()

        def sort_key(name: str) -> tuple:
            if name == "output":
                return (0, 0, "")
            if not name.startswith("runs:"):
                return (1, 0, name)
            try:
                stamp = entries[name].stat().st_mtime_ns
            except OSError:
                stamp = 0
            return (2, -stamp, name)

        return sorted(entries, key=sort_key)

    def summaries(self) -> list[dict]:
        result = []
        for name in self.names():
            try:
                data = self.load(name)
            except (OSError, ValueError, KeyError):
                continue
            summary = data["summary"]
            result.append(
                {
                    "name": name,
                    "parcel_count": summary.get("parcel_count", len(data["placements"])),
                    "placed_count": len(data["placements"]),
                    "seed": summary.get("seed"),
                    "iterations": summary.get("iterations"),
                    "warehouse_mm": summary.get("warehouse_mm", {}),
                    "used_dimensions_mm": summary.get("used_dimensions_mm", {}),
                    "envelope_m3": summary.get("occupied_envelope_volume_m3"),
                    "envelope_utilization": summary.get("occupied_envelope_utilization"),
                    "elapsed_seconds": summary.get("elapsed_seconds"),
                }
            )
        return result

    def load(self, name: str) -> dict:
        entries = self._entries()
        directory = entries.get(name)
        if directory is None:
            raise FileNotFoundError(name)
        csv_path = directory / "placements.csv"
        summary_path = directory / "summary.json"
        stamp = (csv_path.stat().st_mtime_ns, summary_path.stat().st_mtime_ns)
        with self._lock:
            cached = self._cache.get(name)
        if cached and cached[0] == stamp:
            return cached[1]

        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        placements = []
        with csv_path.open(newline="", encoding="utf-8-sig") as file:
            for row in csv.DictReader(file):
                placements.append(
                    {
                        "id": row["parcel_id"],
                        "x": int(row["x_mm"]),
                        "y": int(row["y_mm"]),
                        "z": int(row["z_mm"]),
                        "dx": int(row["placed_dx_mm"]),
                        "dy": int(row["placed_dy_mm"]),
                        "dz": int(row["placed_dz_mm"]),
                        "support": float(row["support_ratio"]),
                        "original": [
                            int(row["original_length_mm"]),
                            int(row["original_width_mm"]),
                            int(row["original_height_mm"]),
                        ],
                    }
                )
        data = {"name": name, "summary": summary, "placements": placements}
        with self._lock:
            self._cache[name] = (stamp, data)
        return data


class PackingJob:
    def __init__(self, job_id: str, params: dict):
        self.id = job_id
        self.params = params
        self.status = "queued"
        self.iteration = 0
        self.total = params["iterations"]
        self.message = "等待执行…"
        self.logs: list[str] = []
        self.dataset: str | None = None
        self.error: str | None = None
        self.created = time.time()
        self.started: float | None = None
        self.finished: float | None = None

    def snapshot(self) -> dict:
        elapsed = 0.0
        if self.started is not None:
            elapsed = (self.finished or time.time()) - self.started
        return {
            "id": self.id,
            "status": self.status,
            "iteration": self.iteration,
            "total": self.total,
            "message": self.message,
            "logs": list(self.logs[-40:]),
            "dataset": self.dataset,
            "error": self.error,
            "elapsed": round(elapsed, 1),
            "params": self.params,
        }


class JobManager:
    def __init__(self, root: Path):
        self.root = root
        self.runs_dir = root / "runs"
        self._jobs: dict[str, PackingJob] = {}
        self._lock = threading.Lock()
        self._exec_lock = threading.Lock()

    def submit(self, params: dict) -> PackingJob:
        job_id = uuid.uuid4().hex[:12]
        job = PackingJob(job_id, params)
        with self._lock:
            self._jobs[job_id] = job
        threading.Thread(target=self._run, args=(job,), daemon=True).start()
        return job

    def get(self, job_id: str) -> PackingJob | None:
        with self._lock:
            return self._jobs.get(job_id)

    def _run(self, job: PackingJob) -> None:
        params = job.params
        warehouse = tuple(params["warehouse"])
        count = params["count"]
        seed = params["seed"]
        iterations = params["iterations"]
        min_support = params["min_support"]
        candidates = params["candidate_limit"]

        job.message = "排队中：等待其他任务完成…"
        with self._exec_lock:
            job.status = "running"
            job.started = time.time()
            job.message = f"正在生成 {count} 件包裹…"
            started = time.perf_counter()
            try:
                parcels = generate_parcels(count, seed)
                job.message = f"已生成 {count} 件包裹，开始迭代优化…"
                job.logs.append(job.message)

                def progress(iteration: int, total: int, message: str) -> None:
                    job.iteration = iteration
                    job.total = total
                    job.message = message
                    job.logs.append(message)

                result = optimize(
                    parcels,
                    warehouse,
                    iterations,
                    seed,
                    min_support,
                    candidates,
                    progress=progress,
                    verbose=False,
                )
                validate_result(result, parcels, warehouse, min_support)
                elapsed = time.perf_counter() - started

                name = time.strftime("run_%Y%m%d-%H%M%S") + f"_seed{seed}_{job.id[:4]}"
                directory = self.runs_dir / name
                suffix = 1
                while directory.exists():
                    suffix += 1
                    directory = self.runs_dir / f"{name}_{suffix}"
                directory = write_outputs(
                    directory,
                    result,
                    parcels,
                    warehouse,
                    seed,
                    iterations,
                    min_support,
                    candidates,
                    elapsed,
                    verbose=False,
                )

                job.dataset = f"runs:{directory.name}"
                job.iteration = job.total
                job.status = "succeeded"
                job.message = (
                    f"已放置 {len(result.placements)}/{len(parcels)} 件，外接体积 {result.objective[0] / 1e9:.2f} m³，"
                    f"总高度 {result.used_z / 1000:.2f} m，用时 {elapsed:.1f}s"
                )
                job.logs.append(job.message)
            except Exception as error:  # noqa: BLE001 - 任务失败信息需要回传给浏览器
                job.status = "failed"
                job.error = f"{type(error).__name__}: {error}"
                job.message = f"计算失败：{error}"
                job.logs.append(job.message)
            finally:
                job.finished = time.time()


def positive_int(payload: dict, key: str, default: int, minimum: int, maximum: int) -> int:
    value = payload.get(key, default)
    try:
        number = int(value)
    except (TypeError, ValueError):
        raise ValueError(f"{key} 必须是整数") from None
    if not minimum <= number <= maximum:
        raise ValueError(f"{key} 需在 {minimum}~{maximum} 之间")
    return number


def parse_parcel_params(payload: dict) -> dict:
    return {
        "count": positive_int(payload, "count", 1000, 1, 2000),
        "seed": positive_int(payload, "seed", 42, 0, 2_147_483_647),
    }


def parse_pack_params(payload: dict) -> dict:
    params = parse_parcel_params(payload)
    warehouse = payload.get("warehouse", [30000, 20000, 8000])
    if not isinstance(warehouse, (list, tuple)) or len(warehouse) != 3:
        raise ValueError("warehouse 必须是长度为 3 的数组")
    try:
        sizes = [int(value) for value in warehouse]
    except (TypeError, ValueError):
        raise ValueError("warehouse 的每个维度必须是整数毫米") from None
    if any(value <= 0 or value > 1_000_000 for value in sizes):
        raise ValueError("warehouse 的每个维度需在 1~1000000 毫米之间")
    try:
        min_support = float(payload.get("min_support", 0.8))
    except (TypeError, ValueError):
        raise ValueError("min_support 必须是数字") from None
    if not 0 < min_support <= 1:
        raise ValueError("min_support 必须在 (0, 1] 范围内")
    return {
        **params,
        "warehouse": sizes,
        "iterations": positive_int(payload, "iterations", 6, 1, 50),
        "candidate_limit": positive_int(payload, "candidate_limit", 500, 50, 5000),
        "min_support": min_support,
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "StockingViz/2.0"
    repository: DatasetRepository | None = None
    jobs: JobManager | None = None

    def do_GET(self) -> None:
        path = unquote(urlparse(self.path).path)
        try:
            if path in ("/api/datasets", "/api/datasets/"):
                self._send_json({"datasets": self.repository.summaries()})
                return
            if path.startswith("/api/datasets/"):
                name = path[len("/api/datasets/") :].strip("/")
                self._serve_dataset(name)
                return
            if path.startswith("/api/jobs/"):
                job_id = path[len("/api/jobs/") :].strip("/")
                job = self.jobs.get(job_id)
                if job is None:
                    self._send_json({"error": f"任务不存在：{job_id}"}, HTTPStatus.NOT_FOUND)
                    return
                self._send_json(job.snapshot())
                return
            if path.startswith("/api/"):
                self._send_json({"error": "未知接口"}, HTTPStatus.NOT_FOUND)
                return
            self._serve_static(path)
        except BrokenPipeError:
            pass
        except Exception as error:  # noqa: BLE001 - 直接把错误回传给浏览器便于排查
            self._send_json({"error": f"{type(error).__name__}: {error}"}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def do_POST(self) -> None:
        path = unquote(urlparse(self.path).path)
        try:
            payload = self._read_json()
            if path == "/api/parcels":
                self._generate_parcel_preview(payload)
                return
            if path == "/api/pack":
                self._start_packing(payload)
                return
            self._send_json({"error": "未知接口"}, HTTPStatus.NOT_FOUND)
        except ValueError as error:
            self._send_json({"error": str(error)}, HTTPStatus.BAD_REQUEST)
        except BrokenPipeError:
            pass
        except Exception as error:  # noqa: BLE001
            self._send_json({"error": f"{type(error).__name__}: {error}"}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def _serve_dataset(self, name: str) -> None:
        if not name or "/" in name:
            self._send_json({"error": "非法的数据集名称"}, HTTPStatus.BAD_REQUEST)
            return
        try:
            data = self.repository.load(name)
        except FileNotFoundError:
            self._send_json({"error": f"数据集不存在：{name}"}, HTTPStatus.NOT_FOUND)
            return
        self._send_json(data)

    def _generate_parcel_preview(self, payload: dict) -> None:
        params = parse_parcel_params(payload)
        parcels = generate_parcels(params["count"], params["seed"])
        volumes = [parcel.volume for parcel in parcels]
        items = [
            {
                "id": parcel.parcel_id,
                "l": parcel.length,
                "w": parcel.width,
                "h": parcel.height,
                "volume_m3": parcel.volume / 1e9,
            }
            for parcel in parcels
        ]
        total = sum(volumes)
        self._send_json(
            {
                "count": len(parcels),
                "seed": params["seed"],
                "total_volume_m3": total / 1e9,
                "avg_volume_m3": total / len(parcels) / 1e9,
                "min_volume_m3": min(volumes) / 1e9,
                "max_volume_m3": max(volumes) / 1e9,
                "max_dimension_mm": max(max(p.length, p.width, p.height) for p in parcels),
                "parcels": items,
            }
        )

    def _start_packing(self, payload: dict) -> None:
        params = parse_pack_params(payload)
        job = self.jobs.submit(params)
        self._send_json({"job_id": job.id, "params": params}, HTTPStatus.ACCEPTED)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            raise ValueError("请求体为空")
        if length > 2_000_000:
            raise ValueError("请求体过大")
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise ValueError("请求体不是合法的 JSON") from None
        if not isinstance(payload, dict):
            raise ValueError("请求体必须是 JSON 对象")
        return payload

    def _serve_static(self, path: str) -> None:
        relative = path.lstrip("/") or "index.html"
        candidate = (WEB_DIR / relative).resolve()
        if not candidate.is_relative_to(WEB_DIR.resolve()) or not candidate.is_file():
            self._send_json({"error": f"未找到资源：{relative}"}, HTTPStatus.NOT_FOUND)
            return
        body = candidate.read_bytes()
        self._send_bytes(
            body,
            CONTENT_TYPES.get(candidate.suffix.lower(), "application/octet-stream"),
            compress=True,
        )

    def _send_json(self, payload: dict, status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self._send_bytes(body, "application/json; charset=utf-8", status=status, compress=True)

    def _send_bytes(
        self,
        body: bytes,
        content_type: str,
        status: HTTPStatus = HTTPStatus.OK,
        compress: bool = False,
    ) -> None:
        headers = [("Content-Type", content_type), ("Cache-Control", "no-store")]
        if compress and len(body) > 1024 and "gzip" in self.headers.get("Accept-Encoding", ""):
            body = gzip.compress(body, compresslevel=6)
            headers.append(("Content-Encoding", "gzip"))
        self.send_response(status)
        for key, value in headers:
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format: str, *args) -> None:
        print(f"[{self.log_date_time_string()}] {self.address_string()} {format % args}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="三维码垛结果可视化与在线优化服务")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址，默认 127.0.0.1；局域网访问可用 0.0.0.0")
    parser.add_argument("--port", type=int, default=8000, help="监听端口，默认 8000")
    parser.add_argument("--scan-root", type=Path, default=PROJECT_DIR, help="扫描数据集目录的根路径，默认脚本所在目录")
    parser.add_argument("--open", action="store_true", help="启动后自动打开浏览器")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if not WEB_DIR.is_dir():
        raise SystemExit(f"未找到前端目录：{WEB_DIR}")
    root = args.scan_root.resolve()
    if not root.is_dir():
        raise SystemExit(f"扫描目录不存在：{root}")

    Handler.repository = DatasetRepository(root, PROJECT_DIR)
    Handler.jobs = JobManager(PROJECT_DIR)
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    url = f"http://{'127.0.0.1' if args.host in ('0.0.0.0', '::') else args.host}:{server.server_port}/"
    datasets = Handler.repository.names()
    print(f"数据集根目录：{root}")
    print(f"可用数据集：{', '.join(datasets) if datasets else '（无）'}")
    print(f"服务已启动：{url}")
    print("按 Ctrl+C 停止。")
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止。")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
