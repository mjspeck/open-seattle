/** Street trees from `public/data/trees.json`, as simple instanced shapes. */
import {
  type BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from "three";
import type { PartContext, WorldPart } from "./part.ts";

export type Tree = [x: number, z: number, diameter: number, conifer: 0 | 1];

/**
 * The City records trunk diameters in inches but hardly any heights, so height and
 * crown size here are estimates from the diameter.
 */
export function treeSize(diameter: number): {
  trunk: number;
  height: number;
  crown: number;
} {
  const inches = Math.min(Math.max(diameter, 2), 30);
  return {
    trunk: inches * 0.0127,
    height: 3 + inches * 0.35,
    crown: 0.8 + inches * 0.12,
  };
}

interface Placed {
  position: Vector3;
  scale: Vector3;
}

function instances(
  geometry: BufferGeometry,
  color: number,
  placed: Placed[],
): InstancedMesh {
  const material = new MeshLambertMaterial({ color });
  const mesh = new InstancedMesh(geometry, material, placed.length);
  const matrix = new Matrix4();
  const upright = new Quaternion();
  const shade = new Color();
  placed.forEach(({ position, scale }, i) => {
    mesh.setMatrixAt(i, matrix.compose(position, upright, scale));
    // A little variation, the same on every visit.
    mesh.setColorAt(i, shade.setScalar(0.85 + ((i * 37) % 30) / 100));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildTrees(
  trees: Tree[],
  groundAt: PartContext["groundAt"],
): WorldPart {
  const trunks: Placed[] = [];
  const rounded: Placed[] = [];
  const pointed: Placed[] = [];
  for (const [x, z, diameter, conifer] of trees) {
    const { trunk, height, crown } = treeSize(diameter);
    const y = groundAt(x, z);
    const bare = height - crown * 2;
    const stem = Math.max(bare, height * 0.3);
    trunks.push({
      position: new Vector3(x, y + stem / 2, z),
      scale: new Vector3(trunk, stem, trunk),
    });
    const top = height - stem;
    const at = new Vector3(x, y + stem + top / 2, z);
    if (conifer) {
      pointed.push({ position: at, scale: new Vector3(crown, top, crown) });
    } else {
      rounded.push({
        position: at,
        scale: new Vector3(crown, top / 2, crown),
      });
    }
  }
  const object = new Group();
  object.name = "trees";
  object.add(
    instances(new CylinderGeometry(0.5, 0.6, 1, 6), 0x5d4a38, trunks),
    instances(new IcosahedronGeometry(1, 1), 0x55753a, rounded),
    instances(new ConeGeometry(1, 1, 8), 0x33573a, pointed),
  );
  return { object };
}

export async function loadTrees(context: PartContext): Promise<WorldPart> {
  const response = await fetch(`${context.dataUrl}trees.json`);
  if (!response.ok) throw new Error(`trees.json: ${response.status}`);
  return buildTrees((await response.json()) as Tree[], context.groundAt);
}
