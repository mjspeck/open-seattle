"""Bake public/data/buildings.json from the raw files of buildings_fetch.py.

Each outline gets a base (the lowest ground along its outer wall) and a top (an upper
percentile of the lidar roof points inside it). Where the lidar shows no roof, the
height is an estimate, and the record says why.

    uv run python -m pipeline.buildings_fetch && uv run python -m pipeline.buildings
"""

from __future__ import annotations

import json
from collections.abc import Callable

import numpy as np
from numpy.typing import NDArray
from shapely import contains_xy
from shapely.geometry import LineString, Polygon, shape
from shapely.geometry.base import BaseGeometry
from shapely.geometry.polygon import orient

from pipeline.buildings_fetch import MARGIN, POINT_MARGIN, RAW, box
from pipeline.city import CITY, ROOT
from pipeline.roof_levels import split

Floats = NDArray[np.float64]
Ground = Callable[[Floats, Floats], Floats]

OUT = ROOT / "public" / "data" / "buildings.json"
ROOF_PERCENTILE = 85
CLEARANCE = 2.0  # metres above ground before a lidar point can be part of a roof
EDGE_INSET = 1.0  # leaves out points that hit a wall or a neighbour
MIN_ROOF_POINTS = 8
MIN_ROOF_SHARE = 0.2
ESTIMATED_HEIGHT = 4.0  # metres, a guess for one low storey
SINK = 0.5  # metres the walls reach below the lowest ground
SLICE = 8.0  # metres of arcade under one floor height
SLIVER = 1.0  # square metres; smaller scraps of a cut are dropped
# Buildings the City's outlines lack, as (id, local (x, z) metres), traced by hand
# from the 2021 lidar. The ids are ours, far below the City's OUTLINE_IDs, and picked
# so that src/world/buildings.ts paints both roof levels brick, as photos show it.
# This is the Triangle Building between Pike Place and Post Alley, in two roof levels;
# its alley wall stops at the City's edge of the alley.
ADDED = [
    (9000002, [(-5.1, -129.8), (8.2, -137.3), (17.3, -121.9), (8.6, -116.9)]),
    (9000014, [(8.6, -116.9), (17.3, -121.9), (30.9, -98.8), (28.8, -97.8)]),
]
# City outlines that are not buildings: another part of the world draws them.
REPLACED = {
    # The boarding canopy of the Great Wheel on Pier 57. The lidar's points on the wheel
    # above it baked as a 35 m block; src/world/great-wheel.ts draws both.
    1270159237,
}
# A narrow canopy at the foot of Pike Street, as local (x, z) metres. Its roof is open
# underneath, and walls to the ground would hide the market sign, so it is left out.
CANOPY = [(70.0, -36.2), (103.0, -57.0), (108.0, -53.0), (77.5, -33.9), (74.0, -35.0)]
# The Market's open halls along Pike Place, as local (x, z) metres: the Main Arcade and
# the corner under the sign. Above the street src/world/market-arcade.ts draws them, so
# the blocks here are cut down to the street floor, keeping the levels below. The
# outline is drawn by hand along the City's; the depth of 7 m is an estimate.
ARCADE = [
    (73.7, -36.3),
    (-18.4, -122.3),
    (-23.2, -117.2),
    (59.1, -40.4),
    (54.3, -35.3),
    (62.0, -20.0),
    (70.5, -24.5),
    (76.0, -30.0),
    (79.0, -34.0),
]
STREET_OUT = 4.0  # metres from the arcade's edge to where its street floor is read


def roof_height(z: Floats, ground: Floats) -> tuple[float | None, str | None]:
    """Roof level from the last returns inside one outline, or None and the reason."""
    if len(z) < MIN_ROOF_POINTS:
        return None, "too few lidar points inside the outline"
    raised = z[z > ground + CLEARANCE]
    if len(raised) < MIN_ROOF_POINTS or len(raised) < MIN_ROOF_SHARE * len(z):
        return (
            None,
            "no roof in the 2021 lidar: newer, removed, or open to the ground",
        )
    return float(np.percentile(raised, ROOF_PERCENTILE)), None


def wall_base(polygon: Polygon, ground: Ground) -> float:
    """Lowest ground along the outer wall, sampled every metre."""
    ring = LineString(polygon.exterior.coords)
    at = [ring.interpolate(d) for d in np.arange(0, ring.length, 1.0)]
    xy = np.array([(p.x, p.y) for p in at] + list(polygon.exterior.coords))
    return float(ground(xy[:, 0], xy[:, 1]).min())


