/**
 * The Seattle Great Wheel at the end of Pier 57, with its boarding canopy and the open deck it
 * stands on. The City's outline there is the canopy, which pipeline/buildings.py leaves out.
 *
 * Place, heading, top, legs, canopy and deck are read from the USGS point cloud of 2021, to about
 * 0.5 m. The 42 gondolas and the 175 ft (53 m) height are the operator's. Hub and rim sizes follow
 * from that and the lidar; tube sizes, spoke layout, gondola shape, piles, colours and the speed of
 * turning are estimates, drawn by eye from photos.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Quaternion,
  ShapeUtils,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PartContext, Wall, WorldPart } from "./part.ts";

/**
 * The hub, in the local frame; heights are NAVD88 metres. `turn` is the wheel's plane, in radians
 * anticlockwise from the x axis seen from above. `top` is the highest point of a gondola.
 */
export const WHEEL = {
  x: -78.4,
  z: 232.9,
  turn: Math.atan2(0.3836, 0.9235),
  // The lidar reads the deck at 5.1 m; the game's ground reaches 5.2 under it, so it is lifted.
  deck: 5.3,
  hub: 33.5,
  rim: 24.6,
  top: 58.9,
  gondolas: 42,
};
const GONDOLA = 2.4; // metres high
/** Where the gondolas hang, from the hub: the highest one then reaches `top`. */
const REACH = WHEEL.top - WHEEL.hub - GONDOLA / 2;
const HALF_WIDTH = 1.2; // metres between the middle and each of the two rims
const SPOKES = 21; // on each side
/** Radians per second: one turn in three minutes. */
export const SPEED = (2 * Math.PI) / 180;

/** The open deck at the end of the pier, as local [x, z]. */
const DECK: [number, number][] = [
  [-104.5, 214],
  [-66, 215],
  [-50, 208],
  [-45, 216],
  [-30, 220],
  [-30, 262],
  [-83, 262],
];

const WHITE = new Color(0xe9ecee);
const GLASS = new Color(0x1c2730);
const CANOPY = new Color(0xc9dbe0);
const TIMBER = new Color(0x75665a);
const PILE = new Color(0x41382f);

/** A geometry in one colour, ready to merge. */
function paint(geometry: BufferGeometry, colour: Color): BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute("uv");
  const count = flat.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(colours, i * 3);
  return flat.setAttribute("color", new BufferAttribute(colours, 3));
}

const UP = new Vector3(0, 1, 0);

/** A round tube from one point to another. */
function tube(
  from: [number, number, number],
  to: [number, number, number],
  radius: number,
  colour = WHITE,
  sides = 5,
): BufferGeometry {
  const a = new Vector3(...from);
  const along = new Vector3(...to).sub(a);
  const geometry = new CylinderGeometry(
    radius,
    radius,
    along.length(),
    sides,
    1,
    true,
  );
  geometry.applyQuaternion(
    new Quaternion().setFromUnitVectors(UP, along.clone().normalize()),
  );
  const middle = a.addScaledVector(along, 0.5);
  return paint(geometry.translate(middle.x, middle.y, middle.z), colour);
}

/** A point of the wheel, `radius` from the axle, `step` of `of` round it. */
function round(
  radius: number,
  step: number,
  of: number,
  across: number,
): [number, number, number] {
  const angle = (step / of) * Math.PI * 2;
  return [radius * Math.sin(angle), radius * Math.cos(angle), across];
}

