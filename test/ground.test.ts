import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CITY } from "../src/city.ts";
import { toLocal } from "../src/projection.ts";
import {
  type GroundMeta,
  HeightGrid,
  readGround,
} from "../src/world/height-grid.ts";

const data = new URL("../public/data/", import.meta.url);
const meta = JSON.parse(
  readFileSync(new URL("ground.json", data), "utf8"),
) as GroundMeta;
const file = readFileSync(new URL("ground.bin", data));
const ground = readGround(meta, new Uint8Array(file).buffer);

test("the baked ground agrees with USGS at known points", () => {
  // Asked of the USGS Elevation Point Query Service (epqs.nationalmap.gov) on 2026-12-30.
  for (const [lat, lon, metres] of [
    [47.60825, -122.3415, 13.14],
    [47.60885, -122.34045, 36.38],
    [47.6105, -122.342, 44.7],
    [47.609, -122.3418, 22.22],
    [47.606, -122.338, 7.28],
  ] as const) {
    const { x, z } = toLocal(lat, lon);
    const height = ground.heightAt(x, z);
    assert.ok(Math.abs(height - metres) < 1, `${lat},${lon}: ${height}`);
  }
});

test("the baked ground covers the city's limits", () => {
  const { minX, maxX, minZ, maxZ } = ground.inner.spec;
  assert.deepEqual({ minX, maxX, minZ, maxZ }, CITY.limits);
});

test("the bay is below sea level and the two grids join without a step", () => {
  assert.ok(ground.heightAt(CITY.limits.minX, 0) < ground.seaLevel);
  for (let z = CITY.limits.minZ; z <= CITY.limits.maxZ; z += 3) {
    const x = CITY.limits.maxX;
    assert.ok(Math.abs(ground.inner.at(x, z) - ground.outer.at(x, z)) < 0.02);
  }
});

test("reads heights on the two triangles of a cell", () => {
  const spec = { minX: 0, maxX: 2, minZ: 0, maxZ: 2, step: 2 };
  // North-west 0, north-east 1 m, south-west 2 m, south-east 7 m.
  const grid = new HeightGrid(spec, new Int16Array([0, 100, 200, 700]));
  assert.equal(grid.at(0.5, 0.5), 0.75);
  assert.equal(grid.at(1.5, 1.5), 4.25);
  assert.equal(grid.at(-5, 0), 0);
});

test("there is a way on foot from 1st Avenue down to the water", () => {
  // A flood fill from the start over 2 m squares, never climbing bare ground steeper than 1.2.
  const { inner, seaLevel } = ground;
  const { minX, minZ, step } = inner.spec;
  const { x, z } = toLocal(CITY.start.lat, CITY.start.lon);
  const first = [Math.round((x - minX) / step), Math.round((z - minZ) / step)];
  const seen = new Set([first.join()]);
  const queue = [first];
  let lowest = Number.POSITIVE_INFINITY;
  for (const [col = 0, row = 0] of queue) {
    const here = inner.point(col, row);
    lowest = Math.min(lowest, here);
    for (const [c, r] of [
      [col + 1, row],
      [col - 1, row],
      [col, row + 1],
      [col, row - 1],
    ] as const) {
      if (c < 0 || r < 0 || c >= inner.cols || r >= inner.rows) continue;
      const there = inner.point(c, r);
      if (seen.has(`${c},${r}`) || there < seaLevel) continue;
      if (there - here > 1.2 * step) continue;
      seen.add(`${c},${r}`);
      queue.push([c, r]);
    }
  }
  assert.ok(lowest < seaLevel + 3, `${lowest}`);
});

/** The ground `offset` metres to the left of a line, every 2 m along it. */
function beside(line: number[][], offset: number): number[] {
  const heights: number[] = [];
  for (let i = 1; i < line.length; i++) {
    const [ax = 0, az = 0] = line[i - 1] ?? [];
    const [bx = 0, bz = 0] = line[i] ?? [];
    const length = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
    for (let s = 0; s <= length; s += 2) {
      heights.push(
        ground.heightAt(ax + dx * s - dz * offset, az + dz * s + dx * offset),
      );
    }
  }
  return heights;
}

test("Pike Place and the end of Pike Street are level across and gentle along", () => {
  // Estimates from the 2021 lidar: its returns differ by 0.2 m or less across Pike Place, which
  // falls about 4 m in 280 m. Before the streets were held up, the slope along it reached 0.34.
  const [first = [], corner = [], ...rest] = CITY.carriedStreets.centreline;
  const along = Math.hypot(56.2 - 79.7, -61 + 39.5);
  // Pike Place starts a few metres on from the corner, where Post Alley's ramp opens.
  const pastCorner = [
    (corner[0] ?? 0) + ((56.2 - 79.7) / along) * 6,
    (corner[1] ?? 0) + ((-61 + 39.5) / along) * 6,
  ];
  // The south half of this block of Pike Street is that ramp, so only the north half is road.
  const blocks: [line: number[][], centre: number, offsets: number[]][] = [
    [[first, corner], 3, [1, 5]],
    [[pastCorner, ...rest], 0, [-4, -2, 2, 4]],
  ];
  for (const [line, centre, offsets] of blocks) {
    const middle = beside(line, centre);
    // The stations nearest the corner sit on the ramp's lip.
    const end = centre ? middle.length - 3 : middle.length;
    for (let i = 3; i < end; i++) {
      const grade = Math.abs((middle[i] ?? 0) - (middle[i - 3] ?? 0)) / 6;
      assert.ok(grade < 0.07, `grade ${grade} at station ${i}`);
    }
    for (const offset of offsets) {
      const side = beside(line, offset);
      for (let i = 0; i < end; i++) {
        const rise = Math.abs((side[i] ?? 0) - (middle[i] ?? 0));
        const cross = rise / Math.abs(offset - centre);
        assert.ok(cross < 0.08, `cross ${cross}, ${offset} m, station ${i}`);
      }
    }
  }
});

test("the way from the start to the market sign is street, and Post Alley still drops", () => {
  const start = toLocal(CITY.start.lat, CITY.start.lon);
  const level = ground.heightAt(start.x, start.z);
  // The first 24 m on the start heading, which the USGS model showed falling 1.7 m.
  for (let s = 0; s <= 24; s += 1) {
    const x = start.x - 0.848 * s;
    const z = start.z + 0.53 * s;
    const height = ground.heightAt(x, z);
    assert.ok(Math.abs(height - level) < 0.4, `${height} after ${s} m`);
  }
  // Lower Post Alley's open ramp, south of Pike Street.
  assert.ok(ground.heightAt(84, -40) < level - 2);
});
