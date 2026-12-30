import unittest

from pipeline.city import CITY
from pipeline.projection import project, to_local, unproject


class ProjectionTest(unittest.TestCase):
    def test_the_origin_lands_on_its_recorded_metres(self):
        origin = CITY["origin"]
        east, north = project(origin["lat"], origin["lon"])
        self.assertAlmostEqual(east, origin["east"], delta=1)
        self.assertAlmostEqual(north, origin["north"], delta=1)
        x, z = to_local(east, north)
        self.assertLess(max(abs(x), abs(z)), 1)

    def test_north_is_negative_z(self):
        _, z = to_local(*project(47.60925, -122.3415))
        self.assertAlmostEqual(z, -111, delta=1)

    def test_there_and_back(self):
        lat, lon = unproject(*project(47.6097, -122.3425))
        self.assertAlmostEqual(lat, 47.6097, places=7)
        self.assertAlmostEqual(lon, -122.3425, places=7)


if __name__ == "__main__":
    unittest.main()
