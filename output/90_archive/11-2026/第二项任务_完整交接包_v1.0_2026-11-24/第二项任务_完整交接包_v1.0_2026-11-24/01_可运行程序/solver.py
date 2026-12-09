"""Incremental local workcell baseline. Geometry helpers come from Stocking."""
from dataclasses import replace
from itertools import product
from math import isfinite
import json
from pathlib import Path
from time import perf_counter
from uuid import uuid4

from stocking_geometry import Placement, SpatialIndex, horizontal_overlap, support_details

SCALE = 10_000
MIN_SUPPORT = 0.8
MAX_CANDIDATES = 1200
MOTION = json.loads(Path(__file__).with_name('workcell-motion.json').read_text(encoding='utf-8-sig'))


class InvalidCase(ValueError):
    pass


def check(condition, message):
    if not condition:
        raise InvalidCase(message)


def number(value, label, low, high):
    check(type(value) in (int, float) and low <= value <= high and isfinite(value), f"{label} 超出可接受范围或格式有误。")
    return value


def text(value, label):
    check(isinstance(value, str) and 0 < len(value.strip()) <= 160, f"{label} 缺失或过长。")
    return value


def units(value):
    return round(value * SCALE)


def overlap(item, x, y, z, dx, dy, dz):
    return item.z < z + dz and z < item.z + item.dz and horizontal_overlap(item, x, y, dx, dy)


def fits(item, area):
    return (0 <= item.x and item.x + item.dx <= area[0]
            and 0 <= item.y and item.y + item.dy <= area[1]
            and 0 <= item.z and item.z + item.dz <= area[2])


def position_of(item, area):
    return {"x": (item.x + (item.dx - area[0]) / 2) / SCALE, "y": item.z / SCALE,
            "z": (item.y + (item.dy - area[1]) / 2) / SCALE}


def reachable_leg(start, end):
    shoulder = MOTION["shoulder"]
    origin = [shoulder["x"], shoulder["y"] - MOTION["toolHeight"], shoulder["z"]]
    a = [value - base for value, base in zip(start, origin)]
    b = [value - base for value, base in zip(end, origin)]
    direction = [right - left for left, right in zip(a, b)]
    norm = sum(value * value for value in direction)
    t = min(1, max(0, -sum(value * delta for value, delta in zip(a, direction)) / norm)) if norm else 0
    nearest = [value + t * delta for value, delta in zip(a, direction)]
    maximum = sum(MOTION["links"]) - MOTION["reserve"]
    minimum = MOTION["minWristDistance"]
    return (max(sum(value * value for value in a), sum(value * value for value in b)) <= maximum ** 2 + 1e-9
            and sum(value * value for value in nearest) >= minimum ** 2 - 1e-9)


def arm_move(item, area, workcell, top):
    local = position_of(item, area)
    x, z = workcell[0] + local["x"], workcell[1] + local["z"]
    h = item.dz / SCALE
    dock = MOTION["handoff"]
    lift = round(max(.84, dock["deckHeight"], local["y"], top / SCALE + MOTION["liftClearance"]), 4)
    start = (dock["x"], dock["deckHeight"] + h, dock["z"])
    raised = (start[0], lift + h, start[2])
    over = (x, lift + h, z)
    end = (x, local["y"] + h, z)
    ready = (5, 1.14, .88)
    if all(reachable_leg(a, b) for a, b in zip((ready, start, raised, over, end, over), (start, raised, over, end, over, ready))):
        return {"carryBottom": lift}
    return None


def envelope(boxes):
    if not boxes:
        return (0, 0)
    spans = [max(getattr(box, axis) + getattr(box, "d" + axis) for box in boxes)
             - min(getattr(box, axis) for box in boxes) for axis in ("x", "y", "z")]
    return (spans[0] * spans[1] * spans[2], max(box.z + box.dz for box in boxes))


