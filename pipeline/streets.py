"""Bake streets, sidewalks, crosswalks and stairs from City of Seattle layers.

Writes flat plan shapes in the local frame to ``public/data/streets.json``; the browser
drapes them on the ground. Also writes the USGS 3DEP heights under each stair, for
the tests.

Run: ``uv run python -m pipeline.streets`` (downloads into ``raw/streets/`` once).
"""

from __future__ import annotations

import json
import math
import urllib.parse
import urllib.request
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import Any

from shapely.geometry import LineString, MultiLineString, Point, Polygon, box, shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import linemerge, unary_union

from pipeline.city import CITY, ROOT
from pipeline.projection import to_local

RAW = ROOT / "raw" / "streets"
EAST: float = CITY["origin"]["east"]
NORTH: float = CITY["origin"]["north"]
LIMITS: dict[str, float] = CITY["limits"]
CLIP = box(LIMITS["minX"], LIMITS["minZ"], LIMITS["maxX"], LIMITS["maxZ"])

SERVICES = "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services"
LAYERS = {
    "streets": "Seattle_Streets_1",
    "sidewalks": "Sidewalks_CDL",
    "crosswalks": "Marked_Crosswalks_CDL",
    "stairs": "Stairways_CDL",
}
DEM_URL = (
    "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/"
    "WA_KingCounty_2021_B21/TIFF/USGS_1M_10_x54y528_WA_KingCounty_2021_B21.tif"
)

FOOT = 0.3048
INCH = 0.0254
# Estimates, used only where the City records no width.
ARTERIAL_WIDTH = 14.0
STREET_WIDTH = 7.0
SIDEWALK_WIDTH = 2.4
STAIR_WIDTH = 2.4
HILLCLIMB_WIDTH = 4.0
CROSSWALK_DEPTH = 3.0
HILLCLIMB = {"STW-498", "STW-500"}
# A straight flight rises at most this much per metre of plan length, about 35 degrees.
STEEPEST_FLIGHT = 0.7
# Records that the survey cannot support.
LEFT_OUT = {
    # Addressed at 919 Pine St but drawn by the Market; the ground between its two
    # level ends stands 1.8 m high, so there is no flight to build.
    "STW-565",
}

# Lower Post Alley's open ramp, beside Pike Street from 1st Avenue down to the Market
# Theater. It is placed by two numbers: metres along the City's Pike Street centreline
# from 1st Avenue, and metres south of it. ALLEY_AXIS is that line's two ends.
ALLEY_AXIS = ((114.6, -60.2), (79.7, -39.5))
ALLEY_TOP = 13.0  # the lidar ground starts to fall here
ALLEY_END = 50.0  # well inside the building the alley runs under
# Estimates. The lidar shows the floor from about 0.5 m south of the centreline, but the
# 2 m ground grid slopes down as far as about 2.7 m, so the wall stands there instead.
ALLEY_WALL = 2.4
ALLEY_DECK = -0.9  # the upper pavement starts here and ends at the wall
ALLEY_FAR = 9.7  # under the buildings on the south side

Feature = tuple[BaseGeometry, dict[str, Any]]


def fetch(name: str) -> list[Feature]:
    """Features of one City layer around the map, moved into the local frame."""
    path = RAW / f"{name}.geojson"
    if not path.exists():
        RAW.mkdir(parents=True, exist_ok=True)
        pad = 50
        envelope = (
            EAST + LIMITS["minX"] - pad,
            NORTH - LIMITS["maxZ"] - pad,
            EAST + LIMITS["maxX"] + pad,
            NORTH - LIMITS["minZ"] + pad,
        )
        query = urllib.parse.urlencode(
            {
                "where": "1=1",
                "geometry": ",".join(str(round(v)) for v in envelope),
                "geometryType": "esriGeometryEnvelope",
                "inSR": 32148,
                "outSR": 32148,
                "outFields": "*",
                "f": "geojson",
            }
        )
        url = f"{SERVICES}/{LAYERS[name]}/FeatureServer/0/query"
        with urllib.request.urlopen(url, data=query.encode(), timeout=120) as response:
            body = response.read()
        answer = json.loads(body)
        if "features" not in answer or answer.get("properties", {}).get(
            "exceededTransferLimit"
        ):
            raise RuntimeError(f"bad or partial answer for {name}: {body[:200]!r}")
        path.write_bytes(body)

    features: list[Feature] = []
    for feature in json.loads(path.read_text())["features"]:
        geometry = shape(feature["geometry"])
        if isinstance(geometry, Point):
            moved: BaseGeometry = Point(to_local(geometry.x, geometry.y))
        else:
            parts = getattr(geometry, "geoms", [geometry])
            lines = [
                LineString([to_local(*c[:2]) for c in part.coords]) for part in parts
            ]
            moved = lines[0] if len(lines) == 1 else MultiLineString(lines)
        features.append((moved, feature["properties"]))
    return features


