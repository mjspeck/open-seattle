import unittest

import numpy as np

from pipeline.ground import OUTER, OUTER_STEP, SEA_LEVEL, shape, stitch


class GroundTest(unittest.TestCase):
    def test_sea_level_is_mean_sea_level_above_navd88(self):
        self.assertEqual(SEA_LEVEL, 1.309)

    def test_the_inner_edge_lies_on_the_outer_grid(self):
        limits = {"minX": -16, "maxX": 16, "minZ": -8, "maxZ": 8}
        rows, cols = shape(OUTER, OUTER_STEP)
        outer = np.tile(np.arange(cols, dtype="float32") * OUTER_STEP, (rows, 1))
        joined = stitch(np.zeros(shape(limits, 2)), outer, limits)
        east = OUTER["maxX"]
        np.testing.assert_allclose(joined[0, :3], [east - 16, east - 14, east - 12])
        self.assertEqual(joined[4, 8], 0)


if __name__ == "__main__":
    unittest.main()
