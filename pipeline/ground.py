"""Bakes the ground: USGS 3DEP 1 m heights to public/data/ground.bin and ground.json.

Run with: uv run python -m pipeline.ground
(after pipeline.streets, and pipeline.buildings_fetch for the lidar)

There are two grids of heights in the game's local frame. The inner one covers
the map limits at 2 m. The outer one reaches further at 8 m, so that the view
past the limits keeps its hills. Heights are NAVD88, in whole centimetres,
little-endian int16, row by row from north to south, each row from west to east.

Where a street stands on a structure, the inner grid is lifted to it: see
pipeline/street_deck.py.
"""

import json
from urllib.request import urlretrieve

import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject

from pipeline.city import CITY, ROOT
from pipeline.street_deck import hold_up, lidar

PROJECT = "WA_KingCounty_2021_B21"
SOURCE = (
    "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/"
    f"{PROJECT}/TIFF/"
)
TILES = [f"USGS_1M_10_x{x}y528_{PROJECT}.tif" for x in (54, 55)]

# NOAA station 9447130 (Seattle), epoch 1983-2001, metres above station datum.
# https://tidesandcurrents.noaa.gov/datums.html?id=9447130
MEAN_SEA_LEVEL = 4.443
NAVD88 = 3.134
SEA_LEVEL = round(MEAN_SEA_LEVEL - NAVD88, 3)

INNER_STEP = 2
OUTER_STEP = 8
OUTER = {"minX": -1200, "maxX": 1200, "minZ": -1200, "maxZ": 1200}


def shape(limits: dict, step: int) -> tuple[int, int]:
    """Rows and columns of heights that cover the limits at a step."""
    return (
        (limits["maxZ"] - limits["minZ"]) // step + 1,
        (limits["maxX"] - limits["minX"]) // step + 1,
    )


def sample(sources: list, limits: dict, step: int) -> np.ndarray:
    """Heights in metres at every grid point. Each point is a pixel centre."""
    origin = CITY["origin"]
    transform = from_origin(
        origin["east"] + limits["minX"] - step / 2,
        origin["north"] - limits["minZ"] + step / 2,
        step,
        step,
    )
    heights = np.full(shape(limits, step), np.nan, dtype="float32")
    for source in sources:
        part = np.full(heights.shape, np.nan, dtype="float32")
        reproject(
            rasterio.band(source, 1),
            part,
            dst_transform=transform,
            dst_crs=CITY["projection"],
            dst_nodata=np.nan,
            resampling=Resampling.bilinear,
        )
        heights = np.where(np.isnan(heights), part, heights)
    if np.isnan(heights).any():
        raise ValueError("The tiles do not cover the whole box.")
    return heights


def outer_at(outer: np.ndarray, x: np.ndarray, z: np.ndarray) -> np.ndarray:
    """The outer grid's height at points that lie on one of its grid lines."""
    col = (x - OUTER["minX"]) / OUTER_STEP
    row = (z - OUTER["minZ"]) / OUTER_STEP
    c0, r0 = np.floor(col).astype(int), np.floor(row).astype(int)
    c1, r1 = np.ceil(col).astype(int), np.ceil(row).astype(int)
    fc, fr = col - c0, row - r0
    top = outer[r0, c0] * (1 - fc) + outer[r0, c1] * fc
    bottom = outer[r1, c0] * (1 - fc) + outer[r1, c1] * fc
    return top * (1 - fr) + bottom * fr


def stitch(inner: np.ndarray, outer: np.ndarray, limits: dict) -> np.ndarray:
    """Lays the inner grid's edge on the outer grid, so no crack opens between."""
    if any(limits[side] % OUTER_STEP for side in limits):
        raise ValueError("The map limits must be multiples of the outer step.")
    rows, cols = inner.shape
    x = limits["minX"] + np.arange(cols) * INNER_STEP
    z = limits["minZ"] + np.arange(rows) * INNER_STEP
    joined = inner.copy()
    for row in (0, rows - 1):
        joined[row, :] = outer_at(outer, x, np.full(cols, z[row]))
    for col in (0, cols - 1):
        joined[:, col] = outer_at(outer, np.full(rows, x[col]), z)
    return joined


def centimetres(heights: np.ndarray) -> bytes:
    return np.round(heights * 100).astype("<i2").tobytes()


def main() -> None:
    raw = ROOT / "raw"
    raw.mkdir(exist_ok=True)
    for name in TILES:
        if not (raw / name).exists():
            print(f"Downloading {name}")
            urlretrieve(SOURCE + name, raw / f"{name}.part")
            (raw / f"{name}.part").rename(raw / name)
    sources = [rasterio.open(raw / name) for name in TILES]
    limits = CITY["limits"]
    outer = sample(sources, OUTER, OUTER_STEP)
    inner = hold_up(sample(sources, limits, INNER_STEP), INNER_STEP, lidar())
    inner = stitch(inner, outer, limits)
    data = ROOT / "public" / "data"
    (data / "ground.bin").write_bytes(centimetres(inner) + centimetres(outer))
    meta = {
        "seaLevel": SEA_LEVEL,
        "inner": {**limits, "step": INNER_STEP},
        "outer": {**OUTER, "step": OUTER_STEP},
    }
    (data / "ground.json").write_text(json.dumps(meta, indent=2) + "\n")


if __name__ == "__main__":
    main()
