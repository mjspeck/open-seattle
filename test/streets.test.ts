import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BufferGeometry, Float32BufferAttribute } from "three";
import { CITY } from "../src/city.ts";
import { Walker } from "../src/movement/walker.ts";
import { Walls } from "../src/movement/walls.ts";
import { CELL, drapePolygons } from "../src/world/drape.ts";
import { type GroundMeta, readGround } from "../src/world/height-grid.ts";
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

function readBakedGround() {
  const bin = readFileSync(
    new URL("../public/data/ground.bin", import.meta.url),
  );
  const meta = read("../public/data/ground.json") as GroundMeta;
  return readGround(meta, new Uint8Array(bin).buffer);
}

/** Weights of a triangle's corners: the middle of each edge, then spots inside. */
const SAMPLES = [
  [1 / 2, 1 / 2, 0],
  [0, 1 / 2, 1 / 2],
  [1 / 2, 0, 1 / 2],
  [1 / 3, 1 / 3, 1 / 3],
  [2 / 3, 1 / 6, 1 / 6],
  [1 / 6, 2 / 3, 1 / 6],
  [1 / 6, 1 / 6, 2 / 3],
] as const;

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
    // No triangle crosses the south-west to north-east diagonal of its cell.
    const sums = [ax + az, bx + bz, cx + cz].map((v) => v / CELL);
    assert.ok(
      Math.max(...sums) <= Math.floor(Math.min(...sums) + 1e-9) + 1 + 1e-9,
    );
  }
});

test("no road or sidewalk in the baked map dips below the drawn ground", () => {
  const { heightAt } = readBakedGround();
  for (const [name, polygons] of Object.entries(data.areas)) {
    // No lift above the ground, so the offset that streets add cannot hide a dip.
    const p = drapePolygons(polygons, heightAt);
    assert.ok(p.length > 0, `no ${name} triangles`);
    let worst = { depth: 0, x: 0, z: 0 };
    for (let i = 0; i < p.length; i += 9) {
      for (const [u, v, w] of SAMPLES) {
        const mix = (axis: number): number =>
          u * (p[i + axis] as number) +
          v * (p[i + 3 + axis] as number) +
          w * (p[i + 6 + axis] as number);
        const x = mix(0);
        const z = mix(2);
        const depth = heightAt(x, z) - mix(1);
        if (depth > worst.depth) worst = { depth, x, z };
      }
    }
    assert.ok(
      worst.depth < 1e-6,
      `${name} is ${worst.depth} m under the ground at ${worst.x}, ${worst.z}`,
    );
  }
});

