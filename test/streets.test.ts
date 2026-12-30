import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { CELL, drapePolygons } from "../src/world/drape.ts";
import {
  along,
  layStair,
  type StairRecord,
  stairsSurfaceAt,
} from "../src/world/stairs.ts";
import { buildStreets, type StreetData } from "../src/world/streets.ts";

const read = (path: string): unknown =>
  JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const data = read("../public/data/streets.json") as StreetData;
/** USGS 3DEP heights along each stair: [x, z, y] about every metre. */
const survey = read("./fixtures/stair-ground.json") as Record<
  string,
  [number, number, number][]
>;

/** Ground near one stair: the surveyed heights, straight between samples. */
function groundFor(record: StairRecord): (x: number, z: number) => number {
  const samples = survey[record.id];
  assert.ok(samples, `no survey heights for ${record.id}`);
  return (x, z) => {
    let best = { distance: Infinity, y: 0 };
    for (let i = 1; i < samples.length; i++) {
      const [ax, az, ay] = samples[i - 1] as [number, number, number];
      const [bx, bz, by] = samples[i] as [number, number, number];
      const size = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
      const t = Math.min(
        1,
        Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / size),
      );
      const distance = Math.hypot(
        x - ax - (bx - ax) * t,
        z - az - (bz - az) * t,
      );
      if (distance < best.distance) best = { distance, y: ay + (by - ay) * t };
    }
    return best.y;
  };
}

test("the Pike Street Hillclimb is baked", () => {
  const ids = data.stairs.map((s) => s.id);
  assert.ok(ids.includes("STW-498") && ids.includes("STW-500"));
});

test("every stair can be climbed from the ground at the bottom to the ground at the top", () => {
  for (const record of data.stairs) {
    const ground = groundFor(record);
    const stair = layStair(record, ground);
    const start = along(stair.path, 0);
    let feet = ground(start.x, start.z);
    for (let s = 0.02; s < stair.length; s += 0.05) {
      const { x, z } = along(stair.path, s);
      const step = stairsSurfaceAt([stair], x, z, feet + 0.45);
      assert.ok(step !== null, `${record.id}: gap at ${s.toFixed(2)} m`);
      assert.ok(step >= ground(x, z) - 0.05, `${record.id}: sunk at ${s} m`);
      feet = step;
    }
    const end = along(stair.path, stair.length);
    const top = ground(end.x, end.z);
    assert.ok(Math.abs(feet - top) <= 0.45, `${record.id}: top ${feet} ${top}`);
  }
});

test("a stair is not there beside it, past its ends, or above the walker", () => {
  const record: StairRecord = {
    id: "t",
    name: "t",
    path: [
      [0, 0],
      [10, 0],
    ],
    width: 2,
    widthEstimated: true,
    steps: 20,
    rails: false,
  };
  const stairs = [layStair(record, (x) => x * 0.4)];
  assert.equal(stairsSurfaceAt(stairs, 5, 1.5, 100), null);
  assert.equal(stairsSurfaceAt(stairs, -0.5, 0, 100), null);
  assert.equal(stairsSurfaceAt(stairs, 10.5, 0, 100), null);
  assert.equal(stairsSurfaceAt(stairs, 5, 0, 1), null);
  assert.ok(Math.abs((stairsSurfaceAt(stairs, 9.9, 0, 100) ?? 0) - 4) < 1e-9);
});

test("surfaces follow the ground in pieces no wider than a grid cell", () => {
  const lift = (x: number, z: number): number => Math.sin(x / 7) + z / 9;
  const positions = drapePolygons(
    [
      [
        [
          [0, 0],
          [31, 3],
          [28, 17],
          [-2, 12],
        ],
      ],
    ],
    lift,
  );
  assert.ok(positions.length > 0);
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, ay, az, bx, , bz, cx, , cz] = positions.slice(i, i + 9) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    assert.ok(Math.abs(ay - lift(ax, az)) < 1e-9);
    assert.ok(Math.max(ax, bx, cx) - Math.min(ax, bx, cx) <= CELL + 1e-9);
    assert.ok(Math.max(az, bz, cz) - Math.min(az, bz, cz) <= CELL + 1e-9);
    assert.ok(
      (bz - az) * (cx - ax) - (bx - ax) * (cz - az) > 0,
      "must face up",
    );
  }
});

test("a draped triangle faces up, whichever way its ring runs", () => {
  const corners: [number, number][] = [
    [0, 0],
    [1, 0],
    [0, 1],
  ];
  for (const ring of [corners, [...corners].reverse()]) {
    const geometry = new BufferGeometry();
    const positions = drapePolygons([[ring]], () => 0);
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    assert.equal(geometry.getAttribute("normal").getY(0), 1);
  }
});

test("no surface in the baked map faces down", () => {
  const part = buildStreets(data, (x, z) => 20 - x / 20 + z / 100);
  part.object.traverse((child) => {
    const geometry = (child as import("three").Mesh).geometry;
    if (!geometry) return;
    const normals = geometry.getAttribute("normal");
    for (let i = 0; i < normals.count; i++) {
      assert.ok(normals.getY(i) > -0.5, `vertex ${i} faces down`);
    }
  });
});

test("the whole baked map builds, with no broken numbers", () => {
  const part = buildStreets(data, (x, z) => 20 - x / 20 + z / 100);
  let triangles = 0;
  part.object.traverse((child) => {
    const geometry = (child as import("three").Mesh).geometry;
    if (!geometry) return;
    const positions = geometry.getAttribute("position").array;
    assert.ok(positions.every(Number.isFinite));
    triangles += positions.length / 9;
  });
  assert.ok(triangles > 10_000, `only ${triangles} triangles`);
  console.log(`${Math.round(triangles)} triangles`);
});
