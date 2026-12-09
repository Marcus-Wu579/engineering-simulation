"""Independent offline release checks. Run with python -B test_release_geometry.py.

Reads existing benchmark artifacts without rerunning their solvers. The CSV
round trip leaves one fresh, uniquely named sample inside the release output.
"""
import csv
import json
import math
from dataclasses import replace
from pathlib import Path
import random
import sys
import unittest
from uuid import uuid4

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "warehouse"))
import warehouse_packing as packing
from placement_search import Surface


def load_rows(folder):
    with (folder / "placements.csv").open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    parcels, placements = [], []
    for row in rows:
        dimensions = [int(row[name]) for name in
                      ("original_length_mm", "original_width_mm", "original_height_mm")]
        weight = float(row["weight_kg"]) if row.get("weight_kg") else None
        capacity = float(row["max_load_kg"]) if row.get("max_load_kg") else None
        parcels.append(packing.Parcel(row["parcel_id"], *dimensions, weight, capacity))
        coords = [int(row[name]) for name in
                  ("x_mm", "y_mm", "z_mm", "placed_dx_mm", "placed_dy_mm", "placed_dz_mm")]
        placements.append(packing.Placement(row["parcel_id"], *coords, float(row["support_ratio"])))
    return parcels, placements


def independent_geometry(test, placements, dimensions, bounds, threshold, decimals):
    """Sweep pairwise in chronological order, independent of all solver indices."""
    prior = []
    for p in placements:
        test.assertEqual(sorted((p.dx, p.dy, p.dz)), sorted(dimensions[p.parcel_id]))
        test.assertTrue(0 <= p.x <= bounds[0] - p.dx and 0 <= p.y <= bounds[1] - p.dy
                        and 0 <= p.z <= bounds[2] - p.dz, p)
        area, center = 0, False
        for q in prior:
            x1, x2 = max(p.x, q.x), min(p.x + p.dx, q.x + q.dx)
            if x1 >= x2:
                continue
            y1, y2 = max(p.y, q.y), min(p.y + p.dy, q.y + q.dy)
            if y1 >= y2:
                continue
            test.assertTrue(p.z + p.dz <= q.z or q.z + q.dz <= p.z, (p, q))
            if q.z + q.dz == p.z:
                area += (x2 - x1) * (y2 - y1)
                center |= 2*x1 <= 2*p.x+p.dx <= 2*x2 and 2*y1 <= 2*p.y+p.dy <= 2*y2
        support = area / (p.dx*p.dy) if p.z else 1.
        test.assertGreaterEqual(support, threshold)
        test.assertTrue(not p.z or center, p)
        test.assertAlmostEqual(support, p.support_ratio, delta=decimals)
        prior.append(p)
    return tuple(max(getattr(p, axis) + getattr(p, "d" + axis) for p in placements) for axis in "xyz")


