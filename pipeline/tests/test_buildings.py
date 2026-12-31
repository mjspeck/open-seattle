import json
import unittest

import numpy as np
from shapely.geometry import Polygon, box

from pipeline.buildings import ADDED, fill_holes, rings, roof_height, wall_base
from pipeline.city import CITY, ROOT
from pipeline.roof_levels import split


class RoofHeightTest(unittest.TestCase):
    def test_an_upper_percentile_ignores_a_stray_point(self):
        z = np.array([20.0] * 99 + [60.0])
        top, why = roof_height(z, np.full(100, 5.0))
        self.assertEqual((top, why), (20.0, None))

    def test_bare_ground_gives_a_reason_and_no_height(self):
        top, why = roof_height(np.full(100, 5.2), np.full(100, 5.0))
        self.assertIsNone(top)
        self.assertIn("no roof", why)


class GroundTest(unittest.TestCase):
    def test_the_base_is_the_lowest_ground_along_the_wall(self):
        slope = lambda e, n: e * 0.5  # noqa: E731
        self.assertEqual(wall_base(box(10, 0, 30, 5), slope), 5.0)

    def test_holes_fill_from_their_neighbours(self):
        grid = np.array([[1.0, np.nan, np.nan, 4.0]])
        np.testing.assert_allclose(fill_holes(grid), [[1.0, 1.0, 4.0, 4.0]])


class AddedTest(unittest.TestCase):
    def test_added_buildings_stay_off_pike_place_and_post_alley(self):
        streets = json.loads((ROOT / "public" / "data" / "streets.json").read_text())
        paved = [
            Polygon(rings[0], rings[1:])
            for name in ("road", "brick")
            for rings in streets["areas"][name]
        ]
        for name, points in ADDED:
            footprint = Polygon(points)
            over = sum(footprint.intersection(area).area for area in paved)
            self.assertLess(over, 0.1, name)

    def test_the_triangle_building_is_baked_at_its_two_roof_levels(self):
        baked = json.loads((ROOT / "public" / "data" / "buildings.json").read_text())
        tops = {b["id"]: b["top"] for b in baked["buildings"]}
        for (name, _), roof in zip(ADDED, (44.8, 41.8), strict=True):
            self.assertAlmostEqual(tops[name], roof, delta=0.4)


class RingTest(unittest.TestCase):
    def test_outer_and_courtyard_wind_opposite_ways_in_the_local_frame(self):
        e, n = CITY["origin"]["east"], CITY["origin"]["north"]
        square = box(e, n, e + 20, n + 20)
        court = box(e + 8, n + 8, e + 12, n + 12)
        outer, hole = rings(square.difference(court))

        def area(flat):
            x, z = np.array(flat[0::2]), np.array(flat[1::2])
            return float(np.sum(x * np.roll(z, -1) - np.roll(x, -1) * z))

        self.assertGreater(area(outer), 0)
        self.assertLess(area(hole), 0)
        self.assertEqual(min(outer[1::2]), -200)  # north is -z


class SplitTest(unittest.TestCase):
    def test_a_podium_and_a_tower_become_two_parts(self):
        outline = box(0, 0, 40, 20)
        e, n = (a.ravel() for a in np.meshgrid(np.arange(0.5, 40), np.arange(0.5, 20)))
        parts = split(outline, e, n, np.where(e < 20, 10.0, 50.0))
        self.assertEqual(len(parts), 2)
        self.assertAlmostEqual(sum(p.area for p in parts), 800, delta=1)

    def test_one_level_stays_whole(self):
        outline = Polygon([(0, 0), (40, 0), (40, 20), (0, 20)])
        e, n = (a.ravel() for a in np.meshgrid(np.arange(0.5, 40), np.arange(0.5, 20)))
        self.assertEqual(split(outline, e, n, np.full(len(e), 10.0)), [outline])


if __name__ == "__main__":
    unittest.main()