def street_width(props: dict[str, Any]) -> float:
    if props.get("SURFACEWIDTH"):
        return float(props["SURFACEWIDTH"]) * FOOT
    return ARTERIAL_WIDTH if props.get("ARTCLASS") else STREET_WIDTH


def is_brick(props: dict[str, Any]) -> bool:
    return props["ONSTREET"] == "PIKE PL" or props.get("SURFACETYPE_1") == "ST"


def pieces(geometry: BaseGeometry, kind: type) -> Iterator[Any]:
    if isinstance(geometry, kind):
        if not geometry.is_empty:
            yield geometry
        return
    for part in getattr(geometry, "geoms", []):
        yield from pieces(part, kind)


def points(coords: Iterable[tuple[float, ...]]) -> list[list[float]]:
    return [[round(c[0], 2), round(c[1], 2)] for c in coords]


def polygons(geometry: BaseGeometry) -> list[list[list[list[float]]]]:
    """Each polygon as rings, outer first, without the closing point."""
    out = []
    for polygon in pieces(geometry.intersection(CLIP).simplify(0.1), Polygon):
        if polygon.area < 1:
            continue
        rings = [polygon.exterior, *polygon.interiors]
        out.append([points(ring.coords[:-1]) for ring in rings])
    return out


def lines(geometry: BaseGeometry) -> list[list[list[float]]]:
    return [
        points(line.coords) for line in pieces(geometry.intersection(CLIP), LineString)
    ]


def direction(line: BaseGeometry, at: Point) -> tuple[float, float]:
    """Unit direction of the line next to a point."""
    part = min(pieces(line, LineString), key=lambda g: g.distance(at))
    s = part.project(at)
    a, b = part.interpolate(max(0.0, s - 1)), part.interpolate(min(part.length, s + 1))
    length = math.hypot(b.x - a.x, b.y - a.y) or 1.0
    return ((b.x - a.x) / length, (b.y - a.y) / length)


