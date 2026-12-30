import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Vector3 } from "three";
import { CITY } from "../src/city.ts";
import { stanceFromHash } from "../src/movement/link.ts";
import { Walker } from "../src/movement/walker.ts";
import { Walls } from "../src/movement/walls.ts";
import { toLocal } from "../src/projection.ts";
import { type BuildingRecord, buildBuildings } from "../src/world/buildings.ts";
import { type GroundMeta, readGround } from "../src/world/height-grid.ts";
import { loadMarketSign, SIGN } from "../src/world/market-sign.ts";
import { buildStreets } from "../src/world/streets.ts";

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

function readGroundHeights() {
  const meta: GroundMeta = JSON.parse(
    readFileSync("public/data/ground.json", "utf8"),
  );
  const file = readFileSync("public/data/ground.bin");
  return readGround(meta, new Uint8Array(file).buffer).heightAt;
}

/** Ids of the baked buildings that cover a spot. */
function covering(x: number, z: number): number[] {
  return baked.flatMap((b) => {
    // Even-odd over every ring, so a spot in a courtyard counts as outside.
    let inside = false;
    for (const ring of b.rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const j = (i + 2) % ring.length;
        const ax = (ring[i] ?? 0) / 10;
        const az = (ring[i + 1] ?? 0) / 10;
        const bx = (ring[j] ?? 0) / 10;
        const bz = (ring[j + 1] ?? 0) / 10;
        if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) {
          inside = !inside;
        }
      }
    }
    return inside ? [b.id] : [];
  });
}

test("the start point is not inside a building", () => {
  const { x, z } = toLocal(CITY.start.lat, CITY.start.lon);
  assert.deepEqual(covering(x, z), []);
});

test("nothing stands between the start and the market sign", () => {
  const from = toLocal(CITY.start.lat, CITY.start.lon);
  const away = Math.hypot(from.x - SIGN.x, from.z - SIGN.z);
  // The last 20 m are under the roof that the sign stands on.
  for (let d = away; d >= 20; d--) {
    const x = SIGN.x + ((from.x - SIGN.x) * d) / away;
    const z = SIGN.z + ((from.z - SIGN.z) * d) / away;
    assert.deepEqual(covering(x, z), [], `${x}, ${z}`);
  }
});

test("holding forward at the start walks 25 m without meeting a wall", async () => {
  const groundAt = readGroundHeights();
  const streets = buildStreets(
    JSON.parse(readFileSync("public/data/streets.json", "utf8")),
    groundAt,
  );
  const sign = await loadMarketSign({ dataUrl: "data/", groundAt });
  const walker = new Walker({
    groundAt,
    surfaceAt: (x, z, maxY) => streets.surfaceAt?.(x, z, maxY) ?? null,
    walls: new Walls([
      ...buildBuildings(baked, groundAt).walls,
      ...(sign.walls ?? []),
    ]),
    seaLevel: 0,
    limits: CITY.limits,
  });
  const { x, z, yaw } = stanceFromHash("");
  assert.ok(walker.place(x, z));
  // 13 s at 2 m/s.
  walker.update(13, { right: 0, forward: 1, yaw, run: false, jump: false });
  const dx = walker.x - x;
  const dz = walker.z - z;
  const ahead = dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const aside = dx * Math.cos(yaw) + dz * Math.sin(yaw);
  assert.ok(ahead > 25, `${ahead}`);
  assert.ok(Math.abs(aside) < 0.1, `pushed ${aside} m aside`);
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

/** The square without its courtyard, as one of several blocks of the same outline. */
const block = (east: number): BuildingRecord => ({
  ...square,
  rings: [
    [0, 0, 200, 0, 200, 200, 0, 200].map((v, i) =>
      i % 2 === 0 ? v + east * 10 : v,
    ),
  ],
});

test("blocks of one outline differ in colour, the same way on every visit", () => {
  const blocks = Array.from({ length: 12 }, (_, i) => block(i * 40));
  const colours = (): string[] =>
    blocks.map((b) => {
      const { geometry } = buildBuildings([b], () => 10);
      return geometry.getAttribute("color").array.slice(0, 3).join();
    });
  const first = colours();
  assert.ok(new Set(first).size > 3, first.join(" "));
  assert.deepEqual(colours(), first);
});

test("on a slope, shop floors step down while window rows stay level", () => {
  const groundAt = (x: number): number => 10 - x / 5;
  const { geometry, walls } = buildBuildings([block(0)], groundAt);
  assert.equal(walls.length, 4);
  const position = geometry.getAttribute("position");
  const facade = geometry.getAttribute("facade");
  const floors = new Set<string>();
  for (let i = 0; i < position.count; i++) {
    const column = facade.getX(i);
    if (column < 0) continue;
    const y = position.getY(i);
    const floor = y - facade.getY(i);
    // A shop front is never under the ground at either end of its bay.
    assert.ok(floor >= groundAt(position.getX(i)) - 1e-4, `${floor}`);
    // Every wall counts its window rows from the same height.
    assert.ok(Math.abs(y - facade.getW(i) - square.ground) < 1e-4);
    floors.add(floor.toFixed(2));
  }
  assert.ok(floors.size > 3, "one floor for a wall that drops 4 m");
});

test("windows come in whole bays, and a narrow wall has none", () => {
  // 20 m by 1.5 m.
  const thin = { ...square, rings: [[0, 0, 200, 0, 200, 15, 0, 15]] };
  const { geometry } = buildBuildings([thin], () => 10);
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const facade = geometry.getAttribute("facade");
  for (let i = 0; i < position.count; i++) {
    if (normal.getY(i) === 1) continue;
    const column = facade.getX(i);
    if (normal.getX(i) !== 0) assert.equal(column, -1, "windows on a sliver");
    // Level ground: the wall is one quad, so its ends fall between bays.
    else assert.ok(Number.isInteger(column) && column >= 0 && column <= 7);
  }
});