def find_pose(index, placed, dimensions, rotations, area, workcell, first_fit):
    length, width, height = dimensions
    if height > area[2]:
        return None, "箱高超过工位限高。"
    best = None
    fits_footprint = fits_height = fits_support = False
    highest = max((box.z + box.dz for box in placed), default=0)
    old_edges = [(min(getattr(box, axis) for box in placed), max(getattr(box, axis) + getattr(box, 'd' + axis) for box in placed)) for axis in ('x','y','z')] if placed else None
    for angle in rotations:
        dx, dy = (length, width) if angle == 0 else (width, length)
        if dx > area[0] or dy > area[1]:
            continue
        fits_footprint = True
        x_edges = {0, area[0] - dx}
        y_edges = {0, area[1] - dy}
        for box in placed:
            x_edges.update((box.x, box.x + box.dx, box.x - dx, box.x + box.dx - dx))
            y_edges.update((box.y, box.y + box.dy, box.y - dy, box.y + box.dy - dy))
        x_valid = sorted(x for x in x_edges if 0 <= x <= area[0] - dx)
        y_valid = sorted(y for y in y_edges if 0 <= y <= area[1] - dy)
        candidates = sorted(product(x_valid, y_valid), key=lambda pt: (pt[0] + pt[1], pt[1], pt[0]))
        for x, y in candidates[:MAX_CANDIDATES]:
            neighbors = [box for box in index.query(x, y, 0, x + dx, y + dy, area[2])
                         if horizontal_overlap(box, x, y, dx, dy)]
            z = max((box.z + box.dz for box in neighbors), default=0)
            if z + height > area[2]:
                continue
            fits_height = True
            ratio, center = support_details(index, x, y, z, dx, dy)
            if ratio < MIN_SUPPORT or not center:
                continue
            fits_support = True
            item = Placement("", x, y, z, dx, dy, height, ratio)
            motion = arm_move(item, area, workcell, highest) if workcell else None
            if workcell and motion is None:
                continue
            supports = [box.parcel_id for box in neighbors if box.z + box.dz == z] if z else ["floor"]
            if first_fit:
                return (item, angle, supports, motion), None
            if old_edges:
                (xmin, xmax), (ymin, ymax), (zmin, zmax) = old_edges
                volume = ((max(x + dx, xmax) - min(x, xmin)) *
                          (max(y + dy, ymax) - min(y, ymin)) *
                          (max(z + height, zmax) - min(z, zmin)))
            else:
                volume = dx * dy * height
            score = (volume, max(z + height, highest), -ratio, x + y, y, x, angle)
            if best is None or score < best[0]:
                best = (score, item, angle, supports, motion)
    if best:
        return best[1:], None
    if not fits_footprint:
        return None, "允许朝向下，箱底尺寸超出堆垛区。"
    if not fits_height:
        return None, "已搜索的候选位受现有箱体或堆高限制。"
    if fits_support:
        return None, "候选位通过几何支撑，但超出示意机械臂工作空间或无法完成接近动作。"
    return None, "已搜索的候选位未满足底部支撑比例或底面中心支撑条件。"


def solve_variant(old, incoming, dims, area, workcell, first_fit):
    started = perf_counter()
    index = SpatialIndex(cell_size=max(area))
    placed = list(old)
    for item in placed:
        index.add(item)
    placements, unplaced = [], []
    for box in incoming:
        key = box["id"]
        rotations = box.get("allowedOrientations")
        check(isinstance(rotations, list) and 0 < len(rotations) <= 2 and
              all(type(angle) is int and angle in (0, 90) for angle in rotations), f"{key} 缺少可用朝向。")
        found, reason = find_pose(index, placed, dims[key], rotations, area, workcell, first_fit)
        if reason:
            unplaced.append({"boxId": key, "reason": reason})
            continue
        item, angle, supports, motion = found
        item = replace(item, parcel_id=key)
        index.add(item)
        placed.append(item)
        row = {
            "boxId": key, "position": position_of(item, area),
            "rotationY": angle, "supportRatio": round(item.support_ratio, 5), "supports": supports,
        }
        if motion:
            row["motion"] = motion
        placements.append(row)
    volume, height = envelope(placed)
    stats = {
        "placed": len(placements), "unplaced": len(unplaced),
        "envelopeM3": round(volume / SCALE**3, 6), "heightM": round(height / SCALE, 4),
        "elapsedMs": round((perf_counter() - started) * 1000, 2),
    }
    return placements, unplaced, stats


