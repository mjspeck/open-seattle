import assert from "node:assert/strict";
import { test } from "node:test";
import { type InstancedMesh, Matrix4, Vector3 } from "three";
import { buildTrees, treeSize } from "../src/world/trees.ts";

test("a tree stands on the ground, trunk first, crown to its full height", () => {
  const part = buildTrees([[10, 20, 12, 0]], () => 30);
  const [trunk, crown] = part.object.children as InstancedMesh[];
  const extent = (mesh: InstancedMesh | undefined): [number, number] => {
    assert.ok(mesh);
    const matrix = new Matrix4();
    mesh.getMatrixAt(0, matrix);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox;
    assert.ok(box);
    const low = new Vector3(0, box.min.y, 0).applyMatrix4(matrix);
    const high = new Vector3(0, box.max.y, 0).applyMatrix4(matrix);
    return [low.y, high.y];
  };
  assert.ok(Math.abs(extent(trunk)[0] - 30) < 1e-3);
  // An icosahedron's highest point can fall a little short of its radius.
  const top = extent(crown)[1] - 30;
  assert.ok(Math.abs(top - treeSize(12).height) < 0.5, `top ${top}`);
});