test("no paint in the baked map dips into the road", () => {
  const { heightAt } = readBakedGround();
  const part = buildStreets(data, heightAt);
  let paint = 0;
  part.object.traverse((child) => {
    const { geometry, material } = child as import("three").Mesh;
    // Paint is drawn over every other flat surface.
    if (!geometry) return;
    const flat = material as import("three").MeshLambertMaterial;
    if (flat.polygonOffsetFactor !== -4) return;
    paint++;
    const p = geometry.getAttribute("position").array;
    for (let i = 0; i < p.length; i += 9) {
      for (const [u, v, w] of SAMPLES) {
        const mix = (axis: number): number =>
          u * (p[i + axis] as number) +
          v * (p[i + 3 + axis] as number) +
          w * (p[i + 6 + axis] as number);
        // Paint lies 0.12 m up and the road 0.08 m. The two ground grids differ by
        // up to 2 cm where they join, so allow that much.
        const gap = mix(1) - heightAt(mix(0), mix(2));
        assert.ok(gap > 0.1, `paint ${gap} m up at ${mix(0)}, ${mix(2)}`);
      }
    }
  });
  assert.equal(paint, 3, "yellow lines, white lines and crosswalks");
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

test("feet stand on the paving, but not in a hole in it", () => {
  const square = (r: number): [number, number][] => [
    [-r, -r],
    [r, -r],
    [r, r],
    [-r, r],
  ];
  const part = buildStreets(
    {
      areas: {
        road: [[square(20)]],
        brick: [],
        sidewalk: [[square(10), square(2)]],
      },
      curbs: [],
      yellow: [],
      white: [],
      crosswalks: [],
      stairs: [],
      names: [],
    },
    () => 10,
  );
  const at = (x: number) => part.surfaceAt?.(x, 0, 10.45);
  assert.equal(at(5), 10.18);
  assert.equal(at(0), 10.08);
  assert.equal(at(15), 10.08);
  assert.equal(at(25), null);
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

test("kerb stones lie on the sidewalk, whichever way the curb was drawn", () => {
  const sidewalk: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 3],
    [0, 3],
  ];
  const line: [number, number][] = [
    [0, 0],
    [10, 0],
  ];
  for (const curb of [line, [...line].reverse()]) {
    const part = buildStreets(
      {
        areas: { road: [], brick: [], sidewalk: [[sidewalk]] },
        curbs: [curb],
        yellow: [],
        white: [],
        crosswalks: [],
        stairs: [],
        names: [],
      },
      () => 0,
    );
    const depths: number[] = [];
    part.object.traverse((child) => {
      const { geometry, material } = child as import("three").Mesh;
      const color = (
        material as import("three").MeshLambertMaterial | undefined
      )?.color;
      if (color?.getHex() !== 0xc4c1b8) return;
      const p = geometry.getAttribute("position");
      for (let i = 0; i < p.count; i++) depths.push(p.getZ(i));
    });
    assert.ok(depths.length > 0);
    assert.ok(Math.min(...depths) > -1e-6 && Math.max(...depths) < 0.2 + 1e-6);
  }
});

test("Lower Post Alley: no one falls in from Pike Street, and the ramp goes both ways", () => {
  const { heightAt, seaLevel } = readBakedGround();
  const part = buildStreets(data, heightAt);
  const { alley } = data;
  assert.ok(alley && part.surfaceAt && part.walls);
  const walker = new Walker({
    groundAt: heightAt,
    surfaceAt: part.surfaceAt,
    walls: new Walls(part.walls),
    seaLevel,
    limits: CITY.limits,
  });
  const [[ax, az], [bx, bz]] = alley.wall;
  const length = Math.hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
  /** `out` is metres from the wall into the alley; the pavement is negative. */
  const spot = (s: number, out: number) =>
    [ax + ux * s + uz * out, az + uz * s - ux * out] as const;
  const outOf = () => (walker.x - ax) * uz - (walker.z - az) * ux;
  const down = Math.atan2(ux, -uz);
  const walk = (yaw: number, seconds: number, jump = false) => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      const intent = { right: 0, forward: 1, yaw, run: true, jump };
      walker.update(1 / 30, intent);
    }
  };

  // From the pavement, straight at the drop and then slantwise, running and jumping.
  for (let s = 4; s < 30; s += 2.5) {
    for (const jump of [false, true]) {
      for (const turn of [Math.PI / 2, Math.PI / 4]) {
        assert.ok(walker.place(...spot(s, -4.5)));
        const street = walker.y;
        walk(down - turn, 1, jump);
        assert.ok(outOf() < 0, `fell in at ${s} m, jump ${jump}`);
        assert.ok(walker.y > street - 0.5);
      }
    }
  }

  // In from 1st Avenue, down the ramp, along the foot of the wall, and back.
  for (const out of [0.4, 2.2]) {
    assert.ok(walker.place(...spot(-3, out)));
    const top = walker.y;
    walk(down, 6);
    const reached = (walker.x - ax) * ux + (walker.z - az) * uz;
    assert.ok(reached > 30, `stuck ${reached} m down, ${out} m out`);
    assert.ok(top - walker.y > 3, `only ${top - walker.y} m down`);
    walk(down + Math.PI, 8);
    assert.ok(Math.abs(walker.y - top) < 0.4, "could not walk back up");
  }
});
