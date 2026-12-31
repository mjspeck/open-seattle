"""Bakes the land out to the horizon to public/data/surroundings.bin and .json.

Run with: uv run python -m pipeline.surroundings

Heights come from the USGS 3DEP elevation service. The game draws them as
scenery, so the grid is polar around the game's origin and gets coarser with
distance: each ring is GROWTH farther out than the last. Near the start the rings
are square, like the edge of the ground's outer grid that they continue, and
they round off by ROUND_BY metres.

The file holds little-endian int16, ring by ring from the inside out, each ring
clockwise from grid north. Land is its height in whole metres, NAVD88. Water is
-1 for the sea, and -1 minus its height for a lake.
"""

import json
from urllib.request import urlopen

import numpy as np
import rasterio

from pipeline.city import CITY, ROOT
from pipeline.ground import OUTER

SERVICE = (
    "https://elevation.nationalmap.gov/arcgis/rest/services/"
    "3DEPElevation/ImageServer/exportImage"
)

AZIMUTHS = 960
GROWTH = 0.02
FIRST = OUTER["maxX"]
ROUND_BY = 6000
REACH = 170_000
RINGS = int(np.ceil(np.log(REACH / FIRST) / np.log(1 + GROWTH)))

# Name, metres from the origin to each side, pixels along a side, and how far
# out the rings use it.
SOURCES = [
    ("near", 12_000, 1200, 8_000),
    ("mid", 45_000, 1500, 36_000),
    ("far", 175_000, 2800, np.inf),
]

# The sea, and the flats it covers, in metres NAVD88. Lakes are found by being
# level: 3DEP flattens water bodies.
SEA_BELOW = 0.3
LEVEL_WITHIN = 0.02


