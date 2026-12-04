"""Four physical units, two independent lanes, and one pair of interchangeable units."""
import json
import unittest
from pathlib import Path

from dispatch import simulate, valid_confirmation
from geometry import validate_layout
from model import prepare


def two_lane_fixture():
    raw = json.loads(Path(__file__).with_name("example.json").read_text(encoding="utf-8-sig"))
    material = dict(raw["materials"][0], sku="EQ", dims_mm=[300, 200, 120], orientations=["XYZ"])
    raw.update(
        materials=[material, dict(material, sku="R"), dict(material, sku="S")],
        manifest=[dict(sku="EQ", quantity=2), dict(sku="R", quantity=1), dict(sku="S", quantity=1)],
    )
    raw["truck"].update(length_mm=710, width_mm=650, height_mm=180, wall_mm=30,
                        gap_mm=30, door_width_mm=650, door_height_mm=180, obstacles=[])
    raw["equipment"].update(grip_side_mm=5, grip_top_mm=5)
    case, units, alerts = prepare(raw)
    if alerts:
        raise AssertionError(alerts)
    case["arrival_boundary"] = "truck_gate"
    coords = [(30, 30), (360, 30), (30, 330), (360, 330)]
    poses = [dict(id=u["id"], x=x, y=y, z=0, dx=300, dy=200, dz=120, orientation="XYZ")
             for u, (x, y) in zip(units, coords)]
    return case, units, poses


class LocalRecoveryTest(unittest.TestCase):
    def setUp(self):
        self.case, self.units, self.poses = two_lane_fixture()
        self.ids = [u["id"] for u in self.units]

    def simulate_order(self, order, budget=1000):
        return simulate(self.case, self.units, self.poses, list(enumerate(order)),
                        policy="hybrid", buffer_capacity=0, repair_budget_ms=budget)

    def test_swap_then_repair_preserves_reserved_and_loaded_physical_units(self):
        first, twin, deeper, nearer = self.ids
        deps, error = validate_layout(self.case, self.units, self.poses)
        self.assertIsNone(error)
        self.assertEqual(deps, {first:set(), twin:{first}, deeper:set(), nearer:{deeper}})
        order = [twin, nearer, deeper, first]
        result = self.simulate_order(order)
        self.assertEqual(result["status"], "complete", result["reason"])
        self.assertEqual(result["loaded_ids"], order)
        self.assertEqual(result["metrics"]["equivalent_swaps"], 1)
        self.assertEqual(result["metrics"]["repairs"], 1)
        commits = [e for e in result["events"] if e["type"] == "repair_commit"]
        self.assertEqual(len(commits), 1)
        commit = commits[0]
        self.assertEqual(set(commit["neighborhood_ids"]), {deeper, nearer})
        self.assertEqual(commit["completed_prefix"], [twin])
        self.assertEqual(commit["reserved_ids"], [first])
        self.assertEqual(commit["frozen_unloaded_count"], 1)
        self.assertGreater(commit["version"], commit["previous_version"])

        # After substitution, 'first' owns 'twin's original pending slot. The
        # physical 'twin' is already loaded at 'first's original location.
        before = {p["id"]:p for p in self.poses}
        before[first], before[twin] = dict(before[twin], id=first), dict(before[first], id=twin)
        actual = {p["id"]:p for p in result["placements"]}
        self.assertEqual(actual[twin], before[twin])
        self.assertEqual(actual[first], before[first])
        moved = {k for k in self.ids if before[k] != actual[k]}
        self.assertTrue(moved)
        self.assertTrue(moved <= {deeper, nearer})
        self.assertEqual(moved, set(commit["moved_ids"]))
        self.assertEqual(commit["moved_from"], {k:before[k] for k in moved})
        self.assertEqual(commit["moved_to"], {k:actual[k] for k in moved})
        self.assertIsNone(validate_layout(self.case, self.units, result["placements"])[1])

    def test_expired_budget_keeps_last_confirmed_load(self):
        first, twin, deeper, nearer = self.ids
        result = self.simulate_order([twin, nearer, deeper, first], budget=0)
        self.assertEqual(result["status"], "blocked")
        self.assertEqual(result["reason_code"], "repair_timeout")
        self.assertEqual(result["loaded_ids"], [twin])
        self.assertEqual(result["placements"], [dict(self.poses[0], id=twin)])
        self.assertGreaterEqual(result["metrics"]["repair_timeouts"], 1)
        self.assertFalse(any(e["type"] == "repair_commit" for e in result["events"]))

    def test_independent_lane_reorders_without_moving_any_slot(self):
        first, twin, deeper, nearer = self.ids
        order = [deeper, first, twin, nearer]
        result = self.simulate_order(order, budget=0)
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["loaded_ids"], order)
        self.assertEqual(result["metrics"]["repairs"], 0)
        self.assertGreaterEqual(result["metrics"]["reorder_only"], 1)
        self.assertEqual({p["id"]:p for p in result["placements"]}, {p["id"]:p for p in self.poses})

    def test_stale_or_duplicate_confirmation_is_rejected(self):
        key = self.ids[0]
        command = {"id":key, "version":3}
        receipt = dict(command)
        self.assertTrue(valid_confirmation(command, receipt, 3, set()))
        self.assertFalse(valid_confirmation(command, receipt, 4, set()))
        self.assertFalse(valid_confirmation(command, dict(receipt, version=2), 3, set()))
        self.assertFalse(valid_confirmation(command, dict(receipt, id=self.ids[1]), 3, set()))
        self.assertFalse(valid_confirmation(command, receipt, 3, {key}))


if __name__ == "__main__":
    unittest.main()

