"""Exhaustive reference for single-file and single-column loading.

The fixtures force a one-dimensional layout, so permutations of the three
distinct unit IDs exhaust all possible physical orders. The reference does
not call any planner, collision checker, support solver, or dependency builder.
"""
from functools import lru_cache
from itertools import permutations
import unittest

from truck import compile_order


LENGTH, WIDTH, HEIGHT = 100, 60, 40
WALL, GAP, JAW, HEADROOM = 2, 4, 1, 2
MASS = 10


def _case(kind, slots, properties, manifest_order):
    length = slots * LENGTH + (slots - 1) * GAP if kind == "lane" else LENGTH
    height = (HEIGHT if kind == "lane" else slots * HEIGHT) + HEADROOM
    raw = {
        "truck": {"length_mm": length + 2*WALL, "width_mm": WIDTH + 2*WALL,
                  "height_mm": height, "door_width_mm": WIDTH + 2*WALL,
                  "door_height_mm": height, "wall_mm": WALL, "gap_mm": GAP,
                  "payload_kg": 100, "obstacles": []},
        "equipment": {"grip_side_mm": JAW, "grip_top_mm": HEADROOM,
                      "robot_max_kg": 20, "robot_max_dims_mm": [LENGTH, WIDTH, HEIGHT],
                      "agv_max_kg": 30},
        "timing": dict.fromkeys(("pick_s","assemble_s","agv_s","handoff_s","robot_s","confirm_s"), 1),
        "materials": [], "manifest": [],
    }
    for index, (stop, capacity) in enumerate(properties):
        raw["materials"].append({"sku":f"K{index}", "dims_mm":[LENGTH, WIDTH, HEIGHT],
                                 "weight_kg":MASS, "top_load_kg":capacity, "invertible":False,
                                 "orientations":["XYZ"]})
    for index in manifest_order:
        raw["manifest"].append({"sku":f"K{index}", "quantity":1, "stop":properties[index][0]})
    return raw


def _truth(kind, slots, properties):
    valid = set()
    n = len(properties)
    if n > slots:
        return valid
    for order in permutations(range(n)):
        stops = [properties[i][0] for i in order]
        if stops != sorted(stops, reverse=True):
            continue
        if kind == "column" and any(properties[i][1] < MASS * (n-1-rank)
                                    for rank, i in enumerate(order)):
            continue
        valid.add(order)
    return valid


def _certificate_ok(kind, raw, plan, feasible_orders):
    """Check the physical placement, IDs, loading and delivery sequence directly."""
    dims = (LENGTH, WIDTH, HEIGHT)
    ids = {f"K{i}-0001": i for i in range(len(raw["manifest"]))}
    poses = plan["placements"]
    if len(poses) != len(ids) or {p["id"] for p in poses} != set(ids):
        return False
    if any((p["dx"], p["dy"], p["dz"]) != dims or p["orientation"] != "XYZ"
           or p["y"] != WALL for p in poses):
        return False
    if kind == "lane":
        ordered = sorted(poses, key=lambda p:p["x"])
        if (any(p["z"] != 0 or p["x"] < WALL
                or p["x"]+LENGTH > raw["truck"]["length_mm"]-WALL for p in ordered)
                or any(p["x"]+LENGTH+GAP > q["x"] for p,q in zip(ordered,ordered[1:]))):
            return False
    else:
        ordered = sorted(poses, key=lambda p:p["z"])
        if any(p["x"] != WALL or p["z"] != i*HEIGHT for i,p in enumerate(ordered)):
            return False
        if ordered[-1]["z"] + HEIGHT + HEADROOM > raw["truck"]["door_height_mm"]:
            return False
    keys = [p["id"] for p in ordered]
    return (tuple(ids[k] for k in keys) in feasible_orders
            and plan.get("recommended_order") == keys
            and plan.get("unloading_order") == list(reversed(keys)))


def _families():
    # A one-layer lane. The two-slot variant cannot fit the third box.
    for slots in (2, 3):
        for stops in ((1, 1, 2), (1, 2, 3)):
            yield "lane", slots, tuple((stop, 0) for stop in stops)
    # A one-footprint column. Ratings refer to all cargo carried above the unit.
    for properties in (
        ((1, 0), (1, 10), (1, 20)),
        ((3, 0), (2, 10), (1, 20)),
        ((2, 10), (2, 20), (1, 0)),
        ((1, 0), (2, 20), (1, 0)),
        ((3, 20), (2, 10), (1, 0)),
    ):
        yield "column", 3, properties


@lru_cache(maxsize=1)
def oracle_counts():
    """Return a JSON-serializable report for 54 independent manifest inputs."""
    labels = ("cases", "true_positive", "false_positive", "false_negative",
              "true_negative", "invalid_certificates")
    counts = {kind:dict.fromkeys(labels, 0) for kind in ("lane", "column", "total")}
    misses = []
    for kind, slots, properties in _families():
        truth = _truth(kind, slots, properties)
        for order in permutations(range(len(properties))):
            raw = _case(kind, slots, properties, order)
            _, _, plan = compile_order(raw, "best")
            solved = plan["status"] == "complete"
            label = ("true_positive" if truth else "false_positive") if solved else (
                "false_negative" if truth else "true_negative")
            bad = solved and not _certificate_ok(kind, raw, plan, truth)
            for group in (kind, "total"):
                counts[group]["cases"] += 1
                counts[group][label] += 1
                counts[group]["invalid_certificates"] += int(bad)
            if bad or label.startswith("false"):
                misses.append({"family":kind, "slots":slots, "stop_and_top_load_kg":properties,
                               "manifest_order":order, "classification":label,
                               "invalid_certificate":bad})
    counts["disagreements"] = misses
    return counts


class SmallOracleTests(unittest.TestCase):
    def test_exhaustive_reference_counts(self):
        counts = oracle_counts()
        self.assertEqual(counts["lane"]["cases"], 24)
        self.assertEqual(counts["column"]["cases"], 30)
        self.assertEqual(counts["total"]["true_positive"] + counts["total"]["false_negative"], 30)
        self.assertEqual(counts["total"]["true_negative"] + counts["total"]["false_positive"], 24)

    def test_best_matches_oracle_and_exports_valid_sequences(self):
        counts = oracle_counts()
        self.assertEqual(counts["disagreements"], [], counts["total"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
