import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { CITY } from "../src/city.ts";
import {
  covers,
  footprints,
  roofAt,
  waterPolygons,
} from "../src/map/features.ts";
import { arriveOnFoot, goInDrone, goOnFoot } from "../src/map/go.ts";
import { streetName } from "../src/map/names.ts";
import {
  clampView,
  type MapView,
  pan,
  toScreen,
  toWorld,
  zoomAt,
} from "../src/map/view.ts";
import { CLEARANCE, Drone } from "../src/movement/drone.ts";
import { hashFromStance, stanceFromHash } from "../src/movement/link.ts";
import {
  HEIGHT,
  type Land,
  RADIUS,
  STEP,
  Walker,
} from "../src/movement/walker.ts";
import { Walls } from "../src/movement/walls.ts";
import { type BuildingRecord, buildBuildings } from "../src/world/buildings.ts";
import { buildGreatWheel, WHEEL } from "../src/world/great-wheel.ts";
import { type GroundMeta, readGround } from "../src/world/height-grid.ts";
import { loadMarketArcade } from "../src/world/market-arcade.ts";
import { loadMarketSign, SIGN } from "../src/world/market-sign.ts";
import type { WorldPart } from "../src/world/part.ts";
import { buildStreets, type StreetData } from "../src/world/streets.ts";

const meta: GroundMeta = JSON.parse(
  readFileSync("public/data/ground.json", "utf8"),
);
const { heightAt, seaLevel } = readGround(
  meta,
  new Uint8Array(readFileSync("public/data/ground.bin")).buffer,
);
const baked: BuildingRecord[] = JSON.parse(
  readFileSync("public/data/buildings.json", "utf8"),
).buildings;
const streets: StreetData = JSON.parse(
  readFileSync("public/data/streets.json", "utf8"),
);
const buildings = footprints(baked);
const { limits } = CITY;

let walls: Walls;
let land: Land;
before(async () => {
  const context = { dataUrl: "data/", groundAt: heightAt };
  const parts: Partial<WorldPart>[] = [
    buildStreets(streets, heightAt),
    { walls: buildBuildings(baked, heightAt).walls },
    await loadMarketArcade(context),
    await loadMarketSign(context),
    buildGreatWheel(heightAt),
  ];
  walls = new Walls(parts.flatMap((part) => part.walls ?? []));
  land = {
    groundAt: heightAt,
    surfaceAt(x, z, maxY) {
      let highest: number | null = null;
      for (const part of parts) {
        const y = part.surfaceAt?.(x, z, maxY) ?? null;
        if (y !== null && (highest === null || y > highest)) highest = y;
      }
      return highest;
    },
    walls,
    seaLevel,
    limits,
  };
});

test("a spot on the full map and a spot in the world are the same at any zoom and pan", () => {
  for (const scale of [0.4, 1, 3.7, 8]) {
    for (const [cx, cz] of [
      [0, 0],
      [-400, 440],
      [123.4, -321],
    ] as const) {
      const view: MapView = { x: cx, z: cz, scale, width: 390, height: 844 };
      assert.deepEqual(toScreen(view, cx, cz), [195, 422]);
      for (const [x, z] of [
        [0, 0],
        [63.5, -31.3],
        [400, -440],
      ] as const) {
        const [bx, bz] = toWorld(view, toScreen(view, x, z));
        assert.ok(Math.hypot(bx - x, bz - z) < 1e-9);
      }
    }
  }
});

test("zooming holds the spot under the pointer, and dragging moves the map with the pointer", () => {
  const view: MapView = { x: 10, z: -20, scale: 2, width: 1000, height: 700 };
  const spot = toWorld(view, [700, 100]);
  zoomAt(view, [700, 100], 1.7, limits);
  const after = toScreen(view, ...spot);
  assert.ok(Math.hypot(after[0] - 700, after[1] - 100) < 1e-9);
  const before = toScreen(view, ...spot);
  pan(view, 30, -40, limits);
  const moved = toScreen(view, ...spot);
  assert.ok(Math.abs(moved[0] - before[0] - 30) < 1e-9);
  assert.ok(Math.abs(moved[1] - before[1] + 40) < 1e-9);
});

test("the map cannot be zoomed or dragged away from the walkable area", () => {
  const view = clampView(
    { x: 9999, z: -9999, scale: 1e-6, width: 800, height: 800 },
    limits,
  );
  assert.equal(view.x, limits.maxX);
  assert.equal(view.z, limits.minZ);
  assert.ok((limits.maxZ - limits.minZ) * view.scale <= view.height);
  zoomAt(view, [0, 0], 1e9, limits);
  assert.equal(view.scale, 8);
});

