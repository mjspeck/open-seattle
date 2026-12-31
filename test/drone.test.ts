import assert from "node:assert/strict";
import { test } from "node:test";
import { CITY } from "../src/city.ts";
import { CEILING, CLEARANCE, Drone } from "../src/movement/drone.ts";
import { landWalker } from "../src/movement/landing.ts";
import { type Land, Walker } from "../src/movement/walker.ts";
import { Walls } from "../src/movement/walls.ts";
import type { Wall } from "../src/world/part.ts";

const LEVEL = { right: 0, forward: 0, lift: 0, yaw: 0, run: false };

const flat = (land: Partial<Land> = {}): Land => ({
  groundAt: () => 10,
  surfaceAt: () => null,
  walls: new Walls(),
  seaLevel: 1,
  limits: CITY.limits,
  ...land,
});

/** The walls of a square building around (0, 0), or of a courtyard wall. */
const box = (half: number): Walls => {
  const corners = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ] as const;
  return new Walls(
    corners.map(([x1, z1], i): Wall => {
      const [x2, z2] = corners[(i + 1) % 4] as readonly [number, number];
      return { x1, z1, x2, z2, bottom: 9, top: 30 };
    }),
  );
};

test("stays between what is under it and the height limit", () => {
  const drone = new Drone(flat());
  drone.start(0, 50, 0);
  drone.update(30, { ...LEVEL, lift: -1 });
  assert.equal(drone.y, 10 + CLEARANCE);
  drone.update(60, { ...LEVEL, lift: 1, run: true });
  assert.equal(drone.y, 1 + CEILING);

  const bay = new Drone(flat({ groundAt: () => -20 }));
  bay.start(0, -50, 0);
  assert.equal(bay.y, 1 + CLEARANCE);

  const deck = new Drone(
    flat({ surfaceAt: (_x, _z, maxY) => (maxY >= 25 ? 25 : null) }),
  );
  deck.start(0, 60, 0);
  deck.update(30, { ...LEVEL, lift: -1 });
  assert.equal(deck.y, 25 + CLEARANCE);

  const hill = new Drone(flat({ groundAt: (_x, z) => 10 - z }));
  hill.start(0, 12, 0);
  hill.update(2, { ...LEVEL, forward: 1 });
  assert.ok(hill.z < -10 && hill.y >= 10 - hill.z + CLEARANCE);
});

test("crosses the map in about 10 seconds, stays inside it, and stops smoothly", () => {
  const { minX, maxX } = CITY.limits;
  const drone = new Drone(flat());
  drone.start(minX, 100, 0);
  const east = { ...LEVEL, forward: 1, yaw: Math.PI / 2, run: true };
  drone.update(8, east);
  assert.ok(drone.x < maxX, `${drone.x}`);
  drone.update(2, east);
  assert.equal(drone.x, maxX);

  drone.start(0, 100, 0);
  drone.update(2, east);
  const at = drone.x;
  drone.update(0.1, { ...east, forward: 0 });
  assert.ok(drone.x > at, "coasts");
  drone.update(3, { ...east, forward: 0 });
  const still = drone.x;
  drone.update(1, { ...east, forward: 0 });
  assert.ok(Math.abs(drone.x - still) < 0.01 && drone.y === 100);
});

const START = { x: 100, z: 100 };

function landed(land: Land, x: number, z: number): Walker {
  const walker = new Walker(land);
  landWalker(walker, land.walls, { x, y: 80, z }, START);
  return walker;
}

test("lands straight down on open ground, and on a deck under it", () => {
  const open = landed(flat(), 3.3, -7.6);
  assert.deepEqual([open.x, open.y, open.z], [3.3, 10, -7.6]);

  // A deck reached by a ramp from the east.
  const deck = flat({
    surfaceAt: (x, z, maxY) => {
      if (Math.abs(z) > 3 || x < -5 || x > 40) return null;
      const height = x < 5 ? 14 : 14 - ((x - 5) / 35) * 4;
      return height <= maxY ? height : null;
    },
  });
  const up = landed(deck, 0, 0);
  assert.deepEqual([up.x, up.y, up.z], [0, 14, 0]);
});

test("over a building or a courtyard, lands just outside, and can walk away", () => {
  for (const half of [4, 15]) {
    const walker = landed(flat({ walls: box(half) }), 1, 2);
    const out = Math.max(Math.abs(walker.x), Math.abs(walker.z));
    assert.ok(out > half && out < half + 3, `${walker.x},${walker.z}`);
  }
});

test("over deep water, lands on the shore, or on a pier that is there", () => {
  const groundAt = (x: number) => (x < 0 ? -10 : 2);
  const shore = landed(flat({ groundAt }), -30, 0);
  assert.ok(shore.x >= -1 && shore.x < 4 && shore.y === 2, `${shore.x}`);

  const pier = flat({
    groundAt,
    surfaceAt: (x, z, maxY) =>
      x < 1 && x > -40 && Math.abs(z) < 4 && maxY >= 2 ? 2 : null,
  });
  const out = landed(pier, -30, 0);
  assert.deepEqual([out.x, out.y], [-30, 2]);
});
