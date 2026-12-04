import copy
import json
from pathlib import Path
import unittest

from solver import InvalidCase, solve_case


def fixture():
    return json.loads((Path(__file__).parents[1] / "public/integration/case.json").read_text(encoding="utf-8"))


class SolverTest(unittest.TestCase):
    def test_partial_result_is_computed_for_same_state(self):
        case = fixture()
        original = copy.deepcopy(case)
        plan = solve_case(case)
        self.assertEqual(case, original)
        self.assertEqual(plan["stateVersion"], case["actualState"]["version"])
        self.assertTrue(plan["placements"] and plan["unplaced"])
        self.assertIn("堆高", plan["unplaced"][0]["reason"])

    def test_old_boxes_force_rotation_and_support_stack(self):
        case = fixture()
        case["stackArea"].update(length=1.2, width=.8, maxHeight=.4)
        case["actualState"]["boxes"] = case["actualState"]["boxes"][:1]
        case["actualState"]["boxes"][0].update(length=.6, width=.8, height=.4, position={"x": -.3, "y": 0, "z": 0})
        case["incomingBoxes"] = [
            dict(id="B", length=.8, width=.6, height=.4, allowedOrientations=[0, 90]),
        ]
        self.assertEqual(solve_case(case)["placements"][0]["rotationY"], 90)
        case["actualState"]["boxes"][0].update(length=1.2, width=.8, position={"x": 0, "y": 0, "z": 0})
        case["stackArea"]["maxHeight"] = .8
        row = solve_case(case)["placements"][0]
        self.assertEqual(row["supports"], ["EX-001"])
        self.assertAlmostEqual(row["position"]["y"], .4)

    def test_old_overlap_is_a_case_error(self):
        case = fixture()
        case["actualState"]["boxes"].append({**case["actualState"]["boxes"][0], "id": "DUPLICATE-POSE"})
        with self.assertRaisesRegex(InvalidCase, "重叠"):
            solve_case(case)



    def test_workspace_rejects_otherwise_placeable_box(self):
        case = fixture()
        free = solve_case(case)
        self.assertTrue(free["placements"])
        case["motionProfile"] = "local-demo-arm/1"
        case["stackArea"]["x"] += 5
        checked = solve_case(case)
        self.assertEqual(checked["placements"], [])
        self.assertTrue(any("工作空间" in row["reason"] for row in checked["unplaced"]))

    def test_both_strategies_use_same_batch_and_validate_motion(self):
        case = fixture()
        case["motionProfile"] = "local-demo-arm/1"
        result = solve_case(case)
        self.assertTrue(result["placements"])
        self.assertTrue(all(row["motion"]["carryBottom"] >= row["position"]["y"] for row in result["placements"]))
        for stats in result["comparison"]["compact"], result["comparison"]["firstFit"]:
            self.assertEqual(stats["placed"] + stats["unplaced"], len(case["incomingBoxes"]))