test("the water drawn is the ground under the sea, and dry land is not", () => {
  const water = waterPolygons(heightAt, seaLevel, limits, 2);
  const wet = (x: number, z: number): boolean =>
    water.some((ring) =>
      covers(
        {
          rings: [ring],
          top: 0,
          bounds: { minX: -1e9, maxX: 1e9, minZ: -1e9, maxZ: 1e9 },
        },
        x,
        z,
      ),
    );
  for (let x = -399; x < 400; x += 37) {
    for (let z = -439; z < 440; z += 41) {
      const depth = seaLevel - heightAt(x, z);
      if (Math.abs(depth) < 0.3) continue;
      assert.equal(wet(x, z), depth > 0, `${x}, ${z}: depth ${depth}`);
    }
  }
});

/** A spot nobody should be put: in a building, in the bay, off the map. */
function assertSafe(walker: Walker, label: string): void {
  const { x, y, z } = walker;
  assert.ok(
    x >= limits.minX &&
      x <= limits.maxX &&
      z >= limits.minZ &&
      z <= limits.maxZ,
    `${label}: off the map`,
  );
  assert.ok(y >= seaLevel, `${label}: in the bay at ${y}`);
  assert.ok(roofAt(buildings, x, z) <= y + STEP, `${label}: inside a building`);
  const clear = walls.push(x, z, RADIUS, y + STEP, y + HEIGHT);
  assert.ok(clear.x === x && clear.z === z, `${label}: in a wall`);
  // And the link written there brings the visitor back to it.
  const there = stanceFromHash(hashFromStance({ x, z, yaw: 1 }));
  const again = new Walker(walker.land);
  assert.ok(
    again.place(there.x, there.z, Number.POSITIVE_INFINITY),
    `${label}: the link lands in deep water`,
  );
  assert.ok(
    Math.hypot(again.x - x, again.z - z) < 0.15 && Math.abs(again.y - y) < STEP,
    `${label}: the link stands at ${again.y}, not ${y}`,
  );
}

const onMap = ({ bounds: q }: (typeof buildings)[number]): boolean =>
  q.minX > limits.minX &&
  q.maxX < limits.maxX &&
  q.minZ > limits.minZ &&
  q.maxZ < limits.maxZ;

test("Go here on foot always gives a safe place", () => {
  const walker = new Walker(land);
  const go = (x: number, z: number): void =>
    goOnFoot(walker, walls, buildings, x, z);
  // All over the map and past its edge.
  for (let x = -480; x <= 480; x += 80) {
    for (let z = -520; z <= 520; z += 88) {
      go(x, z);
      assertSafe(walker, `${x}, ${z}`);
    }
  }
  for (const [x, z] of [
    [-5000, 0],
    [5000, 5000],
    [0, -1e7],
  ] as const) {
    go(x, z);
    assertSafe(walker, `far off at ${x}, ${z}`);
  }
});

test("Go here lands close to a good spot, and near a bad one", () => {
  const walker = new Walker(land);
  const go = (x: number, z: number): number => {
    goOnFoot(walker, walls, buildings, x, z);
    assertSafe(walker, `${x}, ${z}`);
    return Math.hypot(walker.x - x, walker.z - z);
  };
  // Open cobbles by the sign.
  assert.ok(go(68, -47) < 0.01);
  // The middle of the biggest roof on the map: out of it, not across the map.
  const big = buildings.filter(onMap).reduce((a, b) => {
    const size = ({ bounds: q }: typeof a) =>
      (q.maxX - q.minX) * (q.maxZ - q.minZ);
    return size(b) > size(a) &&
      covers(
        b,
        (b.bounds.minX + b.bounds.maxX) / 2,
        (b.bounds.minZ + b.bounds.maxZ) / 2,
      )
      ? b
      : a;
  });
  const x = (big.bounds.minX + big.bounds.maxX) / 2;
  const z = (big.bounds.minZ + big.bounds.maxZ) / 2;
  const away = go(x, z);
  assert.ok(away > 0 && away < 120, `${away}`);
  // Open water, and the deck of the Great Wheel out over it.
  assert.ok(heightAt(-390, 0) < seaLevel - 0.3);
  go(-390, 0);
  assert.ok(go(-90, 240) < 0.01);
  assert.ok(Math.abs(walker.y - WHEEL.deck) < 0.1, `${walker.y}`);
});

