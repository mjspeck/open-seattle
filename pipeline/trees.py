"""Bake street trees from the City of Seattle trees layer into public/data/trees.json.

Each tree is ``[x, z, trunk diameter in inches, 1 if a conifer else 0]`` in the local
frame. Trees that would stand in a building or in the middle of a road are left out, so
bake the buildings and streets first. Run: ``uv run python -m pipeline.trees``.
"""

import json
import urllib.parse
import urllib.request
from typing import Any

from shapely import contains_xy
from shapely.geometry import Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

from pipeline.city import CITY, ROOT
from pipeline.projection import to_local

URL = (
    "https://services.arcgis.com/ZOyb2t4B0UYuYNYH/arcgis/rest/services/"
    "SDOT_Trees_CDL/FeatureServer/0/query"
)
CONIFERS = {
    "Abies",
    "Calocedrus",
    "Cedrus",
    "Chamaecyparis",
    "Cupressus",
    "Juniperus",
    "Metasequoia",
    "Picea",
    "Pinus",
    "Pseudotsuga",
    "Sequoia",
    "Sequoiadendron",
    "Thuja",
    "Tsuga",
}


def standing(features: list[dict[str, Any]]) -> list[list[float]]:
    """In-service trees inside the map limits."""
    limits = CITY["limits"]
    out = []
    for feature in features:
        props = feature["properties"]
        if props["CURRENT_STATUS"] != "INSVC" or not feature["geometry"]:
            continue
        x, z = to_local(*feature["geometry"]["coordinates"][:2])
        inside_x = limits["minX"] <= x <= limits["maxX"]
        if not inside_x or not limits["minZ"] <= z <= limits["maxZ"]:
            continue
        conifer = int(props["GENUS"] in CONIFERS)
        out.append([round(x, 2), round(z, 2), props["DIAM"] or 0, conifer])
    return out


# A tree this close to the edge of the roadway may stand in a pit by the curb.
CURB_MARGIN = 1.0  # metres
DATA = ROOT / "public" / "data"


def obstacles() -> BaseGeometry:
    """Where no tree can stand: inside a building, or well inside a roadway."""
    buildings = []
    for record in json.loads((DATA / "buildings.json").read_text())["buildings"]:
        rings = [
            [(x / 10, z / 10) for x, z in zip(flat[::2], flat[1::2], strict=True)]
            for flat in record["rings"]
        ]
        buildings.append(Polygon(rings[0], rings[1:]).buffer(0))
    areas = json.loads((DATA / "streets.json").read_text())["areas"]
    roadway = unary_union(
        [Polygon(r[0], r[1:]).buffer(0) for r in areas["road"] + areas["brick"]]
    )
    return unary_union([*buildings, roadway.buffer(-CURB_MARGIN)])


def clear(trees: list[list[float]], blocked: BaseGeometry) -> list[list[float]]:
    return [tree for tree in trees if not contains_xy(blocked, tree[0], tree[1])]


def fetch() -> list[dict[str, Any]]:
    path = ROOT / "raw" / "trees.geojson"
    if not path.exists():
        origin, limits = CITY["origin"], CITY["limits"]
        envelope = (
            origin["east"] + limits["minX"],
            origin["north"] - limits["maxZ"],
            origin["east"] + limits["maxX"],
            origin["north"] - limits["minZ"],
        )
        query = urllib.parse.urlencode(
            {
                "where": "1=1",
                "geometry": ",".join(str(round(v)) for v in envelope),
                "geometryType": "esriGeometryEnvelope",
                "inSR": 32148,
                "outSR": 32148,
                "outFields": "CURRENT_STATUS,GENUS,DIAM",
                "f": "geojson",
            }
        )
        with urllib.request.urlopen(URL, data=query.encode(), timeout=120) as response:
            body = response.read()
        answer = json.loads(body)
        partial = answer.get("properties", {}).get("exceededTransferLimit")
        if "features" not in answer or partial:
            raise RuntimeError(f"bad or partial answer: {body[:200]!r}")
        path.parent.mkdir(exist_ok=True)
        path.write_bytes(body)
    return json.loads(path.read_text())["features"]


def main() -> None:
    found = standing(fetch())
    trees = clear(found, obstacles())
    print(f"{len(found) - len(trees)} of {len(found)} left out")
    path = DATA / "trees.json"
    path.write_text(json.dumps(trees, separators=(",", ":")) + "\n")
    print(f"{len(trees)} trees, {path.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