def fill_holes(grid: Floats) -> Floats:
    """Fill NaN cells inward from their neighbours."""
    grid = grid.copy()
    while np.isnan(grid).any():
        padded = np.pad(grid, 1, constant_values=np.nan)
        around = np.stack(
            [padded[:-2, 1:-1], padded[2:, 1:-1], padded[1:-1, :-2], padded[1:-1, 2:]]
        )
        count = (~np.isnan(around)).sum(axis=0)
        fill = np.isnan(grid) & (count > 0)
        if not fill.any():
            raise ValueError("no ground anywhere")
        grid[fill] = np.nansum(around, axis=0)[fill] / count[fill]
    return grid


def load_points() -> tuple[
    Floats, Floats, Floats, NDArray[np.uint8], NDArray[np.bool_]
]:
    """East, north, height, class and last-return flag of every point near the box."""
    import laspy
    from pyproj import Transformer

    to_state_plane = Transformer.from_crs(3857, 32148, always_xy=True)
    bounds = box(MARGIN + POINT_MARGIN, 3857)
    parts = []
    for path in sorted((RAW / "ept").glob("*.laz")):
        las = laspy.read(path)
        x, y = np.asarray(las.x), np.asarray(las.y)
        keep = (x >= bounds[0]) & (x <= bounds[2]) & (y >= bounds[1]) & (y <= bounds[3])
        last = np.asarray(las.return_number) == np.asarray(las.number_of_returns)
        parts.append(
            (
                x[keep],
                y[keep],
                np.asarray(las.z)[keep],
                np.asarray(las.classification, dtype=np.uint8)[keep],
                last[keep],
            )
        )
    x, y, z, kind, last = (
        np.concatenate(column) for column in zip(*parts, strict=True)
    )
    east, north = to_state_plane.transform(x, y)
    return east, north, z, kind, last


def ground_model(east: Floats, north: Floats, z: Floats) -> Ground:
    """A 1 m grid of the lowest ground return in each cell, holes filled from around."""
    west, south = np.floor(east.min()), np.floor(north.min())
    cols = int(east.max() - west) + 1
    rows = int(north.max() - south) + 1
    grid = np.full((rows, cols), np.inf)
    np.minimum.at(grid, ((north - south).astype(int), (east - west).astype(int)), z)
    grid[np.isinf(grid)] = np.nan
    filled = fill_holes(grid)

    def at(e: Floats, n: Floats) -> Floats:
        row = np.clip((n - south).astype(int), 0, rows - 1)
        col = np.clip((e - west).astype(int), 0, cols - 1)
        return filled[row, col]

    return at


def rings(polygon: Polygon) -> list[list[int]]:
    """Outer ring then courtyards as [x, z, ...] in local decimetres.

    Seen with x across and z down, the outer ring runs one way, holes the other.
    """
    origin = CITY["origin"]
    # x = east, z = -north, so clockwise on the map is positive area in (x, z).
    polygon = orient(polygon, sign=-1.0)
    out = []
    for ring in [polygon.exterior, *polygon.interiors]:
        flat: list[int] = []
        for e, n in list(ring.coords)[:-1]:
            point = [
                round((e - origin["east"]) * 10),
                round((origin["north"] - n) * 10),
            ]
            if point != flat[-2:]:
                flat += point
        out.append(flat)
    return out