test("Go here in the drone keeps its height, or clears the roof", () => {
  const drone = new Drone(land);
  drone.start(0, 120, 0);
  goInDrone(drone, buildings, -300, 100);
  assert.deepEqual([drone.x, drone.y, drone.z], [-300, 120, 100]);

  drone.start(0, 8, 0);
  const tall = buildings
    .filter(onMap)
    .filter((q) =>
      covers(
        q,
        (q.bounds.minX + q.bounds.maxX) / 2,
        (q.bounds.minZ + q.bounds.maxZ) / 2,
      ),
    )
    .reduce((a, b) => (b.top > a.top ? b : a));
  const x = (tall.bounds.minX + tall.bounds.maxX) / 2;
  const z = (tall.bounds.minZ + tall.bounds.maxZ) / 2;
  goInDrone(drone, buildings, x, z);
  assert.ok(drone.y >= roofAt(buildings, x, z) + CLEARANCE, `${drone.y}`);

  goInDrone(drone, buildings, 9999, -9999);
  assert.equal(drone.x, limits.maxX);
  assert.equal(drone.z, limits.minZ);
});

test("the labelled places stand where the game puts them", () => {
  const wheel = CITY.places.find((p) => p.name === "Great Wheel");
  assert.deepEqual([wheel?.x, wheel?.z], [WHEEL.x, WHEEL.z]);
  const market = CITY.places.find((p) => p.name === "Pike Place Market");
  assert.ok(market && Math.hypot(market.x - SIGN.x, market.z - SIGN.z) < 60);
});

test("every baked street has a name people would say", () => {
  const names = new Set(streets.names.map((s) => streetName(s.name)));
  for (const name of [
    "Pike Place",
    "Pike St",
    "1st Ave",
    "Post Alley",
    "Alaskan Way",
    "Lower Pike St",
    "Western Ave",
  ]) {
    assert.ok(names.has(name), name);
  }
  assert.ok(![...names].some((name) => /TUNNEL|Tunnel/.test(name)));
  // 1st Avenue runs from one side of the map to the other: a partial download would leave a gap.
  const avenue = streets.names.find((s) => s.name === "1ST AVE")?.paths ?? [];
  const length = avenue
    .flatMap((path) => path.slice(1).map((b, i) => [path[i], b] as const))
    .reduce(
      (sum, [[ax, az] = [0, 0], [bx, bz]]) =>
        sum + Math.hypot(bx - ax, bz - az),
      0,
    );
  assert.ok(length > 700, `${length}`);
});

test("a link to where nobody can stand arrives on a safe spot nearby", () => {
  const walker = new Walker(land);
  // The middle of the biggest roof on the map, and a spot far out in the bay.
  const size = ({ bounds: b }: (typeof buildings)[number]): number =>
    (b.maxX - b.minX) * (b.maxZ - b.minZ);
  const inside = buildings
    .flatMap((building) => {
      const { minX, maxX, minZ, maxZ } = building.bounds;
      const x = (minX + maxX) / 2;
      const z = (minZ + maxZ) / 2;
      const walkable =
        x > limits.minX &&
        x < limits.maxX &&
        z > limits.minZ &&
        z < limits.maxZ;
      return walkable && covers(building, x, z) ? [{ x, z, building }] : [];
    })
    .sort((a, b) => size(b.building) - size(a.building))[0];
  assert.ok(inside);
  for (const { x, z } of [inside, { x: limits.minX, z: 0 }]) {
    arriveOnFoot(walker, walls, buildings, x, z);
    assert.ok(Math.hypot(walker.x - x, walker.z - z) > 1, `${x},${z}`);
    assert.ok(walker.y >= seaLevel);
    assert.ok(roofAt(buildings, walker.x, walker.z) <= walker.y + STEP);
  }
});

test("a link to shallow water, where one can wade, stays there", () => {
  const walker = new Walker(land);
  const there = stanceFromHash("#at=47.608920,-122.345556,359");
  arriveOnFoot(walker, walls, buildings, there.x, there.z);
  assert.ok(walker.y < seaLevel);
  assert.ok(Math.hypot(walker.x - there.x, walker.z - there.z) <= RADIUS);
});

test("a link copied from the game comes back to the same spot", () => {
  const walker = new Walker(land);
  const start = stanceFromHash("");
  walker.place(start.x, start.z);
  // A fixed wander from the start, which leans on walls, passes under roofs and wades.
  let seed = 1;
  const random = (): number => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const spots: { x: number; z: number }[] = [];
  for (let leg = 0; leg < 300; leg++) {
    const yaw = random() * Math.PI * 2;
    for (let tick = 0; tick < 40; tick++) {
      walker.update(0.05, {
        right: 0,
        forward: 1,
        yaw,
        run: true,
        jump: false,
      });
    }
    spots.push({ x: walker.x, z: walker.z });
  }
  const back = new Walker(land);
  const moved = spots.filter((spot) => {
    const there = stanceFromHash(hashFromStance({ ...spot, yaw: 0 }));
    arriveOnFoot(back, walls, buildings, there.x, there.z);
    return Math.hypot(back.x - spot.x, back.z - spot.z) > 0.5;
  });
  assert.deepEqual(moved, []);
});
