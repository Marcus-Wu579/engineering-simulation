import unittest

from placement_search import Surface, regional_candidates
from warehouse_packing import ExtremePointPacker, Parcel, SpatialIndex, optimize, validate_result


class RegionalRecoveryTests(unittest.TestCase):
    def test_fixed_budget_covers_occupied_regions_and_reallocates_quota(self):
        next_box = Parcel("next",20,20,10)
        surface = Surface((100,100,10),[next_box],SpatialIndex())
        points = {(0,0),(10,0),(20,0),(30,0),(60,0),(0,60),(60,60),(90,90)}
        kept = regional_candidates(points,4,surface,[next_box])
        near = sorted(points,key=lambda p:(sum(p),p[1],p[0]))[:4]
        occupied = lambda group: {(x//50,y//50) for x,y in group}
        self.assertEqual(len(kept),4)
        self.assertEqual(len(occupied(near)),1)
        self.assertEqual(len(occupied(kept)),4)
        self.assertIn((60,60),kept)  # the alternative in this region lacks clearance
        sparse = points-{(0,60),(60,60),(90,90)}
        self.assertEqual(len(regional_candidates(sparse,4,surface,[next_box])),4)

    def test_recovery_only_after_regular_search_fails(self):
        wh = (500,500,50)
        parcels = [Parcel(str(i),100,50,50) for i in range(30)]
        ordinary = ExtremePointPacker(wh,candidate_limit=2)
        self.assertIsNone(ordinary.pack(parcels))
        self.assertEqual(len(ordinary.last_partial.placements),29)
        result = optimize(parcels,wh,1,42,.8,2,verbose=False)
        self.assertTrue(result.regional_recovery_selected)
        self.assertEqual(len(result.placements),30)
        validate_result(result,parcels,wh,.8)
        easy = optimize(parcels[:2],wh,1,42,.8,2,verbose=False)
        self.assertIsNone(easy.regional_recovery_seconds)
        self.assertFalse(easy.regional_recovery_selected)


if __name__ == "__main__":
    unittest.main()