/** Rims, spokes and the braces between them, about the axle. */
function rotorGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const n = WHEEL.gondolas;
  const inner = WHEEL.rim - 2;
  for (const side of [-HALF_WIDTH, HALF_WIDTH]) {
    for (let i = 0; i < n; i++) {
      parts.push(
        tube(
          round(WHEEL.rim, i, n, side),
          round(WHEEL.rim, i + 1, n, side),
          0.3,
        ),
        tube(round(inner, i, n, side), round(inner, i + 1, n, side), 0.14),
        tube(
          round(inner, i, n, side),
          round(WHEEL.rim, i + 0.5, n, side),
          0.07,
        ),
        tube(
          round(WHEEL.rim, i + 0.5, n, side),
          round(inner, i + 1, n, side),
          0.07,
        ),
      );
    }
    for (let i = 0; i < SPOKES; i++) {
      parts.push(
        tube(
          round(1, i, SPOKES, side * 1.6),
          round(WHEEL.rim, i, SPOKES, side),
          0.13,
        ),
      );
    }
  }
  for (let i = 0; i < n; i++) {
    parts.push(
      tube(
        round(WHEEL.rim, i, n, -HALF_WIDTH),
        round(WHEEL.rim, i, n, HALF_WIDTH),
        0.09,
      ),
    );
  }
  // The hub turns with the spokes: a drum with a disc on each face.
  for (const [radius, length] of [
    [1.1, 4.2],
    [2.1, 3.6],
  ] as const) {
    parts.push(
      paint(
        new CylinderGeometry(radius, radius, length, 16).rotateX(Math.PI / 2),
        WHITE,
      ),
    );
  }
  return mergeGeometries(parts);
}

/** One cabin, about its own middle: a white drum with a dark band of windows. */
function gondolaGeometry(): BufferGeometry {
  const half = GONDOLA / 2;
  return mergeGeometries([
    paint(
      new CylinderGeometry(half, half, 2.6, 10).rotateX(Math.PI / 2),
      WHITE,
    ),
    paint(new BoxGeometry(2.42, 0.7, 1.6), GLASS),
    paint(new BoxGeometry(1.6, 1, 2.66), GLASS),
  ]);
}

/** A flat slab under `outline`, with its walls. */
function slab(
  outline: [number, number][],
  top: number,
  thickness: number,
): BufferGeometry {
  const positions: number[] = [];
  const corners = outline.map(([x, z]) => new Vector2(x, z));
  for (const face of ShapeUtils.triangulateShape(corners, [])) {
    let [a, b, c] = face.map((i) => corners[i] as Vector2) as [
      Vector2,
      Vector2,
      Vector2,
    ];
    // Seen from above, a front face must run this way round in (x, z).
    if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0) {
      [b, c] = [c, b];
    }
    positions.push(a.x, top, a.y, b.x, top, b.y, c.x, top, c.y);
  }
  // The outline runs clockwise in (x, z), so the sides look out.
  outline.forEach(([x1, z1], i) => {
    const [x2, z2] = outline[(i + 1) % outline.length] as [number, number];
    const low = top - thickness;
    positions.push(x1, low, z1, x2, top, z2, x2, low, z2);
    positions.push(x1, low, z1, x1, top, z1, x2, top, z2);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.computeVertexNormals();
  return paint(geometry, TIMBER);
}

/** The legs, axle, boarding canopy and deck, which do not move. Legs are in the wheel's frame. */
function standing(groundAt: PartContext["groundAt"]): {
  geometry: BufferGeometry;
  posts: [number, number][];
} {
  const parts: BufferGeometry[] = [];
  const posts: [number, number][] = [];
  const { deck, hub } = WHEEL;
  // Two A-frames, one each side of the wheel.
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      const foot: [number, number, number] = [end * 11.5, deck, side * 9.2];
      parts.push(tube(foot, [end * 0.5, hub + 1, side * 2.9], 0.55, WHITE, 8));
      posts.push([foot[0], foot[2]]);
    }
    parts.push(tube([0, hub, side * 1.6], [0, hub, side * 3.4], 0.8, WHITE, 8));
  }
  // The glass canopy over the queue, arched along the wheel, on each side of it.
  const arch = (s: number): number => 10.5 + 2 * (1 - (s / 10) ** 2);
  for (const side of [-1, 1]) {
    for (let s = -10; s < 10; s += 2.5) {
      const a = arch(s);
      const b = arch(s + 2.5);
      const sheet = new BoxGeometry(Math.hypot(2.5, b - a), 0.15, 9.5)
        .rotateZ(Math.atan2(b - a, 2.5))
        .translate(s + 1.25, (a + b) / 2, side * 7.75);
      parts.push(paint(sheet, CANOPY));
    }
    for (const s of [-9.5, 0, 9.5]) {
      for (const across of [3.2, 12.3]) {
        const z = side * across;
        parts.push(tube([s, deck, z], [s, arch(s), z], 0.18));
        posts.push([s, z]);
      }
    }
  }
  const frame = mergeGeometries(parts)
    .rotateY(WHEEL.turn)
    .translate(WHEEL.x, 0, WHEEL.z);

  const under = [slab(DECK, deck, 0.6)];
  for (let x = -102; x <= -30; x += 6) {
    for (let z = 216; z <= 260; z += 6) {
      if (!inside(DECK, x, z)) continue;
      const bed = groundAt(x, z) - 0.5;
      if (bed < deck - 1) {
        under.push(tube([x, bed, z], [x, deck - 0.5, z], 0.3, PILE, 6));
      }
    }
  }
  const geometry = mergeGeometries([frame, ...under]);
  const cos = Math.cos(WHEEL.turn);
  const sin = Math.sin(WHEEL.turn);
  return {
    geometry,
    posts: posts.map(([s, t]) => [
      WHEEL.x + s * cos + t * sin,
      WHEEL.z - s * sin + t * cos,
    ]),
  };
}

