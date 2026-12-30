"""Download the raw inputs of the buildings bake into raw/, which git ignores.

Outlines: City of Seattle, Building Outlines 2023.
Heights: USGS 3DEP lidar, project WA_KingCounty_2021_B21, work unit WA_KingCo_1_2021,
read from the public Entwine copy on AWS, so only the pieces over our box are fetched.
"""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from pyproj import Transformer

from pipeline.city import CITY, ROOT

RAW = ROOT / "raw" / "buildings"
MARGIN = 150.0
# Points are fetched a little past the outlines, so big ones on the edge are whole.
POINT_MARGIN = 100.0
EPT = "https://usgs-lidar-public.s3.amazonaws.com/WA_KingCo_1_2021"
OUTLINES = (
    "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/"
    "Building_Outlines_2023/FeatureServer/0/query"
)
STREETS = (
    "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/"
    "Seattle_Streets_1/FeatureServer/0/query"
)

Box = tuple[float, float, float, float]


def box(margin: float, epsg: int) -> Box:
    """The city limits plus a margin, as (west, south, east, north) in `epsg`."""
    origin, limits = CITY["origin"], CITY["limits"]
    east = (
        origin["east"] + limits["minX"] - margin,
        origin["east"] + limits["maxX"] + margin,
    )
    north = (
        origin["north"] - limits["maxZ"] - margin,
        origin["north"] - limits["minZ"] + margin,
    )
    to = Transformer.from_crs(CITY["projection"], f"EPSG:{epsg}", always_xy=True)
    xs, ys = to.transform(
        [e for e in east for _ in north], [n for _ in east for n in north]
    )
    return min(xs), min(ys), max(xs), max(ys)


def get(url: str) -> bytes:
    request = urllib.request.Request(
        url, headers={"User-Agent": "open-seattle-pipeline"}
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def fetch_outlines() -> None:
    bounds = box(MARGIN, 4326)
    query = urllib.parse.urlencode(
        {
            "where": "1=1",
            "geometry": ",".join(f"{v:.6f}" for v in bounds),
            "geometryType": "esriGeometryEnvelope",
            "inSR": 4326,
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "OUTLINE_ID",
            "outSR": 32148,
            "f": "geojson",
        }
    )
    data = json.loads(get(f"{OUTLINES}?{query}"))
    if data.get("properties", {}).get("exceededTransferLimit"):
        raise RuntimeError("the outline query was cut off; page it")
    (RAW / "outlines.geojson").write_text(json.dumps(data))
    print(f"{len(data['features'])} outlines")


def overlapping_nodes(bounds: Box) -> list[str]:
    """Names of the Entwine octree nodes that touch `bounds` (web mercator)."""
    cube = json.loads(get(f"{EPT}/ept.json"))["bounds"]
    size = cube[3] - cube[0]

    def overlaps(key: str) -> bool:
        depth, x, y, _ = map(int, key.split("-"))
        step = size / 2**depth
        west, south = cube[0] + x * step, cube[1] + y * step
        return (
            west <= bounds[2]
            and west + step >= bounds[0]
            and south <= bounds[3]
            and south + step >= bounds[1]
        )

    found: list[str] = []
    pages = ["0-0-0-0"]
    while pages:
        page = pages.pop()
        for key, count in json.loads(get(f"{EPT}/ept-hierarchy/{page}.json")).items():
            if not overlaps(key):
                continue
            if count == -1:
                pages.append(key)
            elif count > 0:
                found.append(key)
    return found


def fetch_points() -> None:
    folder = RAW / "ept"
    folder.mkdir(parents=True, exist_ok=True)
    nodes = overlapping_nodes(box(MARGIN + POINT_MARGIN, 3857))

    def fetch(key: str) -> int:
        path = folder / f"{key}.laz"
        if not path.exists():
            part = path.with_suffix(".tmp")
            part.write_bytes(get(f"{EPT}/ept-data/{key}.laz"))
            part.rename(path)
        return path.stat().st_size

    with ThreadPoolExecutor(8) as pool:
        total = sum(pool.map(fetch, nodes))
    print(f"{len(nodes)} lidar nodes, {total / 1e6:.0f} MB")


def fetch_streets() -> None:
    """Street centre lines, only to check that no outline covers Pike Place."""
    query = urllib.parse.urlencode(
        {
            "where": "1=1",
            "geometry": ",".join(f"{v:.6f}" for v in box(0, 4326)),
            "geometryType": "esriGeometryEnvelope",
            "inSR": 4326,
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "*",
            "outSR": 32148,
            "f": "geojson",
        }
    )
    (RAW / "streets.geojson").write_bytes(get(f"{STREETS}?{query}"))


if __name__ == "__main__":
    RAW.mkdir(parents=True, exist_ok=True)
    fetch_outlines()
    fetch_points()
    fetch_streets()
