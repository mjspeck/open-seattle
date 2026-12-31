"""The street-deck lift: a hole under paving is filled, an open drop is not."""

import unittest

import numpy as np

from pipeline.street_deck import Returns, carries, street_height, surface


class StreetDeckTest(unittest.TestCase):
    def test_returns_report_the_low_and_the_neighbours(self):
        cloud = Returns(
            np.array([0.0, 0.2, 0.1, 10.0]),
            np.array([0.0, 0.1, -0.2, 10.0]),
            np.array([10.0, 10.1, 10.2, 40.0]),
        )
        self.assertAlmostEqual(cloud.lowest(0, 0), 10.0, places=1)
        self.assertEqual(len(cloud.around(0, 0)), 3)

    def test_the_street_height_follows_the_upper_level(self):
        # A 2 m drop 8 m away does not pull the street down.
        known = np.array([[i, 0.0, 36.0] for i in range(-6, 7)] + [[0.0, 8.0, 34.0]])
        height = street_height(0, 0, known)
        self.assertIsNotNone(height)
        self.assertGreater(height, 35.5)

    def test_a_deck_is_kept_when_the_lidar_also_sees_the_floor_below(self):
        self.assertTrue(
            carries(np.array([28.0, 28.1, 28.2, 35.6, 35.7, 35.8, 40.0]), 35.7)
        )

    def test_under_a_roof_the_street_wins(self):
        self.assertTrue(
            carries(
                np.array([28.0, 28.1, 28.2, 40.0, 40.1, 40.2, 40.3, 40.4, 40.5, 40.6]),
                35.7,
            )
        )

    def test_the_lift_takes_the_lidar_street_where_it_shows_one(self):
        self.assertAlmostEqual(surface(np.array([35.6, 35.6, 35.6, 40.0]), 35.7), 35.6)
        self.assertEqual(surface(np.array([28.0, 28.1]), 35.7), 35.7)

    def test_an_open_drop_is_not_filled(self):
        self.assertFalse(carries(np.array([28.0, 28.1, 28.2, 28.3]), 35.7))


if __name__ == "__main__":
    unittest.main()
