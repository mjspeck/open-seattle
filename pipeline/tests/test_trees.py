import unittest

from shapely.geometry import box

from pipeline.city import CITY
from pipeline.trees import clear, standing


def tree(status: str, east: float, genus: str) -> dict:
    return {
        "properties": {"CURRENT_STATUS": status, "GENUS": genus, "DIAM": 8},
        "geometry": {"coordinates": [east, CITY["origin"]["north"] - 3]},
    }


class Standing(unittest.TestCase):
    def test_keeps_only_standing_trees_on_the_map(self):
        east = CITY["origin"]["east"]
        features = [
            tree("INSVC", east + 5, "Pinus"),
            tree("REMOVED", east + 5, "Acer"),
            tree("INSVC", east + 5000, "Acer"),
        ]
        self.assertEqual(standing(features), [[5, 3, 8, 1]])

    def test_leaves_out_trees_in_the_way(self):
        kept, blocked = [1.0, 1.0, 8, 0], [5.0, 5.0, 8, 0]
        self.assertEqual(clear([kept, blocked], box(4, 4, 6, 6)), [kept])


if __name__ == "__main__":
    unittest.main()
