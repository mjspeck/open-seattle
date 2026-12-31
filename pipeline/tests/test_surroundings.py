import unittest

import numpy as np

from pipeline import surroundings


class SurroundingsTest(unittest.TestCase):
    def test_every_pixel_finds_the_ring_it_belongs_to(self):
        x, z, radius = surroundings.vertices()
        bearing, found = surroundings.reach(x, z)
        np.testing.assert_allclose(found, radius, rtol=1e-3)
        turns = bearing / (2 * np.pi) * surroundings.AZIMUTHS
        np.testing.assert_allclose(
            np.round(turns) % surroundings.AZIMUTHS,
            np.broadcast_to(np.arange(surroundings.AZIMUTHS), x.shape),
        )

    def test_flat_and_low_ground_is_water_and_slopes_are_land(self):
        slope = np.tile(np.arange(8.0) * 3 + 100, (8, 1))
        self.assertFalse(surroundings.water(slope).any())
        self.assertTrue(surroundings.water(np.full((8, 8), 5.0)).all())
        self.assertTrue(surroundings.water(slope - 130).any())

    def test_water_is_stored_below_zero_and_land_is_not(self):
        heights = np.array([4391.4, -0.2, 0.0, 5.0])
        is_water = np.array([False, False, True, True])
        stored = np.frombuffer(surroundings.encode(heights, is_water), "<i2")
        self.assertEqual(stored.tolist(), [4391, 0, -1, -6])


if __name__ == "__main__":
    unittest.main()