class OfflineReleaseGeometryTests(unittest.TestCase):
    def test_archived_benchmark_geometry_and_summary(self):
        measurements = ROOT.parent / "Stocking_v2" / "measurements"
        if not measurements.is_dir():
            self.skipTest("historical paired measurements unavailable")
        for seed, original_subdir in ((42, "output"), (7, "output_seed7"), (2024, "output_seed2024")):
            original = ROOT.parent.parent / "Stocking" / original_subdir
            source, _ = load_rows(original)
            dimensions = {p.parcel_id: (p.length, p.width, p.height) for p in source}
            total_m3 = sum(p.volume for p in source) / 1e9
            previous = json.loads((original / "summary.json").read_text(encoding="utf-8"))
            for version in ("baseline", "v2"):
                folders = sorted(measurements.glob(f"{version}-*/seed{seed}-r*/output/summary.json"))
                self.assertGreaterEqual(len(folders), 3)
                verified_layouts = set()
                for summary_path in folders:
                    with self.subTest(seed=seed, path=str(summary_path)):
                        data = json.loads(summary_path.read_text(encoding="utf-8"))
                        inputs, layout = load_rows(summary_path.parent)
                        self.assertEqual(len(inputs), len(source))
                        self.assertEqual({p.parcel_id: (p.length, p.width, p.height) for p in inputs},
                                         dimensions)
                        geometry = tuple(layout)
                        if geometry not in verified_layouts:
                            bounds = tuple(data["warehouse_mm"][a] for a in "xyz")
                            extents = independent_geometry(self, layout, dimensions, bounds,
                                                           data["min_support_ratio"], 0.500001e-6)
                            verified_layouts.add(geometry)
                        else:
                            extents = tuple(max(getattr(p,a)+getattr(p,"d"+a) for p in layout) for a in "xyz")
                        envelope = math.prod(extents) / 1e9
                        self.assertEqual(tuple(data["used_dimensions_mm"][a] for a in "xyz"), extents)
                        self.assertEqual(envelope, data["occupied_envelope_volume_m3"])
                        self.assertEqual(total_m3, data["parcel_volume_m3"])
                        self.assertAlmostEqual(total_m3/envelope, data["occupied_envelope_utilization"])
                        self.assertLessEqual(envelope, previous["occupied_envelope_volume_m3"])

    def test_csv_round_trip_with_weight_and_fractional_support(self):
        parcels = [packing.Parcel("base", 50, 48, 10, 2, 8), packing.Parcel("top", 57, 48, 10, 3)]
        boxes = [packing.Placement("base", 0, 0, 0, 50, 48, 10, 1.),
                 packing.Placement("top", 0, 0, 10, 57, 48, 10, 50/57)]
        result = packing.PackingResult(boxes, 57, 48, 20)
        bounds = (80, 75, 30)
        fresh = ROOT / "qa" / ("csv-roundtrip-" + uuid4().hex)
        fresh.mkdir(parents=True, exist_ok=False)
        packing.write_outputs(fresh, result, parcels, bounds, 0, 1, .8, 50, 0., verbose=False)
        inputs, restored = load_rows(fresh)
        self.assertEqual(inputs, parcels)
        self.assertEqual(restored, boxes)
        packing.validate_result(packing.PackingResult(restored, 57, 48, 20), inputs, bounds, .8)
        with self.assertRaises(AssertionError):
            packing.validate_result(replace(result, used_x=58), inputs, bounds, .8)
        self.assertEqual(json.loads((fresh / "summary.json").read_text(encoding="utf-8"))["parcel_count"], 2)

    def test_candidate_at_corner_of_centre_support(self):
        # Each of the 4 adjacent cells may alone meet the geometric centre.
        parcel = packing.Parcel("upper", 4, 4, 1)
        for x in (0, 2):
            for y in (0, 2):
                surface = Surface((8, 8, 9), [parcel], packing.SpatialIndex())
                surface.add(packing.Placement("lower", x, y, 0, 2, 2, 1, 1.))
                args = (parcel, {(0, 0)}, (x+2, y+2, 1), .25)
                observed = list(surface.grid_options(*args, packing.Placement))
                expected = surface.exact_options(*args, True, packing.Placement, packing.support_details)
                self.assertEqual(observed, expected)
                self.assertTrue(any(b.dx == b.dy == 4 and b.z == 1 and b.support_ratio == .25
                                    for _, b, _ in observed))

    def test_exact_fallback_and_small_non_50_mm_dimensions(self):
        for warehouse in ((43, 31, 25), (1201, 1001, 250)):
            for seed in range(6):
                rng = random.Random(seed)
                parcels = [packing.Parcel(str(i), *(rng.randint(3,12) for _ in range(3))) for i in range(8)]
                legacy = packing.ExtremePointPacker(warehouse, mode="parity").pack(parcels)
                fast = packing.ExtremePointPacker(warehouse, mode="fast-only").pack(parcels)
                self.assertEqual(legacy, fast)
                self.assertIsNotNone(fast)
                if warehouse[0] == 1201:
                    self.assertIsNone(Surface(warehouse, parcels, packing.SpatialIndex()).grid)
                packing.validate_result(fast, parcels, warehouse, .8)

    def test_saturated_frontier_returns_no_solution(self):
        parcels = [packing.Parcel("floor", 10, 10, 10), packing.Parcel("extra", 1, 1, 1)]
        self.assertIsNone(packing.ExtremePointPacker((10, 10, 10), mode="complete").pack(parcels))


if __name__ == "__main__":
    unittest.main(verbosity=2)
