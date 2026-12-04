"""Regression cases for stock, FIFO, physical limits, and versioned replanning."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from solver import InvalidCase, solve_case


ORIGINAL = Path(__file__).resolve().parents[2] / "ThreeJS工位模型_v1.6"
PUBLIC = ORIGINAL / "02_接口与联调样例"


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def box(key, x=.4, y=.3, h=.2, **kwargs):
    return dict(id=key, length=x, width=y, height=h, allowedOrientations=[0,90], **kwargs)


def plain(incoming, old=()):
    return {"schemaVersion":"packing-case/1", "caseId":"workcell-test",
            "units":{"length":"m","mass":"kg","up":"Y"},
            "actualState":{"version":3,"boxes":list(old)}, "incomingBoxes":incoming,
            "stackArea":{"length":1.0,"width":1.0,"maxHeight":.2}}


class WorkcellTest(unittest.TestCase):
    def test_alternative_position_preserves_arrival_order(self):
        dimensions = [(.4,.3),(.6,.3),(.3,.2),(.6,.5),(.4,.4)]
        case = plain([box(str(i),x,y) for i,(x,y) in enumerate(dimensions)])
        greedy = solve_case({**case,"solverMode":"stable"})
        full = solve_case(case)
        self.assertEqual(len(greedy["placements"]),4)
        self.assertEqual([row["boxId"] for row in full["placements"]],["0","1","2","3","4"])
        self.assertEqual(full["diagnostics"]["lookaheadTrials"],2)

    def test_cap_and_estimated_weight_only_count_loaded_boxes(self):
        base = box("base",1,1,weight=3,maxTopLoadKg=.5)
        base.update(rotationY=0,position=dict(x=0,y=0,z=0))
        case = plain([box("new",1,1,weight=2)], [base])
        case["stackArea"]["maxHeight"] = .4
        plan = solve_case(case)
        self.assertEqual(plan["unplaced"][0]["reasonCode"], "stability")
        self.assertEqual(plan["diagnostics"]["loadedBoxCount"],1)
        self.assertEqual(plan["diagnostics"]["missingTopLoadCount"],0)
        self.assertEqual(plan["diagnostics"]["estimatedWeightCount"],0)
        self.assertTrue(plan["diagnostics"]["staticVerified"])
        geom = solve_case({**case,"solverMode":"fast-only"})
        self.assertEqual(len(geom["placements"]), 1)
        self.assertFalse(geom["diagnostics"]["staticVerified"])
        del base["maxTopLoadKg"]
        del base["weight"]
        plan = solve_case(case)
        self.assertEqual(len(plan["placements"]),1)
        self.assertEqual(plan["diagnostics"]["loadedBoxCount"],2)
        self.assertEqual(plan["diagnostics"]["missingTopLoadCount"],2)
        self.assertEqual(plan["diagnostics"]["estimatedWeightCount"],1)

    def test_version_rebase_freezes_accepted_ids_and_protects_lane_fifo(self):
        case = read_json(next(PUBLIC.glob("01_*/case.json")))
        first = solve_case(case)
        accepted = first["placements"][0]
        old_box, *pending = case["incomingBoxes"]
        self.assertEqual(old_box["id"],accepted["boxId"])
        case["actualState"]["boxes"].append({**old_box,**{k:accepted[k] for k in ("zoneId","rotationY","position")}})
        case["actualState"]["version"] += 1
        case["incomingBoxes"] = pending
        frozen = deepcopy(case)
        next_plan = solve_case({**case,"expectedStateVersion":case["actualState"]["version"]})
        self.assertEqual(case,frozen)
        self.assertEqual(next_plan["stateVersion"],first["stateVersion"]+1)
        self.assertEqual([r["boxId"] for r in next_plan["placements"]],[b["id"] for b in pending])
        with self.assertRaisesRegex(InvalidCase,"版本"):
            solve_case({**case,"expectedStateVersion":first["stateVersion"]})

    def test_cross_pallet_old_box_rejected_and_new_boxes_stay_on_one_pallet(self):
        case = read_json(next(PUBLIC.glob("01_*/case.json")))
        plan = solve_case(case)
        dims = {b["id"]:b for b in case["incomingBoxes"]}
        for row in plan["placements"]:
            length = dims[row["boxId"]]["length" if row["rotationY"]==0 else "width"]
            self.assertTrue(any(abs(row["position"]["x"]-center)+length/2 <= .76+1e-9
                                for center in (-2.34,-.78,.78,2.34)))
        case["actualState"]["boxes"][0]["position"]["x"] = 0
        with self.assertRaisesRegex(InvalidCase,"接缝"):
            solve_case(case)

    def test_disallowed_rotation(self):
        item = box("flat",.6,.4)
        item["allowedOrientations"] = [0]
        case = plain([item])
        case["stackArea"].update(length=.4,width=.6)
        self.assertEqual(solve_case(case)["unplaced"][0]["reasonCode"],"footprint")
        item["allowedOrientations"] = [90]
        self.assertEqual(solve_case(case)["placements"][0]["rotationY"],90)
        item["allowedOrientations"] = [180]
        with self.assertRaises(InvalidCase):
            solve_case(case)

    def test_motion_rejects_geometrically_valid_box(self):
        case = plain([box("x")])
        self.assertEqual(len(solve_case(case)["placements"]),1)
        case["motionProfile"] = "local-demo-arm/1"
        case["stackArea"].update(x=50,z=50)
        self.assertEqual(solve_case(case)["unplaced"][0]["reasonCode"],"motion")

    def test_legacy_layout_has_typed_failures_and_unique_loaded_counts(self):
        case = read_json(ORIGINAL/"03_项目源码"/"tests"/"fixtures"/"rail-rows-v11.json")
        case["incomingBoxes"] = [dict(case["incomingBoxes"][0],length=1.2)]
        result = solve_case(case)
        self.assertEqual(result["unplaced"][0]["reasonCode"],"transport")
        self.assertEqual(result["diagnostics"]["loadedBoxCount"],len(case["actualState"]["boxes"]))
        self.assertTrue(result["diagnostics"]["staticVerified"])


if __name__ == "__main__":
    unittest.main()