def bake() -> list[dict]:
    east, north, z, kind, last = load_points()
    is_ground = kind == 2
    ground = ground_model(east[is_ground], north[is_ground], z[is_ground])

    # Class 1 is everything the survey did not call ground, water, noise or bridge.
    roof = (kind == 1) & last
    east, north, z = east[roof], north[roof], z[roof]
    order = np.argsort(east)
    east, north, z = east[order], north[order], z[order]
    low = z - ground(east, north)

    features = json.loads((RAW / "outlines.geojson").read_text())["features"]

    def roof_points(polygon: Polygon) -> tuple[Floats, Floats, Floats, Floats]:
        """East, north, height and ground of the roof candidates inside a polygon."""
        inner = polygon.buffer(-EDGE_INSET)
        if inner.is_empty:
            inner = polygon
        minx, miny, maxx, maxy = inner.bounds
        span = slice(
            np.searchsorted(east, minx), np.searchsorted(east, maxx, side="right")
        )
        near = (north[span] >= miny) & (north[span] <= maxy)
        e, n = east[span][near], north[span][near]
        inside = contains_xy(inner, e, n)
        heights = z[span][near][inside]
        return e[inside], n[inside], heights, heights - low[span][near][inside]

    origin = CITY["origin"]

    def on_map(points: list[tuple[float, float]]) -> Polygon:
        return Polygon([(origin["east"] + x, origin["north"] - z) for x, z in points])

    canopy = on_map(CANOPY)
    arcade = on_map(ARCADE)
    # The first edge of ARCADE is the street's.
    edge = LineString(arcade.exterior.coords[:2])
    street = edge.parallel_offset(STREET_OUT, "right")
    if street.distance(arcade.centroid) < edge.distance(arcade.centroid):
        street = edge.parallel_offset(STREET_OUT, "left")

    features = [f for f in features if f["properties"]["OUTLINE_ID"] not in REPLACED]
    buildings = [
        record(name, on_map(points), roof_points, ground) for name, points in ADDED
    ]
    for feature in sorted(features, key=lambda f: f["properties"]["OUTLINE_ID"]):
        geometry = shape(feature["geometry"]).difference(canopy)
        for outline in getattr(geometry, "geoms", [geometry]):
            outline = outline.simplify(0.2)
            e, n, heights, floor = roof_points(outline)
            raised = heights > floor + CLEARANCE
            for polygon in split(outline, e[raised], n[raised], heights[raised]):
                name = feature["properties"]["OUTLINE_ID"]
                if not polygon.intersects(arcade):
                    buildings.append(record(name, polygon, roof_points, ground))
                    continue
                for part in parts_of(polygon.difference(arcade)):
                    buildings.append(record(name, part, roof_points, ground))
                for part in parts_of(polygon.intersection(arcade)):
                    buildings += below_street(name, part, street, ground)
    missed = {f["properties"]["OUTLINE_ID"] for f in features} - {
        b["id"] for b in buildings
    }
    if missed:
        raise ValueError(f"outlines without a building: {sorted(missed)}")
    return buildings


def parts_of(geometry: BaseGeometry) -> list[Polygon]:
    """The polygons of a cut shape, without the slivers a cut leaves."""
    return [
        part
        for part in getattr(geometry, "geoms", [geometry])
        if isinstance(part, Polygon) and part.area > SLIVER
    ]


def below_street(
    outline_id: int, polygon: Polygon, street: LineString, ground: Ground
) -> list[dict]:
    """The levels under one arcade floor, in lengths that follow the street down."""
    out = []
    length = street.length
    start = np.array(street.coords[0])
    along = (np.array(street.coords[-1]) - start) / length
    across = np.array([-along[1], along[0]])
    for at in np.arange(-SLICE * 3, length + SLICE * 3, SLICE):
        corners = [
            start + along * s + across * d
            for s, d in [(at, -40), (at + SLICE, -40), (at + SLICE, 40), (at, 40)]
        ]
        for part in parts_of(polygon.intersection(Polygon(corners))):
            # The lower end of this length, so that no block stands proud of the floor.
            beside = np.array(
                [
                    street.interpolate(float(np.clip(s, SLICE, length))).coords[0]
                    for s in (at, at + SLICE)
                ]
            )
            top = float(ground(beside[:, 0], beside[:, 1]).min()) - 0.1
            lowest = wall_base(part, ground)
            # Thinner levels are left to the ground and the arcade's skirt.
            if top - lowest >= CLEARANCE:
                out.append(
                    {
                        "id": outline_id,
                        "base": round(lowest - SINK, 1),
                        "ground": round(lowest, 1),
                        "top": round(top, 1),
                        "rings": rings(part),
                    }
                )
    return out


def record(
    outline_id: int, polygon: Polygon, roof_points: Callable, ground: Ground
) -> dict:
    _, _, heights, floor = roof_points(polygon)
    top, why = roof_height(heights, floor)
    lowest = wall_base(polygon, ground)
    if top is None:
        # Stand the guess on the middle ground, so it shows on the uphill side too.
        edge = np.array(polygon.exterior.coords)
        top = float(np.median(ground(edge[:, 0], edge[:, 1]))) + ESTIMATED_HEIGHT
    out = {
        "id": outline_id,
        "base": round(lowest - SINK, 1),
        "ground": round(lowest, 1),
        "top": round(max(top, lowest + CLEARANCE), 1),
        "rings": rings(polygon),
    }
    if why:
        out["estimated"] = why
    return out


if __name__ == "__main__":
    buildings = bake()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"buildings": buildings}, separators=(",", ":")) + "\n")
    guessed = [b for b in buildings if "estimated" in b]
    print(
        f"{len(buildings)} buildings, {len(guessed)} estimated, "
        f"{OUT.stat().st_size} bytes"
    )
