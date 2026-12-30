import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Box3, Mesh, PerspectiveCamera, Vector3 } from "three";
import { stanceFromHash } from "../src/movement/link.ts";
import { EYE } from "../src/movement/walker.ts";
import { type GroundMeta, readGround } from "../src/world/height-grid.ts";
import {
  BOARD_LINE,
  clockAngles,
  loadMarketSign,
  ROOF_LINES,
  SIGN,
} from "../src/world/market-sign.ts";

const load = () => loadMarketSign({ dataUrl: "data/", groundAt: () => 35.5 });

test("the words read left to right", () => {
  const text = [...ROOF_LINES, BOARD_LINE].map((line) =>
    line.map((letter) => letter.char).join(""),
  );
  assert.deepEqual(text, ["PUBLIC", "MARKET", "CENTER", "FARMERSMARKET"]);
  for (const line of [...ROOF_LINES, BOARD_LINE]) {
    line.slice(1).forEach((letter, i) => {
      assert.ok(letter.left > (line[i]?.right ?? Number.NaN), letter.char);
    });
  }
});

test("the sign faces up Pike Street and is not mirrored", async () => {
  const sign = (await load()).object.getObjectByName("public-market-center");
  assert.ok(sign);
  sign.updateWorldMatrix(true, false);
  const face = new Vector3(0, 0, 1).applyQuaternion(sign.quaternion);
  // Towards 1st Avenue is grid east and north: +x and -z.
  assert.ok(face.x > 0 && face.z < 0);
  // Someone who looks at the face has its left-to-right on their right.
  const viewersRight = face
    .clone()
    .negate()
    .cross(new Vector3(0, 1, 0));
  const lettersRight = new Vector3(1, 0, 0).applyQuaternion(sign.quaternion);
  assert.ok(viewersRight.dot(lettersRight) > 0.99);
});

test("it stands at the surveyed height, with posts down past the roof", async () => {
  const { object } = await load();
  const sign = object.getObjectByName("public-market-center");
  assert.ok(sign);
  const bounds = new Box3().setFromObject(sign);
  assert.ok(bounds.min.y < 35.5 + SIGN.roof - 1);
  assert.ok(Math.abs(bounds.max.y - (35.5 + SIGN.top)) < 0.6);
});

test("it stays within 30,000 triangles", async () => {
  let triangles = 0;
  (await load()).object.traverse((node) => {
    if (node instanceof Mesh) {
      triangles += node.geometry.getAttribute("position").count / 3;
    }
  });
  assert.ok(triangles > 1000 && triangles < 30000, `${triangles}`);
});

test("the clock shows Seattle time, summer and winter", () => {
  const turn = Math.PI * 2;
  const winter = clockAngles(new Date("2026-12-30T23:30:00Z"));
  assert.ok(Math.abs(winter.hour - (3.5 / 12) * turn) < 1e-9);
  assert.ok(Math.abs(winter.minute - turn / 2) < 1e-9);
  const summer = clockAngles(new Date("2026-07-01T23:30:00Z"));
  assert.ok(Math.abs(summer.hour - (4.5 / 12) * turn) < 1e-9);
});

test("the whole sign and clock are in the first view", async () => {
  const meta: GroundMeta = JSON.parse(
    readFileSync("public/data/ground.json", "utf8"),
  );
  const file = readFileSync("public/data/ground.bin");
  const groundAt = readGround(meta, new Uint8Array(file).buffer).heightAt;
  const { object } = await loadMarketSign({ dataUrl: "data/", groundAt });
  const sign = object.getObjectByName("public-market-center");
  assert.ok(sign);

  // The first frame on a 1280 by 720 window: level, at eye height.
  const { x, z, yaw } = stanceFromHash("");
  const camera = new PerspectiveCamera(70, 1280 / 720);
  camera.position.set(x, groundAt(x, z) + EYE, z);
  camera.rotation.set(0, -yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  const bounds = new Box3().setFromObject(sign);
  for (const cx of [bounds.min.x, bounds.max.x]) {
    for (const cy of [bounds.min.y, bounds.max.y]) {
      for (const cz of [bounds.min.z, bounds.max.z]) {
        const seen = new Vector3(cx, cy, cz).project(camera);
        assert.ok(Math.abs(seen.x) < 0.9 && Math.abs(seen.y) < 0.9);
        assert.ok(seen.z < 1, "behind the viewer");
      }
    }
  }
});
