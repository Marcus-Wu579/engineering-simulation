"""Incremental local workcell baseline. Geometry helpers come from Stocking."""
from dataclasses import replace
from itertools import product
from math import ceil, cos, hypot, isfinite, radians, sin, sqrt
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


def pallet_spans(area):
    pallet = MOTION["flowRows"]["pallet"]
    length = units(pallet["length"])
    return [(units(x) + (area[0] - length) // 2, units(x) + (area[0] + length) // 2)
            for x in pallet["centers"]]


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


def segment_hits(start, end, bounds):
    enter, leave = 0, 1
    for a, b, (low, high) in zip(start, end, bounds):
        delta = b - a
        if abs(delta) < 1e-9:
            if not low <= a <= high:
                return False
            continue
        u, v = sorted(((low - a) / delta, (high - a) / delta))
        enter, leave = max(enter, u), min(leave, v)
        if enter > leave:
            return False
    return True


def expand_bounds(bounds, dx, dy, dz, below=None):
    (left, right), (bottom, top), (front, back) = bounds
    return ((left - dx, right + dx), (bottom - dy, top + dy if below is None else top - below),
            (front - dz, back + dz))


def leg_clear(start, end, obstacles, width):
    if not obstacles:
        return True
    shoulder = tuple(MOTION["shoulder"][axis] for axis in ("x", "y", "z"))
    upper, lower = MOTION["links"]
    clamp = MOTION["clamp"]
    side = (max(width + clamp["openExtra"], clamp["restGap"]) + clamp["jawThickness"]) / 2
    steps = max(1, ceil(hypot(*(b-a for a, b in zip(start[:3], end[:3]))) / .055),
                ceil(abs(end[3] - start[3]) / 8))
    for step in range(steps + 1):
        x, y, z, yaw = (a + (b-a)*step/steps for a, b in zip(start, end))
        wrist = (x, y + MOTION["toolHeight"], z)
        dx, dy, dz = (value - base for value, base in zip(wrist, shoulder))
        radius, distance = hypot(dx, dz), hypot(dx, dy, dz)
        along = (upper**2 - lower**2 + distance**2) / (2 * distance)
        bend = sqrt(max(0, upper**2 - along**2))
        elbow = (shoulder[0] + dx*along/distance - (dx/radius if radius else 1)*dy*bend/distance,
                 shoulder[1] + dy*along/distance + radius*bend/distance,
                 shoulder[2] + dz*along/distance - (dz/radius if radius else 0)*dy*bend/distance)
        angle = radians(yaw)
        c, s = cos(angle), sin(angle)
        half_tool = side + clamp["jawThickness"] / 2
        hx, hz = .132 * abs(c) + half_tool * abs(s), half_tool * abs(c) + .132 * abs(s)
        half_length, half_thickness = clamp["jawLength"] / 2, clamp["jawThickness"] / 2
        jx, jz = half_length * abs(c) + half_thickness * abs(s), half_thickness * abs(c) + half_length * abs(s)
        jaws = [(x + sign*side*s, y, z + sign*side*c) for sign in (-1, 1)]
        for bounds, forearm, upper_arm in obstacles:
            if (segment_hits((x, y, z), (x, y, z), expand_bounds(bounds, hx, .12, hz, .034))
                    or any(segment_hits(jaw, jaw, expand_bounds(bounds, jx, .055, jz, -clamp["jawDrop"])) for jaw in jaws)
                    or segment_hits(elbow, wrist, forearm) or segment_hits(shoulder, elbow, upper_arm)):
                return False
    return True


def arm_obstacles(placed, area, workcell):
    if not workcell:
        return []
    output = []
    base_y = MOTION["flowRows"]["pallet"]["height"] if workcell[-1] == "pallets" else 0
    for box in placed:
        start_x = workcell[0] - area[0] / (2 * SCALE) + box.x / SCALE
        start_z = workcell[1] - area[1] / (2 * SCALE) + box.y / SCALE
        bounds = ((start_x, start_x + box.dx / SCALE), (base_y + box.z / SCALE, base_y + (box.z+box.dz) / SCALE),
                  (start_z, start_z + box.dy / SCALE))
        output.append((bounds, expand_bounds(bounds, .105, .105, .105), expand_bounds(bounds, .135, .135, .135)))
    return output


def arm_move(item, angle, area, workcell, top, obstacles=None):
    local = position_of(item, area)
    x, z = workcell[0] + local["x"], workcell[1] + local["z"]
    h = item.dz / SCALE
    dock = MOTION["handoff"]
    rail = len(workcell) == 3
    continuous = rail and workcell[2] in ("continuous", "pallets")
    base_y = MOTION["flowRows"]["pallet"]["height"] if rail and workcell[2] == "pallets" else 0
    target_y = local["y"] + base_y
    lift = max(.84, dock["deckHeight"], target_y, base_y + top / SCALE + MOTION["liftClearance"])
    pickup_yaw = -90 if rail else 0
    place_yaw = -angle if rail else angle
    start = (dock["x"], dock["deckHeight"] + h, dock["z"], pickup_yaw)
    raised = (start[0], lift + h, start[2], pickup_yaw)
    over = (x, lift + h, z, place_yaw)
    end = (x, local["y"] + h, z, place_yaw)
    ready = tuple(MOTION["ready"][axis] for axis in ("x", "y", "z", "rotationY"))
    fold = (5, 1.18, -1.35, 0)
    if continuous:
        spec = MOTION["flowRows"]
        tool_x = MOTION["shoulder"]["x"] + spec["toolOffsetX"]
        shift = x - tool_x
        pickup_yaw, place_yaw = 0, angle
        start = (tool_x, dock["deckHeight"] + h, spec["dockZ"], pickup_yaw)
        raised = (tool_x, lift + h, spec["dockZ"], pickup_yaw)
        over = (tool_x, lift + h, z, place_yaw)
        end = (tool_x, target_y + h, z, place_yaw)
        before = spec["fold"]
        fold = tuple(before[axis] for axis in ("x", "y", "z", "rotationY"))
        ready = (tool_x, 1.22, spec["dockZ"], pickup_yaw)
        if obstacles is not None:
            obstacles = [tuple(((lo-shift,hi-shift), y_bounds, z_bounds)
                               for (lo,hi),y_bounds,z_bounds in body) for body in obstacles
                         if body[2][0][0] < shift+7.5 and body[2][0][1] > shift+2.5]
    outward = (ready, start, raised, over, end)
    if rail:
        outward = (fold, *outward)
    if obstacles is None:
        clear = all(reachable_leg(a[:3], b[:3]) for a, b in zip(outward, outward[1:]))
    else:
        # The return retraces the same tool envelope. Candidate reach was checked before sorting.
        width = (item.dx if angle == 90 else item.dy) / SCALE
        clear = all(leg_clear(a, b, obstacles, width) for a, b in zip(outward, outward[1:]))
    if clear:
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
    ranked = []
    spans = pallet_spans(area) if workcell and workcell[-1] == "pallets" else [(0, area[0])]
    fits_footprint = fits_height = fits_support = False
    highest = max((box.z + box.dz for box in placed), default=0)
    obstacles = arm_obstacles(placed, area, workcell)
    old_edges = [(min(getattr(box, axis) for box in placed), max(getattr(box, axis) + getattr(box, 'd' + axis) for box in placed)) for axis in ('x','y','z')] if placed else None
    for angle in rotations:
        dx, dy = (length, width) if angle == 0 else (width, length)
        if dy > area[1] or all(dx > right-left for left,right in spans):
            continue
        fits_footprint = True
        x_edges = {edge for left,right in spans for edge in (left,right-dx)}
        y_edges = {0, area[1] - dy}
        for box in placed:
            x_edges.update((box.x, box.x + box.dx, box.x - dx, box.x + box.dx - dx))
            y_edges.update((box.y, box.y + box.dy, box.y - dy, box.y + box.dy - dy))
        if workcell and placed:
            clamp = MOTION["clamp"]
            gap = units(clamp["openExtra"] / 2 + clamp["jawThickness"] + .004)
            edges = x_edges if angle == 90 else y_edges
            edges.update(edge + offset for edge in tuple(edges) for offset in (-gap, gap))
        x_valid = sorted(x for x in x_edges if any(left <= x <= right-dx for left,right in spans))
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
            motion = arm_move(item, angle, area, workcell, highest) if workcell else None
            if workcell and motion is None:
                continue
            supports = [box.parcel_id for box in neighbors if box.z + box.dz == z] if z else ["floor"]
            if first_fit:
                if not workcell or arm_move(item, angle, area, workcell, highest, obstacles):
                    return (item, angle, supports, motion), None
                continue
            if old_edges:
                (xmin, xmax), (ymin, ymax), (zmin, zmax) = old_edges
                volume = ((max(x + dx, xmax) - min(x, xmin)) *
                          (max(y + dy, ymax) - min(y, ymin)) *
                          (max(z + height, zmax) - min(z, zmin)))
            else:
                volume = dx * dy * height
            score = (volume, max(z + height, highest), -ratio, x + y, y, x, angle)
            ranked.append((score, item, angle, supports, motion))
    for _, item, angle, supports, motion in sorted(ranked, key=lambda candidate: candidate[0]):
        if not workcell or arm_move(item, angle, area, workcell, highest, obstacles):
            return (item, angle, supports, motion), None
    if not fits_footprint:
        return None, "允许朝向下，箱底尺寸超出堆垛区。"
    if not fits_height:
        return None, "已搜索的候选位受现有箱体或堆高限制。"
    if fits_support:
        return None, "候选位通过几何支撑，但超出示意机械臂工作空间或移动时会发生碰撞。"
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
        if workcell and any(not limits[0] <= box[axis] <= limits[1] for axis, limits in MOTION["transport"].items()):
            unplaced.append({"boxId": key, "reason": "尺寸超出示意夹具或车台范围，留在设备区外待处理。"})
            continue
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


def solve_case(data, rail_bay=False, compare=True):
    if isinstance(data, dict) and data.get("layout") in ("rail-rows/2", "rail-rows/3"):
        return solve_continuous_rows(data)
    if isinstance(data, dict) and data.get("layout") == "rail-rows/1":
        return solve_rail_rows(data)
    check(isinstance(data, dict) and data.get("schemaVersion") == "packing-case/1", "需要 packing-case/1 工况。")
    check(data.get("units") == {"length": "m", "mass": "kg", "up": "Y"}, "坐标需要使用米、千克、Y 轴向上。")
    case_id = text(data.get("caseId"), "工况编号")
    area_data = data.get("stackArea")
    state = data.get("actualState")
    check(isinstance(area_data, dict) and isinstance(state, dict), "缺少堆垛区或当前状态。")
    area = tuple(units(number(area_data.get(key), key, .01, 100)) for key in ("length", "width", "maxHeight"))
    spans = None
    if rail_bay == "pallets":
        area = (*area[:2], area[2] - units(MOTION["flowRows"]["pallet"]["height"]))
        spans = pallet_spans(area)
    profile = data.get("motionProfile")
    check(profile in (None, "local-demo-arm/1"), "未知机械臂工作空间模型。")
    workcell = None
    if profile:
        workcell = tuple(number(area_data.get(key), f"堆垛区 {key}", -100, 100) for key in ("x", "z"))
        if rail_bay:
            workcell += (rail_bay,)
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
        if spans:
            check(any(left <= item.x <= right-item.dx for left,right in spans),
                  f"旧箱 {key} 跨越托盘接缝，请将它调整至同一块托盘上。")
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
    baseline, _, baseline_stats = solve_variant(placed, incoming, dims, area, workcell, True) if compare else (placements, unplaced, compact_stats)
    return {
        "schemaVersion": "packing-plan/1", "caseId": case_id, "stateVersion": version,
        "planId": str(uuid4()), "source": "stocking-geometry-baseline", "placements": placements,
        "unplaced": unplaced, "elapsedMs": compact_stats["elapsedMs"], "motionProfile": profile,
        "comparison": {
            "compact": compact_stats, "firstFit": baseline_stats,
            "samePlacedBoxes": {row["boxId"] for row in placements} == {row["boxId"] for row in baseline},
        },
    }


def solve_rail_rows(data):
    started = perf_counter()
    lane_ids = [lane["id"] for lane in MOTION["railRows"]["lanes"]]
    zones = [lane + str(stop) for lane in lane_ids for stop in (1, 2)]
    state, incoming = data.get("actualState"), data.get("incomingBoxes")
    check(isinstance(state, dict) and isinstance(state.get("boxes"), list)
          and isinstance(incoming, list) and len(incoming) <= 30, "三支线工况缺少有效的箱单。")
    old = state["boxes"]
    ids = set()
    for box in old + incoming:
        check(isinstance(box, dict), "箱子数据格式无效。")
        key = text(box.get("id"), "箱号")
        check(key != "floor" and key not in ids, "箱号重复或为保留字。")
        ids.add(key)
    check(all(box.get("zoneId") in zones for box in old), "旧箱缺少有效垛位编号。")
    check(all(box.get("outlet") in lane_ids for box in incoming), "来料缺少有效出料口编号。")
    check(isinstance(data.get("stackArea"), dict) and all(data["stackArea"].get(k) == v for k, v in
          {"x":5,"z":1.2,"length":2.4,"width":1.6,"maxHeight":1.8}.items()), "三支线工况的单垛位尺寸不匹配。")
    base = {key: value for key, value in data.items() if key != "layout"}
    base["motionProfile"] = "local-demo-arm/1"
    planned, refused = {}, {}
    for lane in lane_ids:
        queue = [box for box in incoming if box["outlet"] == lane]
        check(len(queue) <= 10, "每条支线最多接收 10 件。")
        waiting = queue
        for zone_id, limit in ((lane+"1", (len(queue)+1)//2), (lane+"2", len(queue)), (lane+"1", len(queue))):
            wave = waiting[:limit]
            added = [{**box, **{k: planned[box["id"]][k] for k in ("position","rotationY","zoneId")}}
                     for box in queue if box["id"] in planned and planned[box["id"]]["zoneId"] == zone_id]
            bay_boxes = [box for box in old if box["zoneId"] == zone_id] + added
            result = solve_case({**base, "actualState": {**state, "boxes": bay_boxes},
                                 "incomingBoxes": wave}, rail_bay=True, compare=False)
            rows = {row["boxId"]: row for row in result["placements"]}
            failures = {row["boxId"]: row["reason"] for row in result["unplaced"]}
            passed = 0
            for box in wave:
                key = box["id"]
                if key in rows:
                    planned[key] = {**rows[key], "zoneId": zone_id}
                elif failures[key].startswith("尺寸超出示意"):
                    refused[key] = failures[key]
                else:
                    break
                passed += 1
            waiting = waiting[passed:]
        if waiting:
            for box in waiting:
                key = box["id"]
                refused[key] = failures.get(key, f"{lane} 支线队首待处理，后续货物在积放线上等待。")
    return {
        "schemaVersion": "packing-plan/1", "layout": "rail-rows/1", "caseId": data["caseId"],
        "stateVersion": state["version"], "planId": str(uuid4()), "source": "stocking-geometry-baseline",
        "placements": [planned[b["id"]] for b in incoming if b["id"] in planned],
        "unplaced": [{"boxId": b["id"], "reason": refused[b["id"]]} for b in incoming if b["id"] in refused],
        "elapsedMs": round((perf_counter()-started)*1000,2), "motionProfile": "rail-rows/1",
    }


def solve_continuous_rows(data):
    started = perf_counter()
    spec = MOTION["flowRows"]
    lane_ids = {lane["id"] for lane in spec["lanes"]}
    state, incoming = data.get("actualState"), data.get("incomingBoxes")
    check(isinstance(state, dict) and isinstance(state.get("boxes"), list)
          and isinstance(incoming, list) and len(incoming) <= 30, "三支线工况缺少有效的箱单。")
    old = state["boxes"]
    ids = set()
    for box in old + incoming:
        check(isinstance(box, dict), "箱子数据格式无效。")
        key = text(box.get("id"), "箱号")
        check(key != "floor" and key not in ids, "箱号重复或为保留字。")
        ids.add(key)
    check(all(box.get("zoneId") in lane_ids for box in old), "旧箱缺少有效连续堆垛区编号。")
    check(all(box.get("outlet") in lane_ids for box in incoming), "来料缺少有效出料口编号。")
    area = data.get("stackArea")
    check(isinstance(area, dict) and all(area.get(k) == v for k,v in spec["area"].items()), "连续堆垛区尺寸不匹配。")
    base = {k:v for k,v in data.items() if k != "layout"}
    base["motionProfile"] = "local-demo-arm/1"
    placed, refused = {}, {}
    layout = data["layout"]
    workcell = "pallets" if layout == "rail-rows/3" else "continuous"
    for lane in spec["lanes"]:
        key = lane["id"]
        result = solve_case({**base, "actualState": {**state, "boxes":[b for b in old if b["zoneId"] == key]},
                             "incomingBoxes":[b for b in incoming if b["outlet"] == key]}, rail_bay=workcell, compare=False)
        placed.update((r["boxId"],{**r,"zoneId":key}) for r in result["placements"])
        refused.update((r["boxId"],r) for r in result["unplaced"])
    return {
        "schemaVersion":"packing-plan/1", "layout":layout, "caseId":data["caseId"],
        "stateVersion":state["version"], "planId":str(uuid4()), "source":"stocking-geometry-baseline",
        "placements":[placed[b["id"]] for b in incoming if b["id"] in placed],
        "unplaced":[refused[b["id"]] for b in incoming if b["id"] in refused],
        "elapsedMs":round((perf_counter()-started)*1000,2), "motionProfile":layout,
    }
