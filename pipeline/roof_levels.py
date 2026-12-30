"""Split one outline into parts where the lidar shows clearly different roof levels.

The Market's buildings step down the hill, and towers stand on low podiums. One height
for such an outline would be wrong for most of it.
"""

from __future__ import annotations

import numpy as np
from numpy.typing import NDArray
from shapely import coverage_simplify, coverage_union_all, intersection
from shapely.affinity import rotate
from shapely.geometry import Polygon, box

Floats = NDArray[np.float64]

CELL = 2.0  # metres
LEVEL_HALF_WIDTH = 2.5  # metres of roof height that count as one level
MIN_SPREAD = 4.0  # metres between low and high roof before an outline is split
MIN_SPLIT_AREA = 400.0  # square metres
MIN_PART_CELLS = 20  # 80 square metres
SIMPLIFY = 1.5  # metres


def cell_heights(
    cols: NDArray, rows: NDArray, z: Floats, shape: tuple[int, int]
) -> Floats:
    """Median roof height of each cell, NaN where a cell has no point."""
    grid = np.full(shape, np.nan)
    key = rows * shape[1] + cols
    order = np.argsort(key)
    cells, starts = np.unique(key[order], return_index=True)
    for cell, group in zip(cells, np.split(z[order], starts[1:]), strict=True):
        grid.flat[cell] = np.median(group)
    return grid


def neighbours(cell: tuple[int, int], shape: tuple[int, int]):
    row, col = cell
    for r, c in ((row - 1, col), (row + 1, col), (row, col - 1), (row, col + 1)):
        if 0 <= r < shape[0] and 0 <= c < shape[1]:
            yield r, c


def fill_from_neighbours(grid: Floats, wanted: NDArray[np.bool_]) -> Floats:
    grid = grid.copy()
    while missing := [tuple(c) for c in np.argwhere(wanted & np.isnan(grid))]:
        updates = {}
        for cell in missing:
            around = [
                grid[n] for n in neighbours(cell, grid.shape) if not np.isnan(grid[n])
            ]
            if around:
                updates[cell] = float(np.median(around))
        if not updates:
            break
        for cell, value in updates.items():
            grid[cell] = value
    return grid


def levels(heights: Floats) -> Floats:
    """The common roof heights, most frequent first."""
    left = heights[~np.isnan(heights)]
    found = []
    while len(left):
        counts = [(np.abs(left - h) <= LEVEL_HALF_WIDTH).sum() for h in left]
        near = np.abs(left - left[int(np.argmax(counts))]) <= LEVEL_HALF_WIDTH
        found.append(float(np.median(left[near])))
        left = left[~near]
    return np.array(found)


def components(label: NDArray) -> list[list[tuple[int, int]]]:
    """Groups of touching cells with the same label; -1 is outside."""
    seen = label < 0
    out = []
    for start in map(tuple, np.argwhere(~seen)):
        if seen[start]:
            continue
        seen[start] = True
        group, todo = [], [start]
        while todo:
            cell = todo.pop()
            group.append(cell)
            for n in neighbours(cell, label.shape):
                if not seen[n] and label[n] == label[start]:
                    seen[n] = True
                    todo.append(n)
        out.append(group)
    return out


def merge_small(label: NDArray) -> NDArray:
    """Give each small group the label it shares most edges with."""
    label = label.copy()
    changed = True
    while changed:
        changed = False
        for group in sorted(components(label), key=len):
            if len(group) >= MIN_PART_CELLS:
                break
            own = label[group[0]]
            edges = [
                label[n]
                for cell in group
                for n in neighbours(cell, label.shape)
                if label[n] >= 0 and label[n] != own
            ]
            if edges:
                for cell in group:
                    label[cell] = np.bincount(edges).argmax()
                changed = True
                break
    return label


def split(polygon: Polygon, east: Floats, north: Floats, z: Floats) -> list[Polygon]:
    """Parts of `polygon` by roof level, or [polygon] when one level covers it.

    `east`, `north` and `z` are the roof points inside the polygon.
    """
    if polygon.area < MIN_SPLIT_AREA or len(z) == 0:
        return [polygon]
    # Turn the outline so its longest sides follow the grid, so cuts are straight.
    corner = np.array(polygon.minimum_rotated_rectangle.exterior.coords)
    edge = corner[1] - corner[0]
    angle = float(np.degrees(np.arctan2(edge[1], edge[0])))
    pivot = (polygon.centroid.x, polygon.centroid.y)
    turned = rotate(polygon, -angle, origin=pivot)
    c, s = np.cos(np.radians(angle)), np.sin(np.radians(angle))
    u = (east - pivot[0]) * c + (north - pivot[1]) * s + pivot[0]
    v = -(east - pivot[0]) * s + (north - pivot[1]) * c + pivot[1]

    minx, miny, maxx, maxy = turned.bounds
    shape = (int((maxy - miny) // CELL) + 1, int((maxx - minx) // CELL) + 1)
    cols = np.clip(((u - minx) // CELL).astype(int), 0, shape[1] - 1)
    rows = np.clip(((v - miny) // CELL).astype(int), 0, shape[0] - 1)

    def square(row: int, col: int) -> Polygon:
        x, y = minx + col * CELL, miny + row * CELL
        return box(x, y, x + CELL, y + CELL)

    wanted = np.array(
        [
            [turned.intersects(square(r, c)) for c in range(shape[1])]
            for r in range(shape[0])
        ]
    )
    heights = fill_from_neighbours(cell_heights(cols, rows, z, shape), wanted)
    heights[~wanted] = np.nan
    known = heights[~np.isnan(heights)]
    if (
        len(known) == 0
        or np.percentile(known, 95) - np.percentile(known, 5) < MIN_SPREAD
    ):
        return [polygon]

    found = levels(heights)
    label = np.full(shape, -1)
    has = ~np.isnan(heights)
    label[has] = np.abs(heights[has][:, None] - found[None, :]).argmin(axis=1)
    groups = components(merge_small(label))
    if len(groups) < 2:
        return [polygon]
    cells = [coverage_union_all([square(*cell) for cell in group]) for group in groups]
    cells = coverage_simplify(cells, SIMPLIFY)
    parts = []
    for cell in cells:
        clipped = intersection(cell, turned, grid_size=0.01)
        for piece in getattr(clipped, "geoms", [clipped]):
            if isinstance(piece, Polygon) and piece.area >= 20:
                parts.append(rotate(piece, angle, origin=pivot))
    return parts or [polygon]