def crosswalk_bars(
    centre: Point, along: tuple[float, float], width: float, kind: str
) -> list[Any]:
    """Painted quads. ``along`` is the traffic direction; the crossing is across it."""
    ax, az = along
    cx, cz = -az, ax

    def quad(across: float, forward: float, w: float, d: float) -> list[list[float]]:
        corners = [(-w, -d), (w, -d), (w, d), (-w, d)]
        return points(
            (
                centre.x + cx * (across + u / 2) + ax * (forward + v / 2),
                centre.y + cz * (across + u / 2) + az * (forward + v / 2),
            )
            for u, v in corners
        )

    if kind == "PARSL":
        return [quad(0, side * CROSSWALK_DEPTH / 2, width, 0.3) for side in (-1, 1)]
    count = max(1, int((width - 0.6) // 1.2) + 1)
    start = -(count - 1) * 0.6
    return [quad(start + i * 1.2, 0, 0.6, CROSSWALK_DEPTH) for i in range(count)]


def alley_spot(along: float, south: float) -> tuple[float, float]:
    """A spot by the alley, from metres along its axis and metres south of it."""
    (ax, az), (bx, bz) = ALLEY_AXIS
    length = math.hypot(bx - ax, bz - az)
    ux, uz = (bx - ax) / length, (bz - az) / length
    return ax + ux * along + uz * south, az + uz * along - ux * south


def alley_opening() -> Polygon:
    """Where no street may be painted: the ramp and the pavement built over its edge."""
    return Polygon(
        [
            alley_spot(ALLEY_TOP, ALLEY_DECK),
            alley_spot(ALLEY_END, ALLEY_DECK),
            alley_spot(ALLEY_END, ALLEY_FAR),
            alley_spot(ALLEY_TOP, ALLEY_FAR),
        ]
    )


def bake_alley() -> dict[str, list[list[float]]]:
    """The ramp's floor, its retaining wall and the north edge of the pavement above."""
    ends = (ALLEY_TOP, ALLEY_END)
    return {
        "floor": points(
            [alley_spot(t, ALLEY_WALL) for t in ends]
            + [alley_spot(t, ALLEY_FAR) for t in reversed(ends)]
        ),
        "wall": points(alley_spot(t, ALLEY_WALL) for t in ends),
        "deck": points(alley_spot(t, ALLEY_DECK) for t in ends),
    }


def bake_surfaces() -> dict[str, Any]:
    streets = open_streets()
    road_parts: list[BaseGeometry] = []
    brick_parts: list[BaseGeometry] = []
    for line, props in streets:
        area = line.buffer(street_width(props) / 2, quad_segs=4)
        (brick_parts if is_brick(props) else road_parts).append(area)
    brick = unary_union(brick_parts)
    road = unary_union(road_parts).difference(brick)
    carriageway = unary_union([road, brick])

    by_name: dict[str, list[BaseGeometry]] = {}
    for line, props in streets:
        by_name.setdefault(props["ONSTREET"], []).append(line)
    merged = {
        name: linemerge(
            MultiLineString([p for g in group for p in pieces(g, LineString)])
        )
        for name, group in by_name.items()
    }

    walk_parts: list[BaseGeometry] = []
    for line, props in fetch("sidewalks"):
        if props["CURRENT_STATUS"] != "INSVC" or props["SURFTYPE"] == "UIMPRV":
            continue
        width = props["SW_WIDTH"] * INCH if props["SW_WIDTH"] else SIDEWALK_WIDTH
        middle = line.interpolate(0.5, normalized=True)
        street, street_props = min(streets, key=lambda s: s[0].distance(middle))
        half = street_width(street_props) / 2
        gap = street.distance(middle) - half
        if -1 <= gap <= 8:
            # The City line runs a few metres off the curb: keep its extent,
            # but start the sidewalk at the curb.
            whole = merged[street_props["ONSTREET"]]
            strip = whole.buffer(half + width, quad_segs=4)
            near = line.buffer(max(gap, width - gap, 0) + 0.3, cap_style="flat")
            walk_parts.append(strip.intersection(near))
        else:
            walk_parts.append(line.buffer(width / 2, cap_style="flat"))
    # An estimate: the City draws no walk between the Hillclimb's two flights.
    flights = {p["UNITID"]: g for g, p in fetch("stairs") if p["UNITID"] in HILLCLIMB}
    walk_parts.append(
        LineString(
            [flights["STW-498"].coords[-1], flights["STW-500"].coords[0]]
        ).buffer(HILLCLIMB_WIDTH / 2, cap_style="flat")
    )
    walk = unary_union(walk_parts).difference(carriageway)
    curbs = carriageway.boundary.intersection(walk.buffer(0.15)).simplify(0.1)

    crosswalks: list[Any] = []
    crossed: list[BaseGeometry] = []
    for point, props in fetch("crosswalks"):
        if props["CURRENT_STATUS"] != "INSVC" or not point.within(CLIP):
            continue
        street, street_props = min(streets, key=lambda s: s[0].distance(point))
        if street.distance(point) > 10 or is_brick(street_props):
            continue
        centre = street.interpolate(street.project(point))
        width = street_width(street_props)
        crosswalks += crosswalk_bars(
            centre, direction(street, centre), width, props["MARKING_TYPE"]
        )
        crossed.append(centre.buffer(width / 2 + 1))

    yellow: list[BaseGeometry] = []
    white: list[BaseGeometry] = []
    for name, whole in merged.items():
        group = [p for _, p in streets if p["ONSTREET"] == name]
        if not any(p.get("ARTCLASS") for p in group) or any(is_brick(p) for p in group):
            continue
        junctions = unary_union(
            [
                g.buffer(street_width(p) / 2 + 2)
                for g, p in streets
                if p["ONSTREET"] != name
            ]
            + crossed
        )
        clear = whole.difference(junctions)
        width = max(street_width(p) for p in group)
        if all(p["ONEWAY"] != "Y" for p in group):
            yellow.append(clear)
        elif width >= 9:
            for part in pieces(clear, LineString):
                s = 0.0
                while s + 3 <= part.length:
                    white.append(
                        LineString([part.interpolate(s), part.interpolate(s + 3)])
                    )
                    s += 9

    opening = alley_opening()
    return {
        "areas": {
            "road": polygons(road.difference(opening)),
            "brick": polygons(brick.difference(opening)),
            "sidewalk": polygons(walk.difference(opening)),
        },
        # Cut one at a time: cutting them all at once would also break every other curb.
        "curbs": [
            cut
            for curb in map(LineString, lines(curbs))
            for cut in (
                lines(curb.difference(opening))
                if curb.intersects(opening)
                else [points(curb.coords)]
            )
        ],
        "yellow": [c for g in yellow for c in lines(g)],
        "white": [c for g in white for c in lines(g)],
        "crosswalks": [q for q in crosswalks if Polygon(q).within(CLIP)],
        "names": bake_names(streets),
        "alley": bake_alley(),
    }


def bake_names(streets: list[Feature]) -> list[dict[str, Any]]:
    """The centre lines of each named street, for the map. Tunnels are left out."""
    by_name: dict[str, list[BaseGeometry]] = {}
    for line, props in streets:
        name = " ".join(props["ONSTREET"].split())
        if "TUNNEL" not in name:
            by_name.setdefault(name, []).extend(pieces(line, LineString))
    out = []
    for name, parts in sorted(by_name.items()):
        joined = linemerge(MultiLineString(parts)).intersection(CLIP).simplify(0.1)
        paths = [points(line.coords) for line in pieces(joined, LineString)]
        if paths:
            out.append({"name": name, "paths": sorted(paths)})
    return out


def open_streets() -> list[Feature]:
    return [
        (g, p)
        for g, p in fetch("streets")
        if p["STATUS"] != "OUTSVC" and g.distance(CLIP) < 20
    ]


def bake_stairs() -> list[dict[str, Any]]:
    stairs = []
    for line, props in fetch("stairs"):
        # No step count means there is nothing to build steps from.
        if props["CURRENT_STATUS"] != "INSVC" or not props["NBR_STAIRRISER"]:
            continue
        unit = props["UNITID"]
        if unit in LEFT_OUT or not line.within(CLIP):
            continue
        recorded = props["STAIRWAYWIDTH"]
        stairs.append(
            {
                "id": unit,
                "name": " ".join(props["UNITDESC_ASSET"].split()),
                "path": points(line.coords),
                "width": round(recorded * FOOT, 2)
                if recorded
                else (HILLCLIMB_WIDTH if unit in HILLCLIMB else STAIR_WIDTH),
                "widthEstimated": not recorded,
                "steps": int(props["NBR_STAIRRISER"]),
                "rails": bool(props["RAILTYPE"]) and props["RAILTYPE"] != "None",
            }
        )
    return sorted(stairs, key=lambda s: s["id"])


def survey(dem: Any, path: list[list[float]]) -> list[list[float]]:
    """USGS 3DEP heights (NAVD88, m) about every metre along a path: [x, z, y]."""
    from rasterio.warp import transform

    line = LineString(path)
    count = max(1, math.ceil(line.length))
    local = [line.interpolate(i / count, normalized=True) for i in range(count + 1)]
    xs, ys = transform(
        "EPSG:32148",
        dem.crs,
        [EAST + p.x for p in local],
        [NORTH - p.y for p in local],
    )
    return [
        [round(p.x, 2), round(p.y, 2), round(float(h[0]), 2)]
        for p, h in zip(local, dem.sample(zip(xs, ys, strict=True)), strict=True)
    ]


def lengthen(path: list[list[float]], heights: list[list[float]]) -> float:
    """Metres to add at the bottom of a flight drawn too short for its climb.

    The City draws a folded stair as its footprint, not as the walk up it. The simple
    answer here is one straight flight that starts further out.
    """
    rise = abs(heights[-1][2] - heights[0][2])
    extra = rise / STEEPEST_FLIGHT - LineString(path).length
    if extra <= 0:
        return 0.0
    if heights[0][2] > heights[-1][2]:
        path.reverse()
    (ax, az), (bx, bz) = path[0], path[1]
    size = math.hypot(bx - ax, bz - az)
    path.insert(
        0,
        [
            round(ax - (bx - ax) / size * extra, 2),
            round(az - (bz - az) / size * extra, 2),
        ],
    )
    del path[1]
    return round(extra, 2)


def fit_stairs(stairs: list[dict[str, Any]]) -> dict[str, list[list[float]]]:
    """Lengthen stairs that need it, and return the ground under each one."""
    import rasterio

    out: dict[str, list[list[float]]] = {}
    with rasterio.open(DEM_URL) as dem:
        for stair in stairs:
            path = stair["path"]
            stair["addedM"] = lengthen(path, survey(dem, path))
            out[stair["id"]] = survey(dem, path)
    return out


def write(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(f"{path.relative_to(ROOT)}: {path.stat().st_size / 1024:.0f} KB")


def main() -> None:
    stairs = bake_stairs()
    ground = fit_stairs(stairs)
    write(
        ROOT / "public" / "data" / "streets.json", {**bake_surfaces(), "stairs": stairs}
    )
    write(ROOT / "test" / "fixtures" / "stair-ground.json", ground)


if __name__ == "__main__":
    main()
