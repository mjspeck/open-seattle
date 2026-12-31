import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Box3, InstancedMesh, Matrix4, Mesh, Raycaster, Vector3 } from "three";
import type { BuildingRecord } from "../src/world/buildings.ts";
import { buildGreatWheel, SPEED, WHEEL } from "../src/world/great-wheel.ts";
import type { WorldPart } from "../src/world/part.ts";

const build = () => buildGreatWheel(() => 1.3);

function cabins(part: WorldPart): Vector3[] {
  const mesh = part.object.getObjectByName("gondolas");
  assert.ok(mesh instanceof InstancedMesh);
  mesh.updateWorldMatrix(true, false);
  const matrix = new Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, matrix);
    return new Vector3()
      .setFromMatrixPosition(matrix)
      .applyMatrix4(mesh.matrixWorld);
  });
}

test("the wheel reaches the surveyed top with three draw calls", () => {
  const part = build();
  const box = new Box3().setFromObject(part.object, true);
  assert.ok(Math.abs(box.max.y - WHEEL.top) < 0.3, `top ${box.max.y}`);
  let meshes = 0;
  part.object.traverse((child) => {
    if (child instanceof Mesh) meshes++;
  });
  assert.equal(meshes, 3);
});

test("42 gondolas go round in the wheel's plane, above the deck", () => {
  const part = build();
  const before = cabins(part);
  assert.equal(before.length, 42);
  part.update?.(10);
  const after = cabins(part);
  const normal = new Vector3(Math.sin(WHEEL.turn), 0, Math.cos(WHEEL.turn));
  const hub = new Vector3(WHEEL.x, WHEEL.hub, WHEEL.z);
  after.forEach((cabin, i) => {
    const from = cabin.clone().sub(hub);
    assert.ok(Math.abs(from.dot(normal)) < 0.01);
    assert.ok(cabin.y - 1.2 > WHEEL.deck);
    const was = (before[i] as Vector3).clone().sub(hub);
    assert.ok(Math.abs(from.angleTo(was) - 10 * SPEED) < 0.001);
  });
});

test("the deck can be stood on, and stops at its notched north edge", () => {
  const part = build();
  assert.equal(part.surfaceAt?.(-95, 230, 6), WHEEL.deck);
  assert.equal(part.surfaceAt?.(-95, 230, 5), null);
  // (-70, 213) lies in the notch: nothing to stand on and nothing drawn there.
  assert.equal(part.surfaceAt?.(-70, 213, 6), null);
  const down = new Raycaster(new Vector3(-70, 8, 213), new Vector3(0, -1, 0));
  part.object.updateMatrixWorld(true);
  assert.equal(down.intersectObject(part.object).length, 0);
  down.ray.origin.set(-95, 8, 230);
  const [hit] = down.intersectObject(part.object);
  assert.ok(hit && Math.abs(hit.point.y - WHEEL.deck) < 0.01);
});

test("the block the lidar made of the wheel is gone, and the pier shed is not", () => {
  const { buildings } = JSON.parse(
    readFileSync("public/data/buildings.json", "utf8"),
  ) as { buildings: BuildingRecord[] };
  const near = buildings.filter((b) =>
    b.rings[0]?.some(
      (x, i, ring) =>
        i % 2 === 0 &&
        Math.hypot(x / 10 - WHEEL.x, (ring[i + 1] as number) / 10 - WHEEL.z) <
          25,
    ),
  );
  assert.ok(near.length > 0);
  for (const b of near) assert.ok(b.top < 25, `${b.id} reaches ${b.top}`);
});