def solve_case(data):
    check(isinstance(data, dict) and data.get("schemaVersion") == "packing-case/1", "需要 packing-case/1 工况。")
    check(data.get("units") == {"length": "m", "mass": "kg", "up": "Y"}, "坐标需要使用米、千克、Y 轴向上。")
    case_id = text(data.get("caseId"), "工况编号")
    area_data = data.get("stackArea")
    state = data.get("actualState")
    check(isinstance(area_data, dict) and isinstance(state, dict), "缺少堆垛区或当前状态。")
    area = tuple(units(number(area_data.get(key), key, .01, 100)) for key in ("length", "width", "maxHeight"))
    profile = data.get("motionProfile")
    check(profile in (None, "local-demo-arm/1"), "未知机械臂工作空间模型。")
    workcell = None
    if profile:
        workcell = tuple(number(area_data.get(key), f"堆垛区 {key}", -100, 100) for key in ("x", "z"))
    version = state.get("version")
    check(type(version) is int and 0 <= version <= 2**53 - 1, "状态版本无效。")
    old_boxes, incoming = state.get("boxes"), data.get("incomingBoxes")
    check(isinstance(old_boxes, list) and len(old_boxes) <= 160 and isinstance(incoming, list) and len(incoming) <= 30,
          "旧箱最多 160 件，新箱最多 30 件。")
    dims = {}
    for box in old_boxes + incoming:
        check(isinstance(box, dict), "箱子数据格式无效。")
        key = text(box.get("id"), "箱号")
        check(key not in dims and key != "floor", f"箱号 {key} 重复或为保留字。")
        dims[key] = tuple(units(number(box.get(field), f"{key} 的 {field}", .001, 100))
                          for field in ("length", "width", "height"))
        if box.get("weight") is not None:
            number(box["weight"], f"{key} 的重量", 0, 10000)

    # Stocking axes are X / width / up. Web sends X / up / depth and bottom center.
    index = SpatialIndex(cell_size=max(area))
    placed = []
    indexed_old = []
    for box in old_boxes:
        key = box["id"]
        dx, dy, dz = dims[key]
        rotation = box.get("rotationY")
        check(type(rotation) is int and rotation in (0, 90), f"旧箱 {key} 的朝向无效。")
        if rotation == 90:
            dx, dy = dy, dx
        pose = box.get("position")
        check(isinstance(pose, dict), f"旧箱 {key} 缺少位置。")
        x, z, y = (number(pose.get(axis), f"{key} 的坐标 {axis}", -100, 100) for axis in ("x", "y", "z"))
        item = Placement(key, round(x * SCALE + (area[0] - dx) / 2), round(y * SCALE + (area[1] - dy) / 2),
                         units(z), dx, dy, dz, 1)
        check(fits(item, area), f"旧箱 {key} 已越界或超高，请先修正当前垛态。")
        indexed_old.append(item)

    for item in sorted(indexed_old, key=lambda box: box.z):
        x, y, z, dx, dy, dz = item.x, item.y, item.z, item.dx, item.dy, item.dz
        check(not any(overlap(box, x, y, z, dx, dy, dz) for box in index.query(x, y, z, x + dx, y + dy, z + dz)),
              f"旧箱 {item.parcel_id} 和其他箱体重叠，请先修正当前垛态。")
        ratio, center = support_details(index, x, y, z, dx, dy)
        check(ratio >= MIN_SUPPORT and center, f"旧箱 {item.parcel_id} 支撑不足，请先修正当前垛态。")
        index.add(item)
        placed.append(item)

    placements, unplaced, compact_stats = solve_variant(placed, incoming, dims, area, workcell, False)
    baseline, _, baseline_stats = solve_variant(placed, incoming, dims, area, workcell, True)
    return {
        "schemaVersion": "packing-plan/1", "caseId": case_id, "stateVersion": version,
        "planId": str(uuid4()), "source": "stocking-geometry-baseline", "placements": placements,
        "unplaced": unplaced, "elapsedMs": compact_stats["elapsedMs"], "motionProfile": profile,
        "comparison": {
            "compact": compact_stats, "firstFit": baseline_stats,
            "samePlacedBoxes": {row["boxId"] for row in placements} == {row["boxId"] for row in baseline},
        },
    }
