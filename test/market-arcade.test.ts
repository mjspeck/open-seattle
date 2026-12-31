import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Mesh } from "three";
import { CITY } from "../src/city.ts";
import { type Intent, Walker } from "../src/movement/walker.ts";
import { Walls } from "../src/movement/walls.ts";
import { type BuildingRecord, buildBuildings } from "../src/world/buildings.ts";
import { type GroundMeta, readGround } from "../src/world/height-grid.ts";
import {
  at,
  DEPTH,
  END,
  floorProfile,
  HALL,
  loadMarketArcade,
} from "../src/world/market-arcade.ts";
import { loadMarketSign } from "../src/world/market-sign.ts";
import { buildStreets } from "../src/world/streets.ts";

const meta: GroundMeta = JSON.parse(
  readFileSync("public/data/ground.json", "utf8"),
);
const groundAt = readGround(
  meta,
  new Uint8Array(readFileSync("public/data/ground.bin")).buffer,
).heightAt;
const baked: BuildingRecord[] = JSON.parse(
  readFileSync("public/data/buildings.json", "utf8"),
).buildings;
const floor = floorProfile(groundAt);
const context = { dataUrl: "data/", groundAt };

async function game(): Promise<Walker> {
  const parts = [
    buildStreets(
      JSON.parse(readFileSync("public/data/streets.json", "utf8")),
      groundAt,
    ),
    { walls: buildBuildings(baked, groundAt).walls },
    await loadMarketArcade(context),
    await loadMarketSign(context),
  ];
  return new Walker({
    groundAt,
    surfaceAt(x, z, maxY) {
      let highest: number | null = null;
      for (const part of parts) {
        const y =
          "surfaceAt" in part ? (part.surfaceAt?.(x, z, maxY) ?? null) : null;
        if (y !== null && (highest === null || y > highest)) highest = y;
      }
      return highest;
    },
    walls: new Walls(parts.flatMap((part) => part.walls ?? [])),
    seaLevel: 0,
    limits: CITY.limits,
  });
}

/** Walks straight at a spot of the arcade's plan and says where the walker got to. */
function walkTo(walker: Walker, s: number, d: number): void {
  const [x, z] = at(s, d);
  const intent: Intent = {
    right: 0,
    forward: 1,
    yaw: Math.atan2(x - walker.x, walker.z - z),
    run: false,
    jump: false,
  };
  // 2 m/s, and a little for the start.
  walker.update(Math.hypot(x - walker.x, z - walker.z) / 2 + 0.1, intent);
  assert.ok(
    Math.hypot(walker.x - x, walker.z - z) < 0.5,
    `stopped at ${walker.x}, ${walker.z} on the way to s ${s}, d ${d}`,
  );
}

test("the walker goes from Pike Place into the arcade and along all of it", async () => {
  const walker = await game();
  assert.ok(walker.place(...at(30, -4)));
  walkTo(walker, 30, 2);
  for (let s = 35; s < END - 1; s += 5) {
    walkTo(walker, s, 2.6);
    assert.ok(Math.abs(walker.y - floor(s)) < 0.3, `s ${s}: y ${walker.y}`);
  }
  walkTo(walker, END - 1.5, 2.6);
  for (let s = 115; s > 14; s -= 5) walkTo(walker, s, 2.6);
  walkTo(walker, 8, 4.5);
  assert.ok(Math.abs(walker.y - floor(HALL)) < 0.3, `hall: y ${walker.y}`);
});

test("the back of the arcade and its far end hold", async () => {
  const walker = await game();
  for (const [s, d, toS, toD] of [
    [40, 2, 40, DEPTH + 6],
    [90, 2, 90, DEPTH + 6],
    [END - 4, 2.6, END + 6, 2.6],
  ] as const) {
    assert.ok(walker.place(...at(30, 2)));
    walker.y = floor(s);
    [walker.x, walker.z] = at(s, d);
    const [x, z] = at(toS, toD);
    walker.update(8, {
      right: 0,
      forward: 1,
      yaw: Math.atan2(x - walker.x, walker.z - z),
      run: false,
      jump: false,
    });
    assert.ok(Math.abs(walker.y - floor(s)) < 0.5, `fell to ${walker.y}`);
    const [bx, bz] = at(toS, toD);
    assert.ok(Math.hypot(walker.x - bx, walker.z - bz) > 4, "went through");
  }
});

test("no block of the City's stands above the arcade floor", () => {
  const { walls } = buildBuildings(baked, groundAt);
  for (let s = HALL + 1; s < END - 1; s += 3) {
    for (const d of [1, 3, 5]) {
      const [x, z] = at(s, d);
      const near = walls.filter(
        (w) =>
          Math.hypot((w.x1 + w.x2) / 2 - x, (w.z1 + w.z2) / 2 - z) < 1.5 &&
          w.top > floor(s) + 0.05,
      );
      assert.deepEqual(near, [], `s ${s}, d ${d}`);
    }
  }
});

test("it is drawn in few calls and stays within 120,000 triangles", async () => {
  let calls = 0;
  let triangles = 0;
  (await loadMarketArcade(context)).object.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    calls++;
    const { geometry } = node;
    const corners = geometry.index ?? geometry.getAttribute("position");
    const copies = "count" in node ? (node.count as number) : 1;
    triangles += (corners.count / 3) * copies;
  });
  assert.ok(calls < 6, `${calls} calls`);
  assert.ok(triangles < 120000, `${triangles}`);
});
