"""Offline regressions. Output tests retain each unique run under warehouse/output."""
import csv
import json
from pathlib import Path
import unittest
from uuid import uuid4

from placement_search import Surface
from warehouse_packing import (
    ExtremePointPacker, Parcel, PackingResult, Placement, SpatialIndex,
    generate_parcels, optimize, validate_result, write_outputs,
)


def solve(boxes, warehouse):
    result = optimize(boxes,warehouse,1,42,.8,500,verbose=False)
    validate_result(result,boxes,warehouse,.8)
    return result


class OfflineTests(unittest.TestCase):
    def test_two_equally_scored_rotations(self):
        parcels = [Parcel("A",400,300,50),Parcel("B",400,200,50)]
        warehouse = (400,500,50)
        self.assertIsNone(ExtremePointPacker(warehouse,mode="parity").pack(parcels))
        for order in (parcels,parcels[::-1]):
            result = ExtremePointPacker(warehouse).pack(order)
            self.assertIsNotNone(result)
            validate_result(result,order,warehouse,.8)
            self.assertEqual(result.objective[0],400*500*50)

    def test_default_frontier_limit(self):
        parcels = [Parcel(str(i),500,500,500) for i in range(600)]
        result = solve(parcels,(15000,10000,500))
        self.assertEqual(len(result.placements),600)
        self.assertFalse(result.unplaced)

    def test_fast_kernel_matches_original(self):
        for seed in (7,42,2024):
            boxes = generate_parcels(28,seed)
            warehouse = (14000,8500,6000)
            original = ExtremePointPacker(warehouse,mode="parity").pack(boxes)
            fast = ExtremePointPacker(warehouse,mode="fast-only").pack(boxes)
            self.assertIsNotNone(original)
            self.assertEqual(fast,original)

    def test_empty_frontier_and_partial_accounting(self):
        boxes = [Parcel("A",10,10,10),Parcel("B",1,1,1)]
        warehouse = (10,10,10)
        self.assertIsNone(ExtremePointPacker(warehouse).pack(boxes))
        result = solve(boxes,warehouse)
        self.assertEqual(result.unplaced,{"B":"no_feasible_candidate"})
        result.unplaced.clear()
        with self.assertRaises(AssertionError):
            validate_result(result,boxes,warehouse,.8)

    def test_skip_oversized_and_report_zero_placed(self):
        big,small = Parcel("large",600,600,600),Parcel("small",50,50,50)
        for boxes in ([big,small],[big]):
            result = solve(boxes,(100,100,100))
            self.assertEqual(result.unplaced,{"large":"oversize"})
            self.assertEqual(len(result.placements),len(boxes)-1)

    def test_exact_queries_on_off_grid_contacts(self):
        parcel = Parcel("above",20,20,10)
        surface = Surface((100,100,20),[parcel],SpatialIndex())
        surface.add(Placement("base",0,0,0,20,20,10,1.))
        queried = list(surface.grid_options(parcel,{(5,0)},(20,20,10),.8,Placement))
        self.assertFalse(any(box.dx==20 and box.dy==20 for _,box,_ in queried))
        surface.add(Placement("off_grid",31,0,0,20,20,10,1.))
        self.assertIsNone(surface.grid)

    def test_continuous_fallback_matches_original(self):
        boxes = [Parcel("p",101,73,43),Parcel("q",99,71,39)]
        warehouse = (3001,2001,61)
        self.assertIsNone(Surface(warehouse,boxes,SpatialIndex()).grid)
        self.assertEqual(ExtremePointPacker(warehouse,mode="parity").pack(boxes),
                         ExtremePointPacker(warehouse,mode="fast-only").pack(boxes))

    def test_independent_capacity_check(self):
        parcels = [Parcel("base",50,50,50,max_load=0),Parcel("upper",50,50,50,weight=1)]
        result = solve(parcels,(50,50,100))
        self.assertEqual(len(result.placements),1)
        forced = PackingResult([Placement("base",0,0,0,50,50,50,1.),
                                Placement("upper",0,0,50,50,50,50,1.)],50,50,100)
        with self.assertRaises(AssertionError):
            validate_result(forced,parcels,(50,50,100),.8)

    def test_export_and_repeat_leave_original_bytes_intact(self):
        # Exact support 6/7 cannot be stored losslessly with six fixed decimals.
        boxes = [Parcel("bottom",60,70,10,weight=2,max_load=5),Parcel("top",70,70,10)]
        warehouse = (70,70,20)
        result = PackingResult([Placement("bottom",0,0,0,60,70,10,1.),
                                Placement("top",0,0,10,70,70,10,6/7)],70,70,20)
        validate_result(result,boxes,warehouse,.8)
        path = Path(__file__).resolve().parent / "output" / f"test-export-{uuid4().hex}"
        def export():
            return write_outputs(path,result,boxes,warehouse,42,1,.8,500,0,verbose=False)
        self.assertEqual(export(),path)
        files = [(path/name) for name in ("placements.csv","summary.json","layout.svg")]
        contents = [f.read_bytes() for f in files]
        repeated = export()
        self.assertNotEqual(repeated,path)
        self.assertEqual(contents,[f.read_bytes() for f in files])
        with files[0].open(encoding="utf-8-sig",newline="") as handle:
            bottom,top = csv.DictReader(handle)
        self.assertEqual(float(top["support_ratio"]),6/7)
        self.assertEqual(float(bottom["weight_kg"]),2)
        self.assertEqual(float(bottom["max_load_kg"]),5)
        self.assertEqual(top["weight_source"],"density_estimate")
        summary = json.loads(files[1].read_text(encoding="utf-8"))
        self.assertEqual(summary["plan_status"],"complete")
        self.assertTrue(summary["static_equilibrium_verified"])
        self.assertEqual(summary["missing_max_load_input_count"],1)


if __name__ == "__main__":
    unittest.main()
