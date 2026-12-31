"""Holds up the streets that stand on structures.

The USGS ground model removes structures. Where a street is carried by one, as beside
the Pike Place Market, it shows the level underneath, filled in from around. The lidar
point cloud still sees the deck. So a grid point under a street or sidewalk is lifted to
the street when no lidar return reaches below the street there. Real drops stay: the
lidar sees down into an open ramp or stairwell.

The game has one height per spot, so where a street is above a lower floor, it wins.
"""

from __future__ import annotations

import json

import numpy as np
from numpy.typing import NDArray
from shapely import contains_xy, distance, points
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union

from pipeline.city import CITY, ROOT

Floats = NDArray[np.float64]

# All in metres. The tolerances are choices, set well above the lidar's own noise.
MARGIN = 2.9  # an inner-grid cell's diagonal: a cell touching paving has level corners
UNDER = 1.0  # radius of the lidar returns that speak for one grid point
BELOW = 0.5  # a return this far under the street shows an open drop
MATCH = 1.0  # a return this close to the street is the street, not a roof
SAG = 0.2  # the ground model is left alone when it is this close to the street
LEVEL = 0.6  # the first guess at the street level takes places this far under the top
ROOF = 2.0  # a return this far over the street is something overhead
COVERED = 0.6  # the share of returns overhead that marks a roofed spot
OWN = 6.0  # half a carried carriageway, a little inside Pike Place's 13.7 m
NEAR = 14.0  # how far the street's height is read from
AGREE = 0.15  # lidar and ground model agree: a place to read the street's height
STAIR_CLEAR = 2.0  # stairs keep the ground they were fitted to
NOISE = (7, 18)


def paving() -> tuple[object, object, object]:
    """The carried carriageways, their paving with a margin, and the stairs."""
    data = json.loads((ROOT / "public" / "data" / "streets.json").read_text())

    def union(*names: str):
        return unary_union(
            [
                Polygon(rings[0], rings[1:]).buffer(0)
                for name in names
                for rings in data["areas"][name]
            ]
        )

    # Only these streets have been checked against the lidar. Elsewhere a road may
    # pass under another, which this method would mistake for a deck.
    reach = Polygon(CITY["carriedStreets"]["area"])
    stairs = unary_union(
        [LineString(s["path"]).buffer(STAIR_CLEAR) for s in data["stairs"]]
    )
    # The margin runs on under the buildings beside the street, so that the ground
    # drops behind their walls and not across the pavement.
    paved = union("road", "brick", "sidewalk").buffer(MARGIN).intersection(reach)
    # The street's height is read from its own carriageway only: a higher street
    # beside it would pull the estimate up.
    own = union("road", "brick").intersection(
        LineString(CITY["carriedStreets"]["centreline"]).buffer(OWN)
    )
    return own, paved, stairs


class Returns:
    """Lidar returns, looked up by metre square. x east and z south, local."""

    def __init__(self, x: Floats, z: Floats, height: Floats) -> None:
        key = self._key(np.floor(x), np.floor(z))
        order = np.argsort(key)
        self.key, self.x, self.z = key[order], x[order], z[order]
        self.height = height[order]

    @staticmethod
    def _key(col, row):
        return col.astype(np.int64) * 100_000 + row.astype(np.int64)

    def around(self, x: float, z: float) -> Floats:
        """Heights of the returns within UNDER of a spot."""
        found = []
        first, last = np.floor(z - UNDER), np.floor(z + UNDER)
        for col in np.arange(np.floor(x - UNDER), np.floor(x + UNDER) + 1):
            start = np.searchsorted(self.key, self._key(col, first))
            end = np.searchsorted(self.key, self._key(col, last), side="right")
            part = slice(start, end)
            near = (self.x[part] - x) ** 2 + (self.z[part] - z) ** 2 <= UNDER**2
            found.append(self.height[part][near])
        return np.concatenate(found)

    def lowest(self, x: float, z: float) -> float:
        """A low height (5th percentile) of the returns around a spot, or NaN."""
        heights = self.around(x, z)
        return float(np.percentile(heights, 5)) if len(heights) >= 3 else np.nan


def street_height(x: float, z: float, known: Floats) -> float | None:
    """The street's height at a spot, from the nearby places where it is known.

    `known` holds [x, z, height] rows. A plane keeps the hill. Places well under the
    plane are a lower level, such as a ramp beside the street, and are dropped.
    """
    if known.size == 0:
        return None
    away = np.hypot(known[:, 0] - x, known[:, 1] - z)
    near = known[away <= NEAR]
    if len(near) < 6:
        return None
    columns = np.column_stack(
        [np.ones(len(near)), near[:, 0] - x, near[:, 1] - z],
    )
    used = near[:, 2] >= np.percentile(near[:, 2], 90) - LEVEL
    for _ in range(4):
        plane = np.linalg.lstsq(columns[used], near[used, 2], rcond=None)[0]
        used = near[:, 2] - columns @ plane >= -SAG
    return float(np.clip(plane[0], near[used, 2].min(), near[used, 2].max()))


def carries(around: Floats, street: float) -> bool:
    """Whether the lidar allows a street here, even if a lower floor is visible too.

    Only a drop open to the sky stays: the lidar sees down into it, sees nothing at
    the street, and mostly nothing overhead. Under a roof the street wins.
    """
    if len(around) == 0:
        return True
    at_street = int(np.sum(np.abs(around - street) <= MATCH))
    below = int(np.sum(around < street - BELOW))
    overhead = np.mean(around > street + ROOF)
    return bool(at_street >= 3 or below < 3 or overhead > COVERED)


def surface(around: Floats, street: float) -> float:
    """The height to lift a spot to: the lidar's own street there, if it shows one."""
    seen = around[np.abs(around - street) <= SAG]
    return float(np.median(seen)) if len(seen) >= 3 else street


def hold_up(heights: Floats, step: float, returns: Returns) -> Floats:
    """The inner grid with the points under carried streets lifted to the street."""
    limits = CITY["limits"]
    rows, cols = heights.shape
    x, z = np.meshgrid(
        limits["minX"] + np.arange(cols) * step,
        limits["minZ"] + np.arange(rows) * step,
    )
    own, paved, stairs = paving()
    open_road = []
    for row, col in zip(*np.nonzero(contains_xy(own, x, z)), strict=True):
        here = heights[row, col]
        if abs(returns.lowest(x[row, col], z[row, col]) - here) <= AGREE:
            open_road.append((x[row, col], z[row, col], here))
    known = np.array(open_road)

    out = heights.copy()
    spots = contains_xy(paved, x, z) & (distance(stairs, points(x, z)) > 0)
    for row, col in zip(*np.nonzero(spots), strict=True):
        street = street_height(x[row, col], z[row, col], known)
        if street is None or out[row, col] >= street - SAG:
            continue
        around = returns.around(x[row, col], z[row, col])
        if carries(around, street):
            out[row, col] = max(out[row, col], surface(around, street))
    return out


def lidar() -> Returns:
    """Every lidar return near the map but noise, ground or not."""
    from pipeline.buildings import load_points

    east, north, height, kind, _ = load_points()
    keep = ~np.isin(kind, NOISE)
    origin = CITY["origin"]
    return Returns(
        east[keep] - origin["east"], origin["north"] - north[keep], height[keep]
    )
