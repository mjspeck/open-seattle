import assert from "node:assert/strict";
import { test } from "node:test";
import { CITY } from "../src/city.ts";
import { parseAt } from "../src/geo.ts";
import { hashFromStance, stanceFromHash } from "../src/movement/link.ts";

test("a link reads back within a metre and a degree", () => {
  const stance = { x: -120.4, z: 88.9, yaw: 2 };
  const back = stanceFromHash(hashFromStance(stance));
  assert.ok(Math.hypot(back.x - stance.x, back.z - stance.z) < 1);
  assert.ok(Math.abs(back.yaw - stance.yaw) < Math.PI / 180);
});

test("a link's heading is true, and the game's is against grid north", () => {
  const facingTrueNorth = stanceFromHash("#at=47.60825,-122.3415,0");
  assert.ok(Math.abs((facingTrueNorth.yaw * 180) / Math.PI - 1.12) < 0.01);
  assert.equal(parseAt(hashFromStance(facingTrueNorth))?.heading, 0);
});

test("a link outside the map, or a bad one, opens at the start", () => {
  const start = stanceFromHash("");
  assert.deepEqual(stanceFromHash("#at=38.8977,-77.0365,90"), start);
  assert.equal(parseAt(hashFromStance(start))?.heading, CITY.start.heading);
});

test("a link to the edge of the map stays there", () => {
  const { minX, maxX, minZ, maxZ } = CITY.limits;
  for (const [x, z] of [
    [minX, 0],
    [maxX, 0],
    [0, minZ],
    [0, maxZ],
  ] as const) {
    const back = stanceFromHash(hashFromStance({ x, z, yaw: 2 }));
    assert.ok(Math.hypot(back.x - x, back.z - z) < 1, `${x},${z}`);
  }
});

test("a drone link keeps its height, tilt and heading, and an old link stays on foot", () => {
  const stance = {
    x: -120.4,
    z: 88.9,
    yaw: 2,
    drone: { height: 112.3, pitch: -Math.PI / 2 },
  };
  const back = stanceFromHash(hashFromStance(stance));
  assert.ok(Math.hypot(back.x - stance.x, back.z - stance.z) < 1);
  assert.ok(Math.abs(back.yaw - stance.yaw) < Math.PI / 180);
  assert.deepEqual(back.drone, stance.drone);
  assert.equal(stanceFromHash("#at=47.60825,-122.3415,90").drone, undefined);
  assert.equal(
    stanceFromHash("#at=38.8977,-77.0365,90&drone=100,0").drone,
    undefined,
  );
});
