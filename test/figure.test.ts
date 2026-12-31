import assert from "node:assert/strict";
import { test } from "node:test";
import { type Object3D, type SkinnedMesh, Vector3 } from "three";
import { createFigure, strideAt } from "../src/movement/figure.ts";
import { type Land, Walker } from "../src/movement/walker.ts";
import { Walls } from "../src/movement/walls.ts";

const FRAME = 1 / 60;

/** A figure on a walker that a test moves by hand, northwards being +z here. */
function person(groundAt: Land["groundAt"] = () => 0) {
  const walker = new Walker({
    groundAt,
    surfaceAt: () => null,
    walls: new Walls(),
    seaLevel: -10,
    limits: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
  });
  walker.place(0, 0);
  const figure = createFigure(walker);
  const body = figure.object.getObjectByName("body") as SkinnedMesh;
  const step = (speed = 0) => {
    walker.z += speed * FRAME;
    walker.y = groundAt(walker.x, walker.z);
    figure.update(FRAME, Math.PI);
    figure.object.updateMatrixWorld(true);
  };
  const joint = (name: string): Vector3 =>
    (body.getObjectByName(name) as Object3D).getWorldPosition(new Vector3());
  /** The lowest and highest points of the posed mesh, under each side of the body. */
  const extent = (side = 0) => {
    const at = new Vector3();
    const position = body.geometry.getAttribute("position");
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < position.count; i++) {
      if (position.getX(i) * side < 0) continue;
      body.getVertexPosition(i, at);
      body.localToWorld(at);
      low = Math.min(low, at.y);
      high = Math.max(high, at.y);
    }
    return { low, high };
  };
  return { walker, figure, body, step, joint, extent };
}

test("stands about 1.74 m tall with both soles on the ground", () => {
  const one = person(() => 12);
  one.step();
  for (const side of [1, -1]) {
    assert.ok(Math.abs(one.extent(side).low - 12) < 0.012);
  }
  assert.ok(Math.abs(one.extent().high - 13.74) < 0.03, `${one.extent().high}`);
  const triangles = (one.body.geometry.index?.count ?? 0) / 3;
  assert.ok(triangles < 6000, `${triangles}`);
});

test("stands with a foot on each level where the ground differs", () => {
  // A step of 17 cm under the left foot, which is at +x when facing +z.
  const one = person((x) => (x > 0 ? 0.17 : 0));
  for (let i = 0; i < 90; i++) one.step();
  assert.ok(Math.abs(one.extent(1).low - 0.17) < 0.02, `${one.extent(1).low}`);
  assert.ok(Math.abs(one.extent(-1).low) < 0.02, `${one.extent(-1).low}`);
});

for (const [gait, speed] of [
  ["walking", 2],
  ["running", 6.2],
] as const) {
  test(`keeps a planted foot still while ${gait}`, () => {
    const one = person();
    for (let i = 0; i < 120; i++) one.step(speed);
    const frames: Vector3[] = [];
    for (let i = 0; i < 180; i++) {
      one.step(speed);
      frames.push(one.joint("footL"));
    }
    // A flat foot keeps its ankle at one height and in one place while the body moves over it.
    let flat = 0;
    let slid = 0;
    for (let i = 1; i < frames.length; i++) {
      const was = frames[i - 1] as Vector3;
      const is = frames[i] as Vector3;
      if (Math.abs(is.y - 0.085) > 1e-3 || Math.abs(was.y - 0.085) > 1e-3) {
        continue;
      }
      flat++;
      slid = Math.max(slid, Math.abs(is.z - was.z));
    }
    assert.ok(flat > 8, `${flat} flat frames`);
    assert.ok(slid < 0.004, `slid ${slid} m in a frame`);
  });

  test(`takes one step a foot for each stride while ${gait}`, () => {
    const one = person();
    for (let i = 0; i < 120; i++) one.step(speed);
    const from = one.walker.z;
    let cycles = 0;
    let ahead = true;
    let first = 0;
    let last = 0;
    for (let i = 0; i < 600; i++) {
      one.step(speed);
      const now = one.joint("footL").z > one.walker.z;
      if (now && !ahead) {
        if (cycles === 0) first = one.walker.z - from;
        else last = one.walker.z - from;
        cycles++;
      }
      ahead = now;
    }
    const measured = (last - first) / (cycles - 1);
    assert.ok(Math.abs(measured - strideAt(speed)) < 0.06, `${measured}`);
  });
}

test("turns to face the way it goes", () => {
  const one = person();
  one.step();
  for (let i = 0; i < 60; i++) one.step(-2);
  const nose = one.body.getWorldDirection(new Vector3());
  assert.ok(nose.z < -0.99, `${nose.z}`);
});

test("tucks its feet up in a jump and stands on the ground again after it", () => {
  const one = person();
  one.step();
  one.walker.grounded = false;
  let ankles = 0;
  for (let t = FRAME; t < 0.32; t += FRAME) {
    one.walker.y = 6.1 * t - 9.5 * t * t;
    one.figure.update(FRAME, Math.PI);
    one.figure.object.updateMatrixWorld(true);
    ankles =
      Math.min(one.joint("footL").y, one.joint("footR").y) - one.walker.y;
  }
  // Standing, an ankle is 0.085 m up.
  assert.ok(ankles > 0.16, `${ankles}`);
  one.walker.grounded = true;
  for (let i = 0; i < 90; i++) one.step();
  assert.ok(Math.abs(one.extent().low) < 0.012, `${one.extent().low}`);
});

test("rests both soles along a slope", () => {
  // Climbing 1 in 4 northwards.
  const one = person((_x, z) => z / 4);
  for (let i = 0; i < 90; i++) one.step();
  for (const side of [1, -1]) {
    const gap = one.joint(side > 0 ? "footL" : "footR");
    const above = gap.y - gap.z / 4;
    assert.ok(Math.abs(above - 0.085) < 0.02, `${above}`);
  }
});
