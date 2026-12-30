import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Vector3 } from "three";
import { type BuildingRecord, buildBuildings } from "../src/world/buildings.ts";

const baked: BuildingRecord[] = JSON.parse(
  readFileSync("public/data/buildings.json", "utf8"),
).buildings;

test("every baked building has a sensible height and no floating base", () => {
  assert.ok(new Set(baked.map((b) => b.id)).size > 150);
  for (const b of baked) {
    const height = b.top - b.ground;
    assert.ok(height >= 2 && height < 300, `${b.id}: height ${height}`);
    assert.ok(b.base < b.ground, `${b.id}: base above the ground`);
    assert.ok(b.rings.every((ring) => ring.length >= 6));
    if (b.estimated !== undefined) assert.ok(b.estimated.length > 10);
  }
});

// A 20 m square with a 4 m courtyard, wound as the pipeline winds it.
const square: BuildingRecord = {
  id: 1,
  base: 9.5,
  ground: 10,
  top: 22,
  rings: [
    [0, 0, 200, 0, 200, 200, 0, 200],
    [80, 80, 80, 120, 120, 120, 120, 80],
  ],
};

test("walls face outwards, roofs face up and the courtyard stays open", () => {
  const { geometry, walls } = buildBuildings([square], () => 10);
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  let roofArea = 0;
  for (let i = 0; i < position.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) =>
      new Vector3().fromBufferAttribute(position, i + k),
    ) as [Vector3, Vector3, Vector3];
    const face = b.clone().sub(a).cross(c.clone().sub(a));
    const stored = new Vector3().fromBufferAttribute(normal, i);
    assert.ok(face.dot(stored) > 0, "winding disagrees with the normal");
    if (stored.y === 1) roofArea += face.length() / 2;
    else {
      // A step along the normal from an outer wall leaves the square.
      const out = a.clone().add(b).add(c).divideScalar(3).add(stored);
      const inCourt = out.x > 8 && out.x < 12 && out.z > 8 && out.z < 12;
      const outside = out.x < 0 || out.x > 20 || out.z < 0 || out.z > 20;
      assert.ok(inCourt || outside, "a wall faces into the building");
    }
  }
  assert.ok(Math.abs(roofArea - (400 - 16)) < 0.01);
  assert.equal(walls.length, 8);
  assert.ok(walls.every((w) => w.bottom === 9.5 && w.top === 22));
});

test("walls reach down when the game's ground is lower than the lidar's", () => {
  const { walls } = buildBuildings([square], (x) => (x > 10 ? 6 : 10));
  assert.ok(walls.every((w) => w.bottom === 5.5));
});
