import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Intent,
  type Land,
  RADIUS,
  Walker,
} from "../src/movement/walker.ts";
import { Walls } from "../src/movement/walls.ts";
import type { Wall } from "../src/world/part.ts";

const NORTH: Intent = {
  right: 0,
  forward: 1,
  yaw: 0,
  run: true,
  jump: false,
};

function walker(land: Partial<Land> = {}): Walker {
  const one = new Walker({
    groundAt: () => 10,
    surfaceAt: () => null,
    walls: new Walls(),
    seaLevel: 1,
    limits: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
    ...land,
  });
  one.place(0, 0);
  return one;
}

const wallAcross = (z: number, top: number): Walls => {
  const wall: Wall = { x1: -5, z1: z, x2: 5, z2: z, bottom: 0, top };
  return new Walls([wall]);
};

test("runs north at about 6 metres a second", () => {
  const one = walker();
  one.update(2, NORTH);
  assert.ok(one.z < -11 && one.z > -12.4, `${one.z}`);
});

test("stops at a wall and steps over a kerb", () => {
  const stopped = walker({ walls: wallAcross(-3, 20) });
  stopped.update(2, NORTH);
  assert.ok(Math.abs(stopped.z - (-3 + RADIUS)) < 0.01, `${stopped.z}`);

  const stepped = walker({ walls: wallAcross(-3, 10.3) });
  stepped.update(2, NORTH);
  assert.ok(stepped.z < -10);
});

test("climbs stairs and stands on a deck, but not onto a high one", () => {
  // Steps of 0.3 m every half metre, up to a deck.
  const stairs = walker({
    surfaceAt: (_x, z, maxY) => {
      if (z > -2) return null;
      const height = 10 + Math.min(Math.ceil((-2 - z) / 0.5), 8) * 0.3;
      return height <= maxY ? height : null;
    },
  });
  stairs.update(3, NORTH);
  assert.ok(Math.abs(stairs.y - 12.4) < 1e-6, `${stairs.y}`);

  const under = walker({
    surfaceAt: (_x, _z, maxY) => (maxY >= 13 ? 13 : null),
  });
  under.update(1, NORTH);
  assert.equal(under.y, 10);
});

test("does not climb a bank of earth or walk into deep water", () => {
  const bank = walker({ groundAt: (_x, z) => 10 + Math.max(-2 - z, 0) * 3 });
  bank.update(3, NORTH);
  assert.ok(bank.y < 10.6, `${bank.y}`);

  const shore = walker({ groundAt: (_x, z) => (z < -4 ? 0 : 2) });
  shore.update(3, NORTH);
  assert.ok(shore.z >= -4 && shore.y === 2, `${shore.z} ${shore.y}`);

  // Neither jumping nor creeping gets up it either.
  for (const intent of [
    { ...NORTH, jump: true },
    { ...NORTH, run: false, forward: 0.02 },
  ]) {
    const one = walker({ groundAt: (_x, z) => 10 + Math.max(-2 - z, 0) * 3 });
    one.place(0, -2);
    for (let i = 0; i < 600; i++) one.update(1 / 60, intent);
    assert.ok(one.z > -2.2, `${one.z}`);
  }

  // A link into the bay is refused, unless something is built there.
  const bay = walker({ groundAt: (_x, z) => (z < -4 ? 0 : 2) });
  assert.equal(bay.place(0, -10), false);
  assert.deepEqual([bay.z, bay.y], [0, 2]);
  const pier = walker({
    groundAt: (_x, z) => (z < -4 ? 0 : 2),
    surfaceAt: (_x, z, maxY) => (z < -4 && maxY >= 3 ? 3 : null),
  });
  assert.equal(pier.place(0, -10), true);
  assert.equal(pier.y, 3);

  // Paving laid over the same bank does not make it climbable.
  const ground = (_x: number, z: number) => 10 + Math.max(-2 - z, 0) * 3;
  const paved = walker({
    groundAt: ground,
    surfaceAt: (x, z) => ground(x, z) + 0.18,
  });
  paved.update(3, NORTH);
  assert.ok(paved.z < -1 && paved.y < 10.8, `${paved.z} ${paved.y}`);
});

test("jumps about a metre and lands, and never sinks into a hill", () => {
  const one = walker();
  let top = 0;
  for (let i = 0; i < 60; i++) {
    one.update(1 / 60, { ...NORTH, forward: 0, jump: i === 0 });
    top = Math.max(top, one.y);
  }
  assert.ok(top > 10.8 && top < 11.1, `${top}`);
  assert.equal(one.y, 10);

  const hill = (_x: number, z: number) => 10 - z * 0.17;
  const up = walker({ groundAt: hill });
  up.update(3, { ...NORTH, jump: true });
  assert.ok(up.y >= hill(up.x, up.z) - 1e-9);
});
