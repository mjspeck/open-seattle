import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CITY } from "../src/city.ts";
import { EYE } from "../src/movement/walker.ts";
import { gridCorrection, toLocal } from "../src/projection.ts";
import { type GroundMeta, readGround } from "../src/world/height-grid.ts";
import {
  drop,
  type SurroundingsMeta,
  surroundingIndices,
  surroundingPoints,
} from "../src/world/surroundings.ts";

const read = (name: string): Buffer => readFileSync(`public/data/${name}`);
const groundMeta: GroundMeta = JSON.parse(read("ground.json").toString());
const ground = readGround(
  groundMeta,
  new Uint8Array(read("ground.bin")).buffer,
);
const meta: SurroundingsMeta = JSON.parse(read("surroundings.json").toString());
const heights = new Int16Array(new Uint8Array(read("surroundings.bin")).buffer);
const points = surroundingPoints(meta, heights, ground.outer, ground.seaLevel);
const count = points.position.length / 3;
const at = (i: number): [x: number, y: number, z: number] => [
  points.position[i * 3] as number,
  points.position[i * 3 + 1] as number,
  points.position[i * 3 + 2] as number,
];

/** The eyes of someone at the start, by the Market. */
const start = toLocal(CITY.start.lat, CITY.start.lon);
const eye = {
  ...start,
  y: ground.heightAt(start.x, start.z) + EYE,
};

/** Degrees clockwise from grid north and above the level, as seen from the start. */
function sight(x: number, y: number, z: number) {
  const distance = Math.hypot(x - eye.x, z - eye.z);
  return {
    distance,
    bearing: ((Math.atan2(x - eye.x, eye.z - z) * 180) / Math.PI + 360) % 360,
    elevation: (Math.atan2(y - eye.y, distance) * 180) / Math.PI,
  };
}

// Summit places and heights as Wikipedia gives them (from NGS, GNIS and USGS), read on 2026-12-31;
// the kilometres and true bearings are those of issue 25.
const PEAKS = [
  ["The Brothers", 47.653766, -123.140953, 2085, 60, 275],
  ["Mount Constance", 47.772815, -123.127354, 2364, 62, 287],
  ["Mount Si", 47.507603, -121.740109, 1270, 47, 104],
  ["Mount Rainier", 46.8517, -121.7603, 4391, 95, 152],
  ["Mount Baker", 48.77663, -121.814473, 3288, 136, 17],
] as const;

for (const [name, lat, lon, metres, km, trueBearing] of PEAKS) {
  test(`${name} stands in its true direction at its true height`, () => {
    const summit = toLocal(lat, lon);
    const real = sight(
      summit.x,
      metres - drop(Math.hypot(summit.x, summit.z)),
      summit.z,
    );
    // The highest thing the mesh draws within 700 m of the summit.
    let drawn = sight(...at(0));
    drawn.elevation = -90;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = at(i);
      if (Math.hypot(x - summit.x, z - summit.z) > 700) continue;
      const seen = sight(x, y, z);
      if (seen.elevation > drawn.elevation) drawn = seen;
    }
    assert.ok(Math.abs(drawn.bearing - real.bearing) < 0.5, `${drawn.bearing}`);
    assert.ok(
      Math.abs(drawn.elevation - real.elevation) < 0.1,
      `${drawn.elevation} for ${real.elevation}`,
    );
    assert.ok(Math.abs(real.distance / 1000 - km) < 0.05 * km);
    const heading = real.bearing - gridCorrection(CITY.start.lon);
    assert.ok(Math.abs(heading - trueBearing) < 2, `${heading}`);
  });
}

test("the far land starts on the edge of the ground, with no step", () => {
  const { spec } = ground.outer;
  for (let i = 0; i < points.edge; i++) {
    const [x, y, z] = at(i);
    assert.equal(Math.max(Math.abs(x), Math.abs(z)), spec.maxX);
    const height = Math.max(ground.outer.at(x, z), ground.seaLevel);
    assert.ok(Math.abs(y - height) < 0.01, `${x},${z}: ${y} for ${height}`);
  }
  assert.equal(points.edge, 4 * (ground.outer.cols - 1));
});

test("every triangle faces up, and together they cover each bearing once", () => {
  const indices = surroundingIndices(meta, points).flat();
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [ax, , az] = at(indices[i] as number);
    const [bx, , bz] = at(indices[i + 1] as number);
    const [cx, , cz] = at(indices[i + 2] as number);
    const up = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    assert.ok(up > 0, `triangle ${i / 3} faces down`);
    area += up / 2;
  }
  // A circle of the last ring's radius, less the square of the ground inside it.
  const last = meta.first * (1 + meta.growth) ** meta.rings;
  const expected = Math.PI * last * last - (2 * meta.first) ** 2;
  assert.ok(Math.abs(area / expected - 1) < 0.001, `${area / expected}`);
});

test("the Sound is water and its far shores are land", () => {
  const isWater = (lat: number, lon: number): boolean => {
    const { x, z } = toLocal(lat, lon);
    let nearest = 0;
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < count; i++) {
      const [px, , pz] = at(i);
      const away = Math.hypot(px - x, pz - z);
      if (away < best) [nearest, best] = [i, away];
    }
    return points.surface[nearest * 2 + 1] === 1;
  };
  assert.ok(isWater(47.6, -122.38), "Elliott Bay");
  assert.ok(isWater(47.67, -122.45), "Puget Sound");
  assert.ok(isWater(47.62, -122.25), "Lake Washington");
  assert.ok(!isWater(47.571, -122.387), "West Seattle");
  assert.ok(!isWater(47.64, -122.53), "Bainbridge Island");
  assert.ok(!isWater(47.6, -122.72), "the Kitsap shore");
});
