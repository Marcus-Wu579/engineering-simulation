import json
import unittest
from copy import deepcopy
from time import perf_counter

from dispatch import simulate
from evaluation import narrow_truck, stacked_truck, trace_for
from geometry import plan_layout, ready_pose, validate_layout
from model import prepare, summary
from truck import HERE, arrival_trace, compile_order, read_json


def example():
    return json.loads(read_json(HERE / "example.json"))


def at(unit, x, y, z):
    dx, dy, dz = unit["dims_mm"]
    return dict(id=unit["id"], x=x, y=y, z=z, dx=dx, dy=dy, dz=dz, orientation="XYZ")


class DispatchContract(unittest.TestCase):
    def test_manifest_and_complete_geometry(self):
        case, units, plan = compile_order(example())
        self.assertEqual(plan["status"], "complete", plan["alerts"])
        numbers = summary(units)
        self.assertEqual(numbers["count"], 25)
        self.assertAlmostEqual(numbers["weight_kg"], 102.4)
        self.assertAlmostEqual(numbers["volume_m3"], .4704)
        poses = plan["placements"]
        self.assertEqual(len({p["id"] for p in poses}), 25)
        self.assertIsNone(validate_layout(case, units, poses)[1])
        done = set()
        for k in plan["recommended_order"]:
            self.assertTrue(set(plan["depends_on"][k]) <= done)
            done.add(k)

    def test_unmatched_and_overweight_block_whole_dispatch(self):
        for failure in ("sku", "weight", "count", "robot", "agv", "door"):
            with self.subTest(failure=failure):
                raw = example()
                if failure == "sku":
                    raw["manifest"][0]["sku"] = "UNKNOWN"
                if failure == "weight":
                    for row in raw["manifest"]:
                        row["quantity"] *= 25
                if failure == "count":
                    raw["manifest"][0]["quantity"] = 1.5
                if failure == "robot":
                    raw["equipment"]["robot_max_kg"] = 5
                if failure == "agv":
                    raw["equipment"]["agv_max_kg"] = 5
                if failure == "door":
                    raw["truck"]["door_width_mm"] = 100
                _, _, plan = compile_order(raw)
                self.assertEqual(plan["status"], "invalid")
                self.assertTrue(plan["alerts"])
                self.assertFalse(plan["placements"])

    def test_front_to_rear_access_and_unloading_stops(self):
        case, units, alerts = prepare(narrow_truck(example()))
        self.assertFalse(alerts)
        deep, near = units
        first, second = at(deep, 35, 60, 0), at(near, 375, 60, 0)
        deps, reason = validate_layout(case, units, [first, second])
        self.assertIsNone(reason)
        self.assertIn(deep["id"], deps[near["id"]])
        self.assertFalse(ready_pose(case, deep, first, [(near, second)]))
        self.assertTrue(ready_pose(case, near, second, [(deep, first)]))
        deep_early, near_late = dict(deep, stop=1), dict(near, stop=2)
        self.assertIsNotNone(validate_layout(case, [deep_early, near_late], [first, second])[1])

    def test_contact_capacity_and_geometry_identity(self):
        case, units, alerts = prepare(stacked_truck(example()))
        self.assertFalse(alerts)
        base, top = units[:2]
        p, q = at(base, 35, 60, 0), at(top, 35, 60, 120)
        self.assertFalse(ready_pose(case, top, q, []))
        deps, reason = validate_layout(case, [base, top], [p, q])
        self.assertIsNone(reason)
        self.assertIn(base["id"], deps[top["id"]])
        weak = dict(base, top_load_kg=top["weight_kg"] - .1)
        self.assertIsNotNone(validate_layout(case, [weak, top], [p, q])[1])
        self.assertIsNotNone(validate_layout(case, [base, top], [p, dict(q, dx=q["dx"] - 1)])[1])
        self.assertIsNotNone(validate_layout(case, [base, top], [p, dict(q, z=125)])[1])

    def test_fixture_obstacle_and_deadline(self):
        case, units, alerts = prepare(narrow_truck(example()))
        self.assertFalse(alerts)
        behind = at(units[0], 35, 60, 0)
        case["truck"]["obstacles"] = [dict(x=510, y=0, z=0, dx=40, dy=320, dz=180)]
        self.assertFalse(ready_pose(case, units[0], behind, []))
        _, reason = plan_layout(case, units, deadline=perf_counter() - .2)
        self.assertTrue(reason)

    def test_no_bypass_and_physical_buffer(self):
        case, units, plan = compile_order(narrow_truck(example()))
        self.assertEqual(plan["status"], "complete")
        trace = trace_for(plan["recommended_order"], "reverse")
        for capacity, expect in ((0, "blocked"), (1, "complete")):
            with self.subTest(capacity=capacity):
                result = simulate(case, units, plan["placements"], trace, "fixed", capacity)
                self.assertEqual(result["status"], expect, result)
                self.assertLessEqual(result["metrics"]["buffer_peak"], capacity)
        fixed = deepcopy(plan["placements"])
        result = simulate(case, units, plan["placements"], trace, "hybrid", 0, 500)
        self.assertEqual(result["status"], "complete", result)
        self.assertEqual(plan["placements"], fixed)
        self.assertEqual(result["loaded_ids"], [k for _, k in trace])
        self.assertIsNone(validate_layout(case, units, result["placements"])[1])

    def test_missing_arrival_and_bad_trace(self):
        case, units, plan = compile_order(narrow_truck(example()))
        ids = plan["recommended_order"]
        result = simulate(case, units, plan["placements"], [(0, ids[0])], "hybrid", 1)
        self.assertNotEqual(result["status"], "complete")
        self.assertIsNone(result["metrics"]["makespan_s"])
        for bad in ([dict(id=ids[0], time_s=-1)], [dict(id=ids[0], time_s=1)] * 2,
                    [dict(id="?", time_s=0)], [dict(id=ids[0], time_s=float("nan"))]):
            with self.assertRaises(ValueError):
                arrival_trace(bad, ids)


if __name__ == "__main__":
    unittest.main(verbosity=2)