function inside(outline: [number, number][], x: number, z: number): boolean {
  let within = false;
  outline.forEach(([x1, z1], i) => {
    const [x2, z2] = outline[(i + 1) % outline.length] as [number, number];
    if (z1 > z !== z2 > z && x < x1 + ((z - z1) / (z2 - z1)) * (x2 - x1)) {
      within = !within;
    }
  });
  return within;
}

function mesh(geometry: BufferGeometry, material: MeshLambertMaterial): Mesh {
  const out = new Mesh(geometry, material);
  out.castShadow = out.receiveShadow = true;
  return out;
}

/** Three draw calls: what stands still, the turning frame, and the gondolas. */
export function buildGreatWheel(groundAt: PartContext["groundAt"]): WorldPart {
  const material = new MeshLambertMaterial({ vertexColors: true });
  const { geometry, posts } = standing(groundAt);

  const wheel = new Group();
  wheel.position.set(WHEEL.x, WHEEL.hub, WHEEL.z);
  wheel.rotation.y = WHEEL.turn;
  const rotor = mesh(rotorGeometry(), material);
  const gondolas = new InstancedMesh(
    gondolaGeometry(),
    material,
    WHEEL.gondolas,
  );
  gondolas.name = "gondolas";
  gondolas.castShadow = true;
  wheel.add(rotor, gondolas);

  const matrix = new Matrix4();
  let angle = 0;
  // The gondolas go round with the wheel but hang level.
  const place = (): void => {
    rotor.rotation.z = angle;
    for (let i = 0; i < WHEEL.gondolas; i++) {
      const at = (i / WHEEL.gondolas) * Math.PI * 2 - angle;
      matrix.makeTranslation(REACH * Math.sin(at), REACH * Math.cos(at), 0);
      gondolas.setMatrixAt(i, matrix);
    }
    gondolas.instanceMatrix.needsUpdate = true;
  };
  place();
  // Every position a gondola takes lies on this circle, so the bounds hold while it turns.
  gondolas.computeBoundingSphere();

  const object = new Group();
  object.name = "great-wheel";
  object.add(mesh(geometry, material), wheel);

  const walls: Wall[] = posts.map(([x, z]) => ({
    x1: x - 0.4,
    z1: z,
    x2: x + 0.4,
    z2: z,
    bottom: WHEEL.deck - 1,
    top: WHEEL.deck + 3,
  }));

  return {
    object,
    walls,
    surfaceAt: (x, z, maxY) =>
      WHEEL.deck <= maxY && inside(DECK, x, z) ? WHEEL.deck : null,
    update(seconds) {
      angle = (angle + seconds * SPEED) % (Math.PI * 2);
      place();
    },
  };
}

export async function loadGreatWheel(context: PartContext): Promise<WorldPart> {
  return buildGreatWheel(context.groundAt);
}
