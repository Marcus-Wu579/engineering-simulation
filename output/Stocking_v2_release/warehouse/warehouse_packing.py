from __future__ import annotations

import argparse
import csv
import json
import math
import random
import time
from dataclasses import dataclass, field
from itertools import permutations
from pathlib import Path
from typing import Callable
from uuid import uuid4
from placement_search import run_packer
from stability import DEFAULT_DENSITY


@dataclass(frozen=True)
class Parcel:
    parcel_id: str
    length: int
    width: int
    height: int
    weight: float | None = None
    max_load: float | None = None

    @property
    def volume(self) -> int:
        return self.length * self.width * self.height

    @property
    def rotations(self) -> tuple[tuple[int, int, int], ...]:
        return tuple(sorted(set(permutations((self.length, self.width, self.height)))))


@dataclass(frozen=True)
class Placement:
    parcel_id: str
    x: int
    y: int
    z: int
    dx: int
    dy: int
    dz: int
    support_ratio: float

    @property
    def volume(self) -> int:
        return self.dx * self.dy * self.dz


@dataclass
class PackingResult:
    placements: list[Placement]
    used_x: int
    used_y: int
    used_z: int
    mode: str = field(default="complete",compare=False)
    unplaced: dict[str,str] = field(default_factory=dict,compare=False)
    round_seconds: list[float] = field(default_factory=list,compare=False)
    verification_seconds: float | None = field(default=None,compare=False)
    verified_mode: str | None = field(default=None,compare=False)
    repair_branches: int = field(default=0,compare=False)
    regional_recovery_seconds: float | None = field(default=None,compare=False)
    regional_recovery_selected: bool = field(default=False,compare=False)
    surface_method: str = field(default="exact_rectangles",compare=False)

    @property
    def objective(self) -> tuple[int, int, int]:
        return (self.used_x * self.used_y * self.used_z, self.used_z, self.used_x * self.used_y)