def reach(x: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The bearing of points, clockwise from north, and the radius of their ring."""
    bearing = np.arctan2(x, -z) % (2 * np.pi)
    distance = np.hypot(x, z)
    square = 1 / np.maximum(np.abs(np.sin(bearing)), np.abs(np.cos(bearing)))
    radius = distance.copy()
    for _ in range(8):
        radius = distance / (1 + (square - 1) * roundness(radius))
    return bearing, radius


def roundness(radius: np.ndarray) -> np.ndarray:
    """1 where a ring is still square, 0 where it is a circle."""
    safe = np.maximum(radius, FIRST)
    return np.clip(1 - np.log(safe / FIRST) / np.log(ROUND_BY / FIRST), 0, 1)


def vertices() -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """x, z and ring radius of every baked point, as (rings, azimuths) arrays."""
    radius = FIRST * (1 + GROWTH) ** np.arange(1, RINGS + 1)
    bearing = np.arange(AZIMUTHS) * 2 * np.pi / AZIMUTHS
    square = 1 / np.maximum(np.abs(np.sin(bearing)), np.abs(np.cos(bearing)))
    distance = radius[:, None] * (1 + (square - 1) * roundness(radius)[:, None])
    return (
        distance * np.sin(bearing),
        -distance * np.cos(bearing),
        np.broadcast_to(radius[:, None], distance.shape),
    )


def water(heights: np.ndarray) -> np.ndarray:
    """True for sea and lake pixels."""
    padded = np.pad(heights, 1, mode="edge")
    low = heights.copy()
    high = heights.copy()
    for row in range(3):
        for col in range(3):
            part = padded[row : row + heights.shape[0], col : col + heights.shape[1]]
            np.minimum(low, part, out=low)
            np.maximum(high, part, out=high)
    return (heights < SEA_BELOW) | (high - low < LEVEL_WITHIN)


def pool(heights: np.ndarray, half: float) -> tuple[np.ndarray, np.ndarray]:
    """Land height and water flag of every ring point, from one source.

    Every pixel goes to the ring point nearest to it, and a point keeps the
    highest land of its pixels, so that summits and ridge lines keep their true
    heights. A point is water when most of its pixels are. A point too near to
    have a pixel of its own takes the one under it.
    """
    size = heights.shape[0]
    step = 2 * half / size
    wet = water(heights)
    x, z, _ = vertices()

    def pixel(values: np.ndarray) -> np.ndarray:
        col = np.clip(((x + half) / step).astype(int), 0, size - 1)
        row = np.clip(((z + half) / step).astype(int), 0, size - 1)
        return values[row, col]

    count = RINGS * AZIMUTHS
    pixels = np.zeros(count)
    wet_pixels = np.zeros(count)
    top = np.full(count, -np.inf)
    centres = -half + (np.arange(size) + 0.5) * step
    for row in range(size):
        bearing, radius = reach(centres, np.full(size, centres[row]))
        ring = np.round(
            np.log(np.maximum(radius, 1) / FIRST) / np.log(1 + GROWTH)
        ).astype(int)
        keep = (ring >= 1) & (ring <= RINGS)
        azimuth = np.round(bearing / (2 * np.pi) * AZIMUTHS).astype(int) % AZIMUTHS
        at = ((ring - 1) * AZIMUTHS + azimuth)[keep]
        np.add.at(pixels, at, 1)
        np.add.at(wet_pixels, at, wet[row, keep])
        land = ~wet[row, keep]
        np.maximum.at(top, at[land], heights[row, keep][land])

    shape = (RINGS, AZIMUTHS)
    pixels = pixels.reshape(shape)
    under = pixel(heights)
    is_water = np.where(
        pixels > 0, wet_pixels.reshape(shape) * 2 > pixels, pixel(wet)
    ).astype(bool)
    top = top.reshape(shape)
    land = np.where(np.isfinite(top), top, under)
    return np.where(is_water, under, land), is_water


def encode(heights: np.ndarray, is_water: np.ndarray) -> bytes:
    metres = np.round(np.maximum(heights, 0))
    return np.where(is_water, -1 - metres, metres).astype("<i2").tobytes()


def download(name: str, half: int, size: int) -> np.ndarray:
    """Heights of one square around the origin, row by row from north to south."""
    path = ROOT / "raw" / f"surroundings-{name}.tif"
    if not path.exists():
        east, north = CITY["origin"]["east"], CITY["origin"]["north"]
        epsg = CITY["projection"].split(":")[1]
        url = (
            f"{SERVICE}?bbox={east - half},{north - half},{east + half},{north + half}"
            f"&bboxSR={epsg}&imageSR={epsg}&size={size},{size}&format=tiff"
            "&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation"
            "&f=image"
        )
        print(f"Downloading {path.name}")
        path.parent.mkdir(exist_ok=True)
        with urlopen(url, timeout=600) as response:
            body = response.read()
        path.with_suffix(".part").write_bytes(body)
        path.with_suffix(".part").rename(path)
    with rasterio.open(path) as source:
        heights = source.read(1)
    if heights.shape != (size, size):
        raise ValueError(f"{path.name} is not {size} pixels a side.")
    # Cells without data are open ocean.
    return np.where(np.isfinite(heights) & (heights > -500), heights, 0)


def main() -> None:
    _, _, radius = vertices()
    heights = np.zeros(radius.shape)
    is_water = np.zeros(radius.shape, dtype=bool)
    from_radius = 0.0
    for name, half, size, until in SOURCES:
        part, part_water = pool(download(name, half, size), half)
        mine = (radius >= from_radius) & (radius < until)
        heights[mine] = part[mine]
        is_water[mine] = part_water[mine]
        from_radius = until
    data = ROOT / "public" / "data"
    (data / "surroundings.bin").write_bytes(encode(heights, is_water))
    meta = {
        "azimuths": AZIMUTHS,
        "rings": RINGS,
        "first": FIRST,
        "growth": GROWTH,
        "roundBy": ROUND_BY,
    }
    (data / "surroundings.json").write_text(json.dumps(meta, indent=2) + "\n")


if __name__ == "__main__":
    main()
