import assert from "node:assert/strict";
import { test } from "node:test";
import { Box3, Mesh, Vector3 } from "three";
import { CITY } from "../src/city.ts";
import { gridCorrection, toLocal } from "../src/projection.ts";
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

test("a visitor starts facing the sign", () => {
  const { lat, lon, heading } = CITY.start;
  const from = toLocal(lat, lon);
  const grid = Math.atan2(SIGN.x - from.x, from.z - SIGN.z) * (180 / Math.PI);
  const off = grid - gridCorrection(lon) - heading;
  assert.ok(
    Math.abs(
      Math.atan2(
        Math.sin(off * (Math.PI / 180)),
        Math.cos(off * (Math.PI / 180)),
      ),
    ) <
      5 * (Math.PI / 180),
  );
});