class SpatialIndex:
    def __init__(self, cell_size: int = 2000):
        self.cell_size = cell_size
        self.cells: dict[tuple[int, int, int], list[Placement]] = {}

    def _cell_range(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int):
        return (
            range(x1 // self.cell_size, (x2 - 1) // self.cell_size + 1),
            range(y1 // self.cell_size, (y2 - 1) // self.cell_size + 1),
            range(max(0, z1) // self.cell_size, (max(0, z2 - 1)) // self.cell_size + 1),
        )

    def add(self, item: Placement) -> None:
        xs, ys, zs = self._cell_range(
            item.x, item.y, item.z, item.x + item.dx, item.y + item.dy, item.z + item.dz
        )
        for ix in xs:
            for iy in ys:
                for iz in zs:
                    self.cells.setdefault((ix, iy, iz), []).append(item)

    def query(self, x1: int, y1: int, z1: int, x2: int, y2: int, z2: int) -> list[Placement]:
        if x1 >= x2 or y1 >= y2 or z1 >= z2:
            return []
        xs, ys, zs = self._cell_range(x1, y1, z1, x2, y2, z2)
        found: dict[str, Placement] = {}
        for ix in xs:
            for iy in ys:
                for iz in zs:
                    for item in self.cells.get((ix, iy, iz), ()):
                        found[item.parcel_id] = item
        return list(found.values())


def horizontal_overlap(a: Placement, x: int, y: int, dx: int, dy: int) -> bool:
    return a.x < x + dx and x < a.x + a.dx and a.y < y + dy and y < a.y + a.dy


def intersection_area(a: Placement, x: int, y: int, dx: int, dy: int) -> int:
    ox = min(a.x + a.dx, x + dx) - max(a.x, x)
    oy = min(a.y + a.dy, y + dy) - max(a.y, y)
    return max(0, ox) * max(0, oy)


def rectangle_union_area(rectangles: list[tuple[int, int, int, int]]) -> int:
    if not rectangles:
        return 0
    xs = sorted({v for rect in rectangles for v in (rect[0], rect[2])})
    area = 0
    for left, right in zip(xs, xs[1:]):
        intervals = [
            (rect[1], rect[3])
            for rect in rectangles
            if rect[0] < right and rect[2] > left
        ]
        if not intervals:
            continue
        intervals.sort()
        covered = 0
        start, end = intervals[0]
        for next_start, next_end in intervals[1:]:
            if next_start <= end:
                end = max(end, next_end)
            else:
                covered += end - start
                start, end = next_start, next_end
        area += (right - left) * (covered + end - start)
    return area


def support_details(
    index: SpatialIndex,
    x: int,
    y: int,
    z: int,
    dx: int,
    dy: int,
) -> tuple[float, bool]:
    if z == 0:
        return 1.0, True
    nearby = index.query(x, y, max(0, z - 1), x + dx, y + dy, z + 1)
    rectangles = []
    center_supported = False
    for item in nearby:
        if item.z + item.dz != z:
            continue
        x1, y1 = max(x, item.x), max(y, item.y)
        x2, y2 = min(x + dx, item.x + item.dx), min(y + dy, item.y + item.dy)
        if x1 < x2 and y1 < y2:
            rectangles.append((x1, y1, x2, y2))
            if item.x * 2 <= 2 * x + dx <= (item.x + item.dx) * 2 and item.y * 2 <= 2 * y + dy <= (item.y + item.dy) * 2:
                center_supported = True
    return rectangle_union_area(rectangles) / (dx * dy), center_supported


def generate_parcels(count: int, seed: int) -> list[Parcel]:
    rng = random.Random(seed)
    parcels = []
    categories = (
        (0.40, (500, 1200), (400, 800), (300, 700)),
        (0.45, (1000, 2100), (700, 1500), (500, 1200)),
        (0.15, (1800, 3000), (1200, 2000), (800, 1600)),
    )

    def dimension(bounds: tuple[int, int]) -> int:
        return rng.randrange(bounds[0] // 50, bounds[1] // 50 + 1) * 50

    for number in range(1, count + 1):
        category = rng.choices(categories, weights=[item[0] for item in categories], k=1)[0]
        dims = [dimension(bounds) for bounds in category[1:]]
        rng.shuffle(dims)
        parcels.append(Parcel(f"PK{number:06d}", *dims))
    return parcels


class ExtremePointPacker:
    def __init__(
        self,
        warehouse: tuple[int, int, int],
        min_support: float = 0.80,
        candidate_limit: int = 500,
        require_center_support: bool = True,
        mode: str = "complete",
    ):
        self.warehouse = warehouse
        self.min_support = min_support
        self.candidate_limit = candidate_limit
        self.require_center_support = require_center_support
        self.mode = mode
        self.last_partial: PackingResult | None = None
        self.used_candidate_cap = False

    def pack(self, parcels: list[Parcel]) -> PackingResult | None:
        if self.mode == "parity":
            result = self._legacy_pack(parcels)
            if result:
                result.mode = "parity"
            return result
        return run_packer(self,parcels,self.mode,(Placement,PackingResult,SpatialIndex,support_details))

    def _legacy_pack(self, parcels: list[Parcel]) -> PackingResult | None:
        width, depth, height = self.warehouse
        index = SpatialIndex()
        candidates = {(0, 0)}
        placements: list[Placement] = []
        used_x = used_y = used_z = 0

        for parcel in parcels:
            best: tuple[tuple, Placement, tuple[int, int, int]] | None = None
            for x, y in candidates:
                for dx, dy, dz in parcel.rotations:
                    if x + dx > width or y + dy > depth:
                        continue
                    z = 0
                    for item in index.query(x, y, 0, x + dx, y + dy, height):
                        if horizontal_overlap(item, x, y, dx, dy):
                            z = max(z, item.z + item.dz)
                    if z + dz > height:
                        continue
                    support, center_supported = support_details(index, x, y, z, dx, dy)
                    if support < self.min_support or (self.require_center_support and not center_supported):
                        continue
                    new_x = max(used_x, x + dx)
                    new_y = max(used_y, y + dy)
                    new_z = max(used_z, z + dz)
                    score = (
                        new_x * new_y * new_z,
                        new_z,
                        z,
                        -support,
                        x + y,
                        y,
                        x,
                        dz,
                    )
                    placement = Placement(parcel.parcel_id, x, y, z, dx, dy, dz, support)
                    if best is None or score < best[0]:
                        best = (score, placement, (new_x, new_y, new_z))

            if best is None:
                return None

            _, placement, (used_x, used_y, used_z) = best
            placements.append(placement)
            index.add(placement)
            x, y, z, dx, dy = placement.x, placement.y, placement.z, placement.dx, placement.dy
            candidates.update(((x + dx, y), (x, y + dy), (x + dx, y + dy), (x, y)))
            candidates = {
                point for point in candidates if point[0] < width and point[1] < depth
            }
            if len(candidates) > self.candidate_limit:
                candidates = set(
                    sorted(candidates, key=lambda point: (point[0] + point[1], point[1], point[0]))[
                        : self.candidate_limit
                    ]
                )

        return PackingResult(placements, used_x, used_y, used_z)


def perturb_order(order: list[Parcel], rng: random.Random, iteration: int) -> list[Parcel]:
    if iteration % 2 == 0:
        noise = 0.20 + 0.05 * (iteration % 3)
        return sorted(
            order,
            key=lambda parcel: parcel.volume * rng.uniform(1.0 - noise, 1.0 + noise),
            reverse=True,
        )
    remove_count = min(len(order), max(4, len(order) // 10))
    if remove_count <= 0:
        return list(order)
    removed_ids = {parcel.parcel_id for parcel in rng.sample(order, remove_count)}
    removed = [parcel for parcel in order if parcel.parcel_id in removed_ids]
    remaining = [parcel for parcel in order if parcel.parcel_id not in removed_ids]
    rng.shuffle(removed)
    removed.sort(key=lambda parcel: parcel.volume, reverse=True)
    for parcel in removed:
        position = rng.randrange(len(remaining) + 1)
        remaining.insert(position, parcel)
    return remaining


def optimize(
    parcels: list[Parcel],
    warehouse: tuple[int, int, int],
    iterations: int,
    seed: int,
    min_support: float,
    candidate_limit: int,
    progress: Callable[[int, int, str], None] | None = None,
    verbose: bool = True,
    mode: str = "complete",
) -> PackingResult:
    if iterations<=0 or candidate_limit<=0 or min(warehouse)<=0 or not 0<min_support<=1:
        raise ValueError("Invalid packing dimensions, support ratio or search budget")
    if len({p.parcel_id for p in parcels})!=len(parcels) or any(min(p.length,p.width,p.height)<=0 for p in parcels):
        raise ValueError("Parcel IDs must be unique and all dimensions must be positive")
    rng = random.Random(seed + 1)
    packer = ExtremePointPacker(warehouse, min_support, candidate_limit, mode=mode)
    best_order = sorted(parcels, key=lambda parcel: parcel.volume, reverse=True)
    best_result: PackingResult | None = None
    best_partial = None
    best_key = None
    regional_order = None
    regional_key = None
    round_seconds = []

    for iteration in range(iterations):
        order = best_order if iteration == 0 else perturb_order(best_order, rng, iteration)
        started = time.perf_counter()
        result = packer.pack(order)
        round_seconds.append(time.perf_counter()-started)
        if result is None:
            partial = packer.last_partial
            if partial is not None:
                key = (len(partial.placements),sum(p.volume for p in partial.placements),-partial.objective[0])
                if best_key is None or key>best_key:
                    best_partial,best_key = partial,key
                if packer.used_candidate_cap and "no_feasible_candidate" in partial.unplaced.values():
                    if regional_key is None or key>regional_key:
                        regional_order,regional_key = order,key
            message = f"迭代 {iteration + 1:02d}: 当前顺序无法全部放入，保留已有最优方案"
        else:
            improved = best_result is None or result.objective < best_result.objective
            if improved:
                best_result = result
                best_order = order
            marker = "，当前最优" if improved else ""
            message = (
                f"迭代 {iteration + 1:02d}: "
                f"占用 {result.used_x / 1000:.2f} × {result.used_y / 1000:.2f} × {result.used_z / 1000:.2f} m，"
                f"外接体积 {result.objective[0] / 1e9:.2f} m^3，"
                f"用时 {time.perf_counter() - started:.1f}s{marker}"
            )
        if verbose:
            print(message)
        if progress is not None:
            progress(iteration + 1, iterations, message)

    if best_result is None:
        if best_partial is None:
            raise RuntimeError("搜索预算内未找到完整方案")
        best_result = best_partial
        if regional_order is not None:
            started = time.perf_counter()
            recovery = run_packer(packer,regional_order,mode,
                                  (Placement,PackingResult,SpatialIndex,support_details),regional=True)
            key = (len(recovery.placements),sum(p.volume for p in recovery.placements),-recovery.objective[0])
            if key>best_key:
                best_result = recovery
            best_result.regional_recovery_seconds = time.perf_counter()-started
    best_result.round_seconds = round_seconds
    return best_result


def validate_result(
    result: PackingResult,
    parcels: list[Parcel],
    warehouse: tuple[int, int, int],
    min_support: float,
    mode: str | None = None,
) -> None:
    started = time.perf_counter()
    mode = result.mode if mode is None else mode
    if mode not in {"parity","fast-only","stable","complete"}:
        raise ValueError(f"Unknown validation mode: {mode}")
    result.verified_mode = None
    result.verification_seconds = None
    parcel_by_id = {parcel.parcel_id: parcel for parcel in parcels}
    placed_ids = {p.parcel_id for p in result.placements}
    if (len(parcel_by_id) != len(parcels) or len(placed_ids)!=len(result.placements)
            or placed_ids.intersection(result.unplaced) or placed_ids.union(result.unplaced)!=set(parcel_by_id)):
        raise AssertionError("包裹丢失或重复")
    index = SpatialIndex()
    state = None
    if mode in {"stable","complete"}:
        from stability import StabilityState
        state = StabilityState(1000)
    for item in result.placements:
        parcel = parcel_by_id[item.parcel_id]
        if (item.dx, item.dy, item.dz) not in parcel.rotations:
            raise AssertionError(f"{item.parcel_id} 的尺寸不是原包裹的合法旋转")
        if min(item.x, item.y, item.z) < 0 or item.x + item.dx > warehouse[0] or item.y + item.dy > warehouse[1] or item.z + item.dz > warehouse[2]:
            raise AssertionError(f"{item.parcel_id} 超出仓库边界")
        for other in index.query(item.x, item.y, item.z, item.x + item.dx, item.y + item.dy, item.z + item.dz):
            separated = (
                item.x + item.dx <= other.x
                or other.x + other.dx <= item.x
                or item.y + item.dy <= other.y
                or other.y + other.dy <= item.y
                or item.z + item.dz <= other.z
                or other.z + other.dz <= item.z
            )
            if not separated:
                raise AssertionError(f"{item.parcel_id} 与 {other.parcel_id} 重叠")
        support, center_supported = support_details(index, item.x, item.y, item.z, item.dx, item.dy)
        if support + 1e-12 < min_support or not center_supported:
            raise AssertionError(f"{item.parcel_id} 的支撑面积或重心不满足约束")
        if not math.isclose(support, item.support_ratio, abs_tol=1e-9):
            raise AssertionError(f"{item.parcel_id} 的支撑面积记录不一致")
        if state is not None:
            contacts = []
            if item.z:
                for base in index.query(item.x,item.y,item.z-1,item.x+item.dx,item.y+item.dy,item.z+1):
                    if base.z+base.dz==item.z and horizontal_overlap(base,item.x,item.y,item.dx,item.dy):
                        contacts.append((base.parcel_id,max(item.x,base.x),max(item.y,base.y),
                                         min(item.x+item.dx,base.x+base.dx),min(item.y+item.dy,base.y+base.dy)))
            if not state.try_box(item.parcel_id,item.x,item.y,item.z,item.dx,item.dy,item.dz,
                                 contacts,weight=parcel.weight,max_load=parcel.max_load,commit=True):
                raise AssertionError(f"{item.parcel_id} 未通过载荷与力矩平衡检验")
        index.add(item)
    actual_bounds = tuple(max((getattr(p, axis) + getattr(p,"d"+axis) for p in result.placements), default=0)
                          for axis in ("x", "y", "z"))
    if actual_bounds != (result.used_x, result.used_y, result.used_z):
        raise AssertionError("外接尺寸记录与实际摆放不一致")
    if state is not None and not state.verify():
        raise AssertionError("独立静力平衡复核失败")
    result.verification_seconds = time.perf_counter()-started
    result.verified_mode = mode


def write_outputs(
    output_dir: Path,
    result: PackingResult,
    parcels: list[Parcel],
    warehouse: tuple[int, int, int],
    seed: int,
    iterations: int,
    min_support: float,
    candidate_limit: int,
    elapsed: float,
    verbose: bool = True,
) -> Path:
    requested = Path(output_dir)
    output_dir = requested
    while True:
        try:
            output_dir.mkdir(parents=True, exist_ok=False)
            break
        except FileExistsError:
            suffix = f"run-{uuid4().hex[:12]}"
            output_dir = requested/suffix if requested.is_dir() else requested.with_name(f"{requested.name}-{suffix}")
    parcel_by_id = {parcel.parcel_id: parcel for parcel in parcels}
    with (output_dir / "placements.csv").open("x", newline="", encoding="utf-8-sig") as file:
        writer = csv.writer(file)
        writer.writerow(
            [
                "parcel_id",
                "original_length_mm",
                "original_width_mm",
                "original_height_mm",
                "x_mm",
                "y_mm",
                "z_mm",
                "placed_dx_mm",
                "placed_dy_mm",
                "placed_dz_mm",
                "support_ratio",
                "weight_kg",
                "max_load_kg",
                "effective_weight_kg",
                "weight_source",
            ]
        )
        for item in result.placements:
            parcel = parcel_by_id[item.parcel_id]
            writer.writerow(
                [
                    item.parcel_id,
                    parcel.length,
                    parcel.width,
                    parcel.height,
                    item.x,
                    item.y,
                    item.z,
                    item.dx,
                    item.dy,
                    item.dz,
                    repr(item.support_ratio),
                    parcel.weight,
                    parcel.max_load,
                    parcel.weight if parcel.weight is not None else DEFAULT_DENSITY*parcel.volume/1e9,
                    "provided" if parcel.weight is not None else "density_estimate",
                ]
            )

    total_volume = sum(p.volume for p in result.placements)
    envelope_volume = result.objective[0]
    warehouse_volume = math.prod(warehouse)
    summary = {
        "seed": seed,
        "iterations": iterations,
        "parcel_count": len(parcels),
        "placed_count": len(result.placements),
        "plan_status": "partial" if result.unplaced else "complete",
        "unplaced": result.unplaced,
        "solver_mode": result.mode,
        "surface_method": result.surface_method,
        "repair_branches_in_selected_round": result.repair_branches,
        "regional_recovery_seconds": result.regional_recovery_seconds,
        "regional_recovery_selected": result.regional_recovery_selected,
        "round_seconds": result.round_seconds,
        "verification_seconds": result.verification_seconds,
        "validation_mode": result.verified_mode,
        "static_equilibrium_verified": result.verified_mode in {"complete","stable"},
        "default_density_kg_m3": DEFAULT_DENSITY,
        "estimated_weight_input_count": sum(p.weight is None for p in parcels),
        "missing_max_load_input_count": sum(p.max_load is None for p in parcels),
        "warehouse_mm": {"x": warehouse[0], "y": warehouse[1], "z": warehouse[2]},
        "min_support_ratio": min_support,
        "candidate_limit": candidate_limit,
        "used_dimensions_mm": {"x": result.used_x, "y": result.used_y, "z": result.used_z},
        "parcel_volume_m3": total_volume / 1e9,
        "input_volume_m3": sum(p.volume for p in parcels) / 1e9,
        "occupied_envelope_volume_m3": envelope_volume / 1e9,
        "occupied_envelope_void_m3": (envelope_volume - total_volume) / 1e9,
        "occupied_envelope_utilization": total_volume / envelope_volume if envelope_volume else 0.,
        "warehouse_utilization": total_volume / warehouse_volume,
        "elapsed_seconds": elapsed,
    }
    write_svg(output_dir / "layout.svg", result, warehouse)
    # Readers only advertise runs after the summary exists.
    with (output_dir / "summary.json").open("x",encoding="utf-8") as handle:
        json.dump(summary, handle, ensure_ascii=False, indent=2)
    if verbose:
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    return output_dir


def write_svg(path: Path, result: PackingResult, warehouse: tuple[int, int, int]) -> None:
    scale = min(900 / warehouse[0], 480 / warehouse[1])
    top_width, top_height = warehouse[0] * scale, warehouse[1] * scale
    side_scale = min(900 / warehouse[0], 260 / warehouse[2])
    side_height = warehouse[2] * side_scale
    canvas_height = top_height + side_height + 100
    max_z = max(1, result.used_z)
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="960" height="{canvas_height:.1f}" viewBox="0 0 960 {canvas_height:.1f}">',
        '<rect width="100%" height="100%" fill="white"/>',
        '<text x="30" y="25" font-family="sans-serif" font-size="18">俯视图（颜色表示底面高度）</text>',
        f'<g transform="translate(30,40)"><rect width="{top_width:.2f}" height="{top_height:.2f}" fill="#f5f5f5" stroke="#222"/>',
    ]
    for item in result.placements:
        hue = round(220 - 220 * item.z / max_z)
        x, y = item.x * scale, top_height - (item.y + item.dy) * scale
        parts.append(
            f'<rect x="{x:.2f}" y="{y:.2f}" width="{item.dx * scale:.2f}" height="{item.dy * scale:.2f}" '
            f'fill="hsl({hue},65%,65%)" fill-opacity="0.75" stroke="hsl({hue},55%,35%)" stroke-width="0.35">'
            f'<title>{item.parcel_id}: z={item.z} mm, {item.dx}×{item.dy}×{item.dz} mm</title></rect>'
        )
    parts.append("</g>")
    side_y = top_height + 75
    parts.extend(
        [
            f'<text x="30" y="{side_y - 10:.1f}" font-family="sans-serif" font-size="18">正视图</text>',
            f'<g transform="translate(30,{side_y:.1f})"><rect width="{warehouse[0] * side_scale:.2f}" height="{side_height:.2f}" fill="#f5f5f5" stroke="#222"/>',
        ]
    )
    for item in sorted(result.placements, key=lambda p: p.y, reverse=True):
        hue = round(220 - 220 * item.z / max_z)
        y = side_height - (item.z + item.dz) * side_scale
        parts.append(
            f'<rect x="{item.x * side_scale:.2f}" y="{y:.2f}" width="{item.dx * side_scale:.2f}" height="{item.dz * side_scale:.2f}" '
            f'fill="hsl({hue},65%,65%)" fill-opacity="0.55" stroke="hsl({hue},55%,35%)" stroke-width="0.25"/>'
        )
    parts.extend(("</g>", "</svg>"))
    with path.open("x",encoding="utf-8") as handle:
        handle.write("\n".join(parts))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="三维码垛求解与校验")
    parser.add_argument("--count", type=int, default=1000, help="随机包裹数量，默认 1000")
    parser.add_argument("--warehouse", type=int, nargs=3, default=[30000, 20000, 8000], metavar=("X", "Y", "Z"), help="仓库尺寸，单位 mm")
    parser.add_argument("--iterations", type=int, default=6, help="迭代优化轮数，默认 6")
    parser.add_argument("--seed", type=int, default=42, help="随机种子，默认 42")
    parser.add_argument("--min-support", type=float, default=0.80, help="最小底部支撑面积比例，默认 0.80")
    parser.add_argument("--candidates", type=int, default=500, help="保留的极端点数量上限，默认 500")
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parent / "output", help="新结果目录，默认本程序目录下的 output")
    parser.add_argument("--mode", choices=["parity","fast-only","stable","complete"], default="complete")
    args = parser.parse_args()
    if args.count <= 0 or args.iterations <= 0 or args.candidates <= 0:
        parser.error("count、iterations 和 candidates 必须为正整数")
    if any(value <= 0 for value in args.warehouse):
        parser.error("仓库尺寸必须为正数")
    if not 0 < args.min_support <= 1:
        parser.error("min-support 必须在 (0, 1] 范围内")
    return args


def main() -> None:
    args = parse_args()
    started = time.perf_counter()
    parcels = generate_parcels(args.count, args.seed)
    warehouse = tuple(args.warehouse)
    print(
        f"生成 {len(parcels)} 件包裹；仓库 {warehouse[0] / 1000:g} × "
        f"{warehouse[1] / 1000:g} × {warehouse[2] / 1000:g} m；"
        f"总体积 {sum(p.volume for p in parcels) / 1e9:.2f} m^3"
    )
    result = optimize(
        parcels,
        warehouse,
        args.iterations,
        args.seed,
        args.min_support,
        args.candidates,
        mode=args.mode,
    )
    validate_result(result, parcels, warehouse, args.min_support,mode=args.mode)
    elapsed = time.perf_counter() - started
    print(f"校验通过，已放置 {len(result.placements)}/{len(parcels)} 件，未放置 {len(result.unplaced)} 件")
    output_dir = write_outputs(
        args.output,
        result,
        parcels,
        warehouse,
        args.seed,
        args.iterations,
        args.min_support,
        args.candidates,
        elapsed,
    )
    print(f"结果已写入 {output_dir.resolve()}：placements.csv、summary.json、layout.svg")


if __name__ == "__main__":
    main()
