"""Truck manifest normalization. All lengths are integer mm, masses are kg, times are s."""
from __future__ import annotations

from collections import Counter
from itertools import permutations
from math import fsum, isfinite, prod


class InputIssue(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _mapping(value, field):
    if not isinstance(value, dict):
        raise InputIssue("invalid_input", f"{field} 必须是对象。")
    return value


def _rows(data, field):
    value = data.get(field)
    if not isinstance(value, list) or not value:
        raise InputIssue(field, f"{field} 需要非空列表。")
    return value


def _numeric(value, field, *, integer=False, positive=False):
    if integer:
        valid = type(value) is int
    else:
        valid = type(value) in (int, float) and isfinite(value)
    if not valid or value < 0 or (positive and value == 0):
        raise InputIssue(field, f"{field} 需要{'正' if positive else '非负'}{'整数' if integer else '有限数值'}。")
    return value


def _text(value, field):
    if not isinstance(value, str) or not value.strip():
        raise InputIssue(field, f"{field} 需要非空文字。")
    return value.strip()


def _boolean(value, field):
    if type(value) is not bool:
        raise InputIssue(field, f"{field} 需要 true 或 false。")
    return value


def _dimensions(value, field):
    if not isinstance(value, list) or len(value) != 3:
        raise InputIssue(field, f"{field} 须有三个轴的尺寸，按 X、Y、Z 排列。")
    return [_numeric(n, field, integer=True, positive=True) for n in value]


def _configuration(raw):
    source = _mapping(raw.get("truck"), "truck")
    truck = {key: _numeric(source.get(key), key, integer=True, positive=True)
             for key in ("length_mm", "width_mm", "height_mm", "door_width_mm", "door_height_mm")}
    for key in ("wall_mm", "gap_mm"):
        truck[key] = _numeric(source.get(key), key, integer=True)
    truck["payload_kg"] = _numeric(source.get("payload_kg"), "payload_kg", positive=True)
    truck["carrier_kg"] = _numeric(source.get("carrier_kg", 0), "carrier_kg")
    if truck["carrier_kg"] > truck["payload_kg"]:
        raise InputIssue("payload", "车载载具自重超过额定载质量。")
    if 2*truck["wall_mm"] >= min(truck["length_mm"], truck["width_mm"]):
        raise InputIssue("net_space", "四周预留量没有留下可用的车厢底面积。")
    if truck["door_width_mm"] > truck["width_mm"] or truck["door_height_mm"] > truck["height_mm"]:
        raise InputIssue("door", "车门净开口超过车厢内宽或内高。")
    obstacles = source.get("obstacles", [])
    if not isinstance(obstacles, list):
        raise InputIssue("obstacles", "truck.obstacles 需要列表。")
    truck["obstacles"] = []
    for index, obstacle in enumerate(obstacles, 1):
        _mapping(obstacle, f"障碍物 {index}")
        block = {k: _numeric(obstacle.get(k), k, integer=True, positive=k.startswith("d"))
                 for k in ("x", "y", "z", "dx", "dy", "dz")}
        if any(block[a]+block["d"+a] > truck[k] for a,k in
               zip("xyz", ("length_mm", "width_mm", "height_mm"))):
            raise InputIssue("obstacles", f"障碍物 {index} 超出车厢内边界。")
        truck["obstacles"].append(block)

    source = _mapping(raw.get("equipment"), "equipment")
    equipment = {key: _numeric(source.get(key), key, integer=True)
                 for key in ("grip_side_mm", "grip_top_mm")}
    for key in ("robot_max_kg", "agv_max_kg"):
        equipment[key] = _numeric(source.get(key), key, positive=True)
    equipment["agv_carrier_kg"] = _numeric(source.get("agv_carrier_kg", 0), "agv_carrier_kg")
    equipment["robot_max_dims_mm"] = _dimensions(source.get("robot_max_dims_mm"), "robot_max_dims_mm")
    timing_source = _mapping(raw.get("timing"), "timing")
    timing = {key: _numeric(timing_source.get(key), key) for key in
              ("pick_s", "assemble_s", "agv_s", "handoff_s", "robot_s", "confirm_s")}
    timing["buffer_move_s"] = _numeric(timing_source.get("buffer_move_s", 0), "buffer_move_s")
    timing["buffer_wait_s"] = _numeric(timing_source.get("buffer_wait_s", timing["agv_s"]), "buffer_wait_s")
    meta = _mapping(raw.get("metadata", {}), "metadata")
    return {"truck": truck, "equipment": equipment, "timing": timing, "metadata": dict(meta)}


def _material(entry):
    sku = _text(entry.get("sku"), "sku")
    dims = _dimensions(entry.get("dims_mm"), "dims_mm")
    weight = _numeric(entry.get("weight_kg"), "weight_kg", positive=True)
    capacity = _numeric(entry.get("top_load_kg"), "top_load_kg")
    invertible = _boolean(entry.get("invertible"), "invertible")
    side = _boolean(entry.get("allow_side", False), "allow_side")
    up_axis = entry.get("up_axis", "Z")
    if up_axis not in ("X", "Y", "Z"):
        raise InputIssue("up_axis", "up_axis 需为原始尺寸中的 X、Y 或 Z 轴。")
    # Axis strings map local box axes to truck X/Y/Z. Use positive face up;
    # the unsigned geometry format does not issue face-down handling commands.
    upright = ["".join(order) for order in permutations("XYZ") if order[2] == up_axis]
    rotations = entry.get("orientations", upright)
    if (not isinstance(rotations, list) or not rotations or
            any(not isinstance(r,str) or sorted(r)!=list("XYZ") or
                (not side and r[2]!=up_axis) for r in rotations)):
        raise InputIssue("orientations", "朝向必须是三个轴的排列；侧放需显式允许。")
    return {"sku":sku, "name":_text(entry.get("name",sku),"name"), "dims_mm":dims,
            "weight_kg":weight, "top_load_kg":capacity, "invertible":invertible,
            "allow_side":side, "up_axis":up_axis, "orientations":list(dict.fromkeys(rotations))}


def _eligible(material, case):
    truck, equipment = case["truck"], case["equipment"]
    weight = material["weight_kg"]
    if weight > equipment["robot_max_kg"]:
        raise InputIssue("robot_weight", "单件重量超过机器人的有效抓取载荷。")
    if weight + equipment["agv_carrier_kg"] > equipment["agv_max_kg"]:
        raise InputIssue("agv_weight", "单件和随行载具的合计重量超过 AGV 单趟载荷。")
    dims = material["dims_mm"]
    sizes = {r:tuple(dims["XYZ".index(a)] for a in r) for r in material["orientations"]}
    side, top = equipment["grip_side_mm"], equipment["grip_top_mm"]
    net_x = truck["length_mm"]-2*truck["wall_mm"]
    net_y = truck["width_mm"]-2*truck["wall_mm"]
    fits = [r for r,(dx,dy,dz) in sizes.items()
            if dx<=net_x and dy<=net_y and dz<=truck["height_mm"]]
    if not fits:
        raise InputIssue("net_space", "所有允许朝向均超过车厢货物净空间。")
    fits = [r for r in fits if sizes[r][1]+2*side<=truck["door_width_mm"] and
            sizes[r][2]+top<=truck["door_height_mm"]]
    if not fits:
        raise InputIssue("door", "所有可装朝向的货物及夹具包络均无法通过车门净开口。")
    # The gripper limit is expressed in loaded axes, not unrotated master dimensions.
    limit = equipment["robot_max_dims_mm"]
    fits = [r for r in fits if all(actual<=allowed for actual,allowed in zip(sizes[r],limit))]
    if not fits:
        raise InputIssue("robot_dims", "所有可通过朝向的尺寸均超过抓具适配范围。")
    return fits


def summary(units):
    return {"count":len(units), "volume_m3":sum(prod(u["dims_mm"]) for u in units)/1_000_000_000,
            "weight_kg":fsum(u["weight_kg"] for u in units)}


def prepare(raw):
    """Return (normalized case, eligible units, alerts). Any alert blocks dispatch."""
    alerts = []
    case, units = {}, []

    def record(issue, **where):
        alerts.append({"code": issue.code, "message": str(issue), **where})

    try:
        _mapping(raw, "case")
        case = _configuration(raw)
        materials = _rows(raw,"materials")
        manifest = _rows(raw,"manifest")
    except InputIssue as issue:
        record(issue)
        return case,units,alerts

    catalog, seen, ambiguous = {}, set(), set()
    for index,entry in enumerate(materials,1):
        sku = None
        try:
            _mapping(entry,f"materials[{index}]")
            sku = _text(entry.get("sku"),"sku")
            if sku in seen:
                ambiguous.add(sku)
                raise InputIssue("duplicate_sku", f"物料主数据中存在重复 SKU {sku}。")
            seen.add(sku)
            catalog[sku] = _material(entry)
        except InputIssue as issue:
            record(issue, material_row=index, **({"sku":sku} if sku else {}))

    serials = Counter()
    known_mass = []
    for index,line in enumerate(manifest,1):
        sku = None
        try:
            _mapping(line,f"manifest[{index}]")
            sku = _text(line.get("sku"),"sku")
            quantity = _numeric(line.get("quantity"),"quantity",integer=True,positive=True)
            if sku not in seen:
                raise InputIssue("unknown_sku", f"物料主数据中找不到 {sku}。")
            if sku in ambiguous or sku not in catalog:
                raise InputIssue("invalid_material", f"{sku} 的主数据有误，无法生成指令。")
            material = catalog[sku]
            stop = _numeric(line.get("stop",1),"stop",integer=True,positive=True)
            batch = _text(line.get("batch",f"line-{index:03d}"),"batch")
            assemble = _boolean(line.get("assemble",False),"assemble")
            known_mass.append(quantity*material["weight_kg"])
            start = serials[sku]+1
            serials[sku] += quantity
            rotations = _eligible(material,case)
            for serial in range(start,start+quantity):
                units.append({**material, "id":f"{sku}-{serial:04d}", "dims_mm":list(material["dims_mm"]),
                              "orientations":list(rotations),"stop":stop,"batch":batch,"assemble":assemble})
        except InputIssue as issue:
            record(issue, manifest_row=index, **({"sku":sku} if sku else {}))

    truck = case["truck"]
    required = fsum(known_mass)+truck["carrier_kg"]
    if required > truck["payload_kg"]+1e-9:
        record(InputIssue("payload",f"已知货物和车载载具共 {required:g} kg，超过额定 {truck['payload_kg']:g} kg。"))
    return case, units, alerts
