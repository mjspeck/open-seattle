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
