// The person seen in third person: one skinned mesh dressed for a Seattle day, posed from the
// walker's real motion. Feet are planted by two-bone inverse kinematics, after Open DC's rig
// (src/models/avatar.js).
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { STEP, type Walker } from "./walker.ts";

const { clamp, lerp, smoothstep } = MathUtils;
const TAU = Math.PI * 2;

// The body faces +z and its left side is +x. Joints of the bind pose, in metres above the soles.
const JOINTS = {
  hips: [null, 0, 0.95, 0],
  spine: ["hips", 0, 1.06, 0],
  chest: ["spine", 0, 1.22, 0],
  neck: ["chest", 0, 1.47, -0.01],
  head: ["neck", 0, 1.55, 0],
  armL: ["chest", 0.185, 1.4, -0.01],
  forearmL: ["armL", 0.205, 1.12, -0.01],
  handL: ["forearmL", 0.218, 0.87, 0],
  armR: ["chest", -0.185, 1.4, -0.01],
  forearmR: ["armR", -0.205, 1.12, -0.01],
  handR: ["forearmR", -0.218, 0.87, 0],
  thighL: ["hips", 0.092, 0.92, 0],
  shinL: ["thighL", 0.092, 0.495, 0],
  footL: ["shinL", 0.092, 0.085, 0],
  thighR: ["hips", -0.092, 0.92, 0],
  shinR: ["thighR", -0.092, 0.495, 0],
  footR: ["shinR", -0.092, 0.085, 0],
} as const;
type Joint = keyof typeof JOINTS;
const NAMES = Object.keys(JOINTS) as Joint[];

const ANKLE = 0.085;
const THIGH = 0.425;
const SHIN = 0.41;
/** The longest the leg is allowed to stretch, just short of a locked knee. */
const LEG = (THIGH + SHIN) * 0.997;
/** From the ankle forward to the ball of the foot, and back to the heel. */
const BALL = 0.12;
const HEEL = 0.05;

const SKIN = 0xc99377;
const HAIR = 0x3b281d;
const JACKET = 0xd39a22;
const JACKET_DARK = 0x94690f;
const JEANS = 0x35507a;
const BOOT = 0x5a3c26;
const SOLE = 0x1d1a18;
const PACK = 0x2c4a45;
const DARK = 0x241a15;

// ---------------------------------------------------------------- the mesh

/** A joint, or a blend of two with the share of the second. */
type Weight = Joint | readonly [Joint, Joint, number];
/** Centre along the loft, the two radii across it, which joints carry it, and its colour. */
type Ring = readonly [
  x: number,
  y: number,
  z: number,
  rx: number,
  r2: number,
  weight: Weight,
  color: number,
];

class Builder {
  private readonly position: number[] = [];
  private readonly color: number[] = [];
  private readonly joint: number[] = [];
  private readonly weight: number[] = [];
  private readonly index: number[] = [];

  private vertex(x: number, y: number, z: number, on: Weight, color: Color) {
    const [a, b, share] = typeof on === "string" ? [on, on, 0] : on;
    this.position.push(x, y, z);
    this.color.push(color.r, color.g, color.b);
    this.joint.push(NAMES.indexOf(a), NAMES.indexOf(b), 0, 0);
    this.weight.push(1 - share, share, 0, 0);
    return this.position.length / 3 - 1;
  }

  /** A closed tube through elliptical rings, stacked along y or along z. */
  loft(axis: "y" | "z", rings: readonly Ring[], sides = 12): void {
    const along = axis === "y" ? 1 : 2;
    const first = rings[0] as Ring;
    const last = rings[rings.length - 1] as Ring;
    const flip = last[along] < first[along] !== (axis === "z");
    const color = new Color();
    const starts = rings.map(([x, y, z, rx, r2, on, hex]) => {
      color.setHex(hex);
      const start = this.position.length / 3;
      for (let i = 0; i < sides; i++) {
        const c = Math.cos((i / sides) * TAU) * rx;
        const s = Math.sin((i / sides) * TAU) * r2;
        if (axis === "y") this.vertex(x + c, y, z + s, on, color);
        else this.vertex(x + c, y + s, z, on, color);
      }
      return start;
    });
    const face = (a: number, b: number, c: number) =>
      flip ? this.index.push(a, c, b) : this.index.push(a, b, c);
    for (let r = 1; r < rings.length; r++) {
      const low = starts[r - 1] as number;
      const high = starts[r] as number;
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        face(low + i, high + i, low + j);
        face(low + j, high + i, high + j);
      }
    }
    for (const [ring, start, end] of [
      [first, starts[0] as number, false],
      [last, starts[starts.length - 1] as number, true],
    ] as const) {
      const [x, y, z, , , on, hex] = ring;
      const middle = this.vertex(x, y, z, on, color.setHex(hex));
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        if (end) face(start + i, middle, start + j);
        else face(start + j, middle, start + i);
      }
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(this.position, 3),
    );
    geometry.setAttribute("color", new Float32BufferAttribute(this.color, 3));
    geometry.setAttribute(
      "skinIndex",
      new Uint16BufferAttribute(this.joint, 4),
    );
    geometry.setAttribute(
      "skinWeight",
      new Float32BufferAttribute(this.weight, 4),
    );
    geometry.setIndex(this.index);
    geometry.computeVertexNormals();
    return geometry;
  }
}

function legs(body: Builder, side: 1 | -1): void {
  const thigh: Joint = side > 0 ? "thighL" : "thighR";
  const shin: Joint = side > 0 ? "shinL" : "shinR";
  const foot: Joint = side > 0 ? "footL" : "footR";
  const x = side * 0.092;
  body.loft("y", [
    [x * 0.9, 0.95, -0.005, 0.064, 0.09, ["hips", thigh, 0.3], JEANS],
    [x, 0.86, -0.005, 0.072, 0.09, ["hips", thigh, 0.75], JEANS],
    [x, 0.74, 0, 0.072, 0.078, thigh, JEANS],
    [x, 0.57, 0, 0.058, 0.062, thigh, JEANS],
    [x, 0.495, 0.004, 0.056, 0.06, [thigh, shin, 0.5], JEANS],
    [x, 0.43, 0, 0.054, 0.059, shin, JEANS],
    [x, 0.33, -0.008, 0.056, 0.064, shin, JEANS],
    [x, 0.2, 0, 0.049, 0.053, shin, JEANS],
    [x, 0.17, 0, 0.056, 0.061, shin, JEANS],
  ]);
  body.loft("y", [
    [x, 0.21, 0, 0.056, 0.062, shin, BOOT],
    [x, 0.13, 0, 0.055, 0.064, [shin, foot, 0.5], BOOT],
    [x, 0.06, 0.005, 0.054, 0.066, foot, BOOT],
  ]);
  body.loft("z", [
    [x, 0.065, -0.078, 0.038, 0.035, foot, BOOT],
    [x, 0.068, -0.05, 0.056, 0.048, foot, BOOT],
    [x, 0.066, 0.03, 0.056, 0.046, foot, BOOT],
    [x, 0.055, 0.1, 0.058, 0.036, foot, BOOT],
    [x, 0.048, 0.16, 0.052, 0.03, foot, BOOT],
    [x, 0.04, 0.188, 0.03, 0.018, foot, BOOT],
  ]);
  body.loft("z", [
    [x, 0.017, -0.085, 0.04, 0.017, foot, SOLE],
    [x, 0.017, -0.055, 0.06, 0.017, foot, SOLE],
    [x, 0.017, 0.14, 0.062, 0.017, foot, SOLE],
    [x, 0.02, 0.195, 0.036, 0.015, foot, SOLE],
  ]);
}

function arms(body: Builder, side: 1 | -1): void {
  const upper: Joint = side > 0 ? "armL" : "armR";
  const fore: Joint = side > 0 ? "forearmL" : "forearmR";
  const hand: Joint = side > 0 ? "handL" : "handR";
  const at = (x: number) => side * x;
  body.loft("y", [
    [at(0.15), 1.455, -0.01, 0.03, 0.04, "chest", JACKET],
    [at(0.18), 1.425, -0.01, 0.058, 0.066, ["chest", upper, 0.5], JACKET],
    [at(0.195), 1.35, -0.01, 0.058, 0.062, upper, JACKET],
    [at(0.203), 1.18, -0.01, 0.047, 0.05, upper, JACKET],
    [at(0.205), 1.12, -0.01, 0.046, 0.049, [upper, fore, 0.5], JACKET],
    [at(0.207), 1.06, -0.008, 0.046, 0.048, fore, JACKET],
    [at(0.215), 0.91, 0, 0.039, 0.042, fore, JACKET],
    [at(0.215), 0.91, 0, 0.042, 0.045, fore, JACKET_DARK],
    [at(0.217), 0.875, 0, 0.04, 0.043, fore, JACKET_DARK],
  ]);
  body.loft(
    "y",
    [
      [at(0.218), 0.9, 0, 0.024, 0.03, fore, SKIN],
      [at(0.218), 0.855, 0, 0.022, 0.034, hand, SKIN],
      [at(0.219), 0.8, 0.004, 0.021, 0.043, hand, SKIN],
      [at(0.216), 0.74, 0.006, 0.017, 0.037, hand, SKIN],
      [at(0.21), 0.71, 0.008, 0.01, 0.022, hand, SKIN],
    ],
    8,
  );
  body.loft(
    "y",
    [
      [at(0.212), 0.845, 0.022, 0.014, 0.017, hand, SKIN],
      [at(0.203), 0.8, 0.05, 0.012, 0.012, hand, SKIN],
      [at(0.2), 0.775, 0.056, 0.007, 0.007, hand, SKIN],
    ],
    6,
  );
}

function torso(body: Builder): void {
  body.loft(
    "y",
    [
      [0, 0.84, -0.005, 0.1, 0.075, "hips", JEANS],
      [0, 0.89, -0.008, 0.152, 0.11, "hips", JEANS],
      [0, 0.99, -0.005, 0.145, 0.102, "hips", JEANS],
    ],
    16,
  );
  body.loft(
    "y",
    [
      [0, 0.9, -0.005, 0.166, 0.122, "hips", JACKET_DARK],
      [0, 0.935, -0.005, 0.167, 0.123, "hips", JACKET_DARK],
      [0, 0.935, -0.005, 0.163, 0.119, "hips", JACKET],
      [0, 1.04, 0, 0.147, 0.106, ["hips", "spine", 0.7], JACKET],
      [0, 1.14, 0.004, 0.152, 0.11, ["spine", "chest", 0.3], JACKET],
      [0, 1.27, 0.008, 0.172, 0.124, "chest", JACKET],
      [0, 1.38, 0, 0.19, 0.114, "chest", JACKET],
      [0, 1.44, -0.008, 0.168, 0.096, "chest", JACKET],
      [0, 1.485, -0.01, 0.09, 0.076, "chest", JACKET],
      [0, 1.515, -0.008, 0.062, 0.066, ["chest", "neck", 0.5], JACKET_DARK],
    ],
    16,
  );
  // The zip, just proud of the jacket.
  body.loft(
    "y",
    [
      [0, 0.935, 0.119, 0.007, 0.005, "hips", DARK],
      [0, 1.04, 0.111, 0.007, 0.005, "spine", DARK],
      [0, 1.14, 0.119, 0.007, 0.005, "spine", DARK],
      [0, 1.27, 0.137, 0.007, 0.005, "chest", DARK],
      [0, 1.38, 0.119, 0.007, 0.005, "chest", DARK],
      [0, 1.44, 0.093, 0.007, 0.005, "chest", DARK],
      [0, 1.485, 0.07, 0.007, 0.005, "chest", DARK],
    ],
    6,
  );
  // The hood, down on the shoulders.
  body.loft(
    "y",
    [
      [0, 1.355, -0.118, 0.03, 0.02, "chest", JACKET],
      [0, 1.39, -0.125, 0.09, 0.045, "chest", JACKET],
      [0, 1.45, -0.112, 0.125, 0.06, "chest", JACKET],
      [0, 1.505, -0.075, 0.105, 0.055, "chest", JACKET],
      [0, 1.515, -0.062, 0.085, 0.04, "chest", JACKET_DARK],
    ],
    14,
  );
  // The backpack and its straps.
  body.loft(
    "y",
    [
      [0, 1.045, -0.15, 0.09, 0.045, "spine", PACK],
      [0, 1.07, -0.165, 0.125, 0.068, "spine", PACK],
      [0, 1.2, -0.182, 0.132, 0.074, ["spine", "chest", 0.6], PACK],
      [0, 1.31, -0.172, 0.118, 0.064, "chest", PACK],
      [0, 1.36, -0.15, 0.075, 0.035, "chest", PACK],
    ],
    14,
  );
  for (const side of [1, -1]) {
    const x = side * 0.105;
    body.loft(
      "y",
      [
        [side * 0.135, 1.1, -0.1, 0.018, 0.012, "spine", PACK],
        [side * 0.155, 1.19, 0.055, 0.016, 0.01, "chest", PACK],
        [x, 1.27, 0.125, 0.019, 0.01, "chest", PACK],
        [x, 1.38, 0.104, 0.021, 0.01, "chest", PACK],
        [x, 1.452, 0.062, 0.022, 0.012, "chest", PACK],
        [x, 1.482, -0.02, 0.022, 0.012, "chest", PACK],
        [x, 1.44, -0.11, 0.022, 0.012, "chest", PACK],
      ],
      6,
    );
  }
}

function head(body: Builder): void {
  body.loft("y", [
    [0, 1.47, -0.01, 0.052, 0.055, "chest", SKIN],
    [0, 1.53, -0.008, 0.046, 0.048, "neck", SKIN],
    [0, 1.58, -0.006, 0.047, 0.048, "head", SKIN],
  ]);
  body.loft(
    "y",
    [
      [0, 1.518, 0.028, 0.026, 0.035, "head", SKIN],
      [0, 1.54, 0.016, 0.052, 0.068, "head", SKIN],
      [0, 1.575, 0.006, 0.068, 0.084, "head", SKIN],
      [0, 1.625, 0, 0.076, 0.093, "head", SKIN],
      [0, 1.665, 0, 0.077, 0.093, "head", SKIN],
      [0, 1.7, -0.004, 0.067, 0.081, "head", SKIN],
      [0, 1.722, -0.006, 0.045, 0.055, "head", SKIN],
    ],
    16,
  );
  // Hair: the crown, and down the back to the nape.
  body.loft(
    "y",
    [
      [0, 1.55, -0.048, 0.04, 0.03, "head", HAIR],
      [0, 1.585, -0.038, 0.072, 0.063, "head", HAIR],
      [0, 1.63, -0.028, 0.084, 0.079, "head", HAIR],
      [0, 1.665, -0.02, 0.085, 0.094, "head", HAIR],
      [0, 1.695, -0.008, 0.078, 0.097, "head", HAIR],
      [0, 1.724, -0.01, 0.058, 0.073, "head", HAIR],
      [0, 1.74, -0.012, 0.025, 0.033, "head", HAIR],
    ],
    16,
  );
  body.loft(
    "y",
    [
      [0, 1.585, 0.092, 0.012, 0.008, "head", SKIN],
      [0, 1.598, 0.093, 0.016, 0.018, "head", SKIN],
      [0, 1.635, 0.086, 0.007, 0.008, "head", SKIN],
    ],
    6,
  );
  for (const side of [1, -1]) {
    const x = side * 0.029;
    body.loft(
      "z",
      [
        [x, 1.627, 0.083, 0.01, 0.006, "head", DARK],
        [x, 1.627, 0.093, 0.008, 0.005, "head", DARK],
      ],
      6,
    );
    body.loft(
      "z",
      [
        [x, 1.647, 0.081, 0.018, 0.0035, "head", HAIR],
        [x, 1.647, 0.093, 0.016, 0.003, "head", HAIR],
      ],
      6,
    );
    body.loft(
      "y",
      [
        [side * 0.076, 1.598, -0.002, 0.006, 0.012, "head", SKIN],
        [side * 0.08, 1.625, -0.004, 0.01, 0.02, "head", SKIN],
        [side * 0.077, 1.648, -0.004, 0.006, 0.012, "head", SKIN],
      ],
      6,
    );
  }
  body.loft(
    "z",
    [
      [0, 1.558, 0.08, 0.022, 0.004, "head", 0x8f5a4e],
      [0, 1.558, 0.088, 0.018, 0.003, "head", 0x8f5a4e],
    ],
    6,
  );
}

function bodyGeometry(): BufferGeometry {
  const body = new Builder();
  torso(body);
  head(body);
  for (const side of [1, -1] as const) {
    legs(body, side);
    arms(body, side);
  }
  return body.build();
}

/** A soft dark patch, so that each sole meets the paving even where the sun's shadow is coarse. */
function contactShadow(): Mesh {
  const sides = 16;
  const position = [0, 0, 0];
  const color = [0, 0, 0, 0.55];
  const index: number[] = [];
  for (const [ring, alpha] of [
    [0.55, 0.4],
    [1, 0],
  ] as const) {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * TAU;
      position.push(Math.cos(a) * 0.14 * ring, 0, Math.sin(a) * 0.22 * ring);
      color.push(0, 0, 0, alpha);
    }
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    index.push(0, 1 + j, 1 + i);
    index.push(1 + i, 1 + j, 1 + sides + i);
    index.push(1 + j, 1 + sides + j, 1 + sides + i);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute(
    "color",
    new BufferAttribute(new Float32Array(color), 4),
  );
  geometry.setIndex(index);
  return new Mesh(
    geometry,
    new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
}

// ---------------------------------------------------------------- the gait

/** Metres covered by one full cycle, a step with each foot. */
export function strideAt(speed: number): number {
  const walk = 0.75 + 0.33 * Math.min(speed, 2);
  return walk + (3.5 - walk) * smoothstep(speed, 2.4, 6.2);
}

interface Foot {
  /** Ankle ahead of the hips, and height above the surface under the foot. */
  z: number;
  y: number;
  /** Toe down is positive, in radians. */
  pitch: number;
  planted: boolean;
}

/** The ankle when a flat foot at `z` is tipped about its ball (heel up) or its heel (toe up). */
function roll(z: number, pitch: number): { z: number; y: number } {
  const pivot = pitch > 0 ? BALL : -HEEL;
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  return {
    z: z + pivot - pivot * c + ANKLE * s,
    y: pivot * s + ANKLE * c,
  };
}

/** One foot at `f`, 0 to 1, through its cycle. On the ground it goes back as fast as the body goes on. */
function gaitFoot(f: number, speed: number): Foot {
  const run = smoothstep(speed, 2.4, 5);
  const stride = strideAt(speed);
  const duty = lerp(0.55, 0.23, run);
  const front = stride * duty * lerp(0.47, 0.4, run);
  const back = front - stride * duty;
  const heelUp = lerp(0.75, 1, run);
  const toeUp = lerp(0.3, 0.12, run);
  if (f < duty) {
    const t = f / duty;
    const pitch =
      t < 0.18
        ? -toeUp * (1 - smoothstep(t, 0, 0.18))
        : heelUp * Math.max((t - 0.5) / 0.5, 0) ** 1.3;
    return { ...roll(front - stride * f, pitch), pitch, planted: true };
  }
  const t = (f - duty) / (1 - duty);
  const from = roll(back, heelUp);
  const to = roll(front, -toeUp);
  // Leaves and lands moving back with the ground, so the foot neither skids nor stamps.
  const slope = -stride * (1 - duty);
  const t2 = t * t;
  const t3 = t2 * t;
  const z =
    (2 * t3 - 3 * t2 + 1) * from.z +
    (t3 - 2 * t2 + t) * slope +
    (3 * t2 - 2 * t3) * to.z +
    (t3 - t2) * slope;
  const up = Math.sin(Math.PI * t) ** 2;
  const kick = Math.sin(Math.PI * t ** 0.7) ** 2 * (1 - t * 0.55);
  return {
    z,
    y:
      lerp(from.y, to.y, smoothstep(t, 0, 1)) +
      lerp(0.05, 0.16, run) * up +
      0.3 * run * kick,
    pitch: lerp(heelUp * (1 + 0.3 * run), -toeUp, smoothstep(t, 0.1, 0.85)),
    planted: false,
  };
}

// ---------------------------------------------------------------- the figure

const X = new Vector3(1, 0, 0);

export interface Figure {
  object: Group;
  /** Follows the walker. `yaw` is the way the view faces, taken up when the walker is moved. */
  update(seconds: number, yaw: number): void;
}

export function createFigure(walker: Walker): Figure {
  const bones = {} as Record<Joint, Bone>;
  for (const name of NAMES) {
    const [parent, x, y, z] = JOINTS[name];
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    if (parent) {
      const [, px, py, pz] = JOINTS[parent];
      bone.position.sub(new Vector3(px, py, pz));
      bones[parent].add(bone);
    }
    bones[name] = bone;
  }
  const body = new SkinnedMesh(
    bodyGeometry(),
    new MeshLambertMaterial({ vertexColors: true }),
  );
  body.name = "body";
  body.castShadow = true;
  // The bounds of the bind pose do not follow the limbs; one person is cheap to draw anyway.
  body.frustumCulled = false;
  body.add(bones.hips);
  body.updateMatrixWorld(true);
  body.bind(new Skeleton(NAMES.map((name) => bones[name])));

  const object = new Group();
  const patches = [contactShadow(), contactShadow()] as const;
  object.add(body, ...patches);

  let lastX = Number.NaN;
  let lastY = 0;
  let lastZ = 0;
  let base = 0;
  let heading = 0;
  let phase = 0;
  let clock = 0;
  let speed = 0;
  let moving = 0;
  let air = 0;
  let rising = 0;
  let falling = 0;
  let landing = 0;

  /** The highest thing a foot can rest on at a spot, within a step of the walker. */
  const surface = (x: number, z: number): number => {
    const { land } = walker;
    const ground = land.groundAt(x, z);
    const built = land.surfaceAt(x, z, walker.y + STEP);
    return built === null ? ground : Math.max(ground, built);
  };

  const qHips = new Quaternion();
  const qThigh = new Quaternion();
  const qShin = new Quaternion();
  const basis = new Matrix4();
  const hip = new Vector3();
  const ankle = new Vector3();
  const reach = new Vector3();
  const bend = new Vector3();
  const knee = new Vector3();
  const axisX = new Vector3();
  const axisY = new Vector3();
  const axisZ = new Vector3();

  /** The turn that points a hanging bone along `down` with its front kept forwards. */
  function aimBone(out: Quaternion, down: Vector3): void {
    axisY.copy(down).normalize().negate();
    axisZ.set(0, 0, 1).addScaledVector(axisY, -axisY.z).normalize();
    axisX.crossVectors(axisY, axisZ);
    out.setFromRotationMatrix(basis.makeBasis(axisX, axisY, axisZ));
  }

  /** Bends one leg so that its ankle is at `ankle`, the knee to the front. */
  function solveLeg(side: "L" | "R", pitch: number): void {
    const thigh = bones[`thigh${side}`];
    hip.copy(thigh.position).applyQuaternion(qHips).add(bones.hips.position);
    reach.copy(ankle).sub(hip);
    const length = clamp(reach.length(), 0.25, LEG);
    reach.normalize();
    const cos = clamp(
      (THIGH * THIGH + length * length - SHIN * SHIN) / (2 * THIGH * length),
      -1,
      1,
    );
    bend.set(0, 0, 1).addScaledVector(reach, -reach.z).normalize();
    knee
      .copy(reach)
      .multiplyScalar(cos)
      .addScaledVector(bend, Math.sqrt(1 - cos * cos))
      .multiplyScalar(THIGH);
    aimBone(qThigh, knee);
    aimBone(qShin, reach.multiplyScalar(length).sub(knee));
    thigh.quaternion.copy(qHips).invert().multiply(qThigh);
    bones[`shin${side}`].quaternion.copy(qThigh).invert().multiply(qShin);
    bones[`foot${side}`].quaternion
      .copy(qShin)
      .invert()
      .multiply(qThigh.setFromAxisAngle(X, pitch));
  }

  function update(seconds: number, yaw: number): void {
    const { x, y, z, grounded } = walker;
    let dx = x - lastX;
    let dz = z - lastZ;
    let moved = Math.hypot(dx, dz);
    // Moved rather than walked: a link, a restart or the first frame.
    if (!(moved < 1.5 && Math.abs(y - lastY) < 3)) {
      heading = Math.PI - yaw;
      base = y;
      speed = moving = air = rising = falling = landing = dx = dz = moved = 0;
      lastY = y;
    }
    const climb = seconds > 0 ? (y - lastY) / seconds : 0;
    lastX = x;
    lastY = y;
    lastZ = z;
    clock += seconds;
    const toward = (now: number, goal: number, rate: number) => {
      const next = lerp(goal, now, Math.exp(-rate * seconds));
      return Math.abs(next - goal) < 1e-3 ? goal : next;
    };

    if (seconds > 0) speed = toward(speed, moved / seconds, 20);
    if (moved > 0.3 * seconds) {
      const turn = Math.atan2(dx, dz) - heading;
      heading +=
        Math.atan2(Math.sin(turn), Math.cos(turn)) *
        (1 - Math.exp(-12 * seconds));
    }
    moving = toward(moving, clamp(speed / 0.7, 0, 1), 10);
    if (grounded) {
      if (air > 0.5) landing = clamp(falling / 6, 0, 1);
      falling = 0;
    } else {
      falling = Math.max(falling, -climb);
      rising = climb;
    }
    air = toward(air, grounded ? 0 : 1, grounded ? 18 : 12);
    landing = toward(landing, 0, 7);
    if (grounded) phase = (phase + moved / strideAt(speed)) % 1;

    // Steps in the walker's height are eased for the body; the feet stay on the real surface.
    base = grounded ? clamp(toward(base, y, 14), y - 0.3, y + 0.3) : y;

    const run = smoothstep(speed, 2.4, 5);
    const go = moving * (1 - air);
    const breath = Math.sin(clock * 1.7);
    const cycle = phase * TAU;
    const duty = lerp(0.55, 0.23, run);
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    // Positive while rising: the knees come up. Negative: the legs reach for the ground.
    const tuck = smoothstep(rising, -5, 4);

    const feet = [1, -1].map((side) => {
      const step = gaitFoot((phase + (side > 0 ? 0 : 0.5)) % 1, speed);
      let fz = lerp(side > 0 ? 0.015 : -0.01, step.z, go);
      let fy = lerp(ANKLE, step.y, go);
      let pitch = step.pitch * go;
      const fx = side * lerp(0.105, lerp(0.085, 0.06, run), go);
      // A leading left leg in the air, the right one trailing.
      fz = lerp(fz, side > 0 ? 0.16 * tuck : -0.14 * tuck, air);
      fy = lerp(fy, ANKLE + (side > 0 ? 0.26 : 0.16) * tuck + 0.02, air);
      pitch = lerp(pitch, side > 0 ? 0.2 : 0.6, air);

      const wx = x + fx * cos + fz * sin;
      const wz = z - fx * sin + fz * cos;
      const under = surface(wx, wz);
      const lift = clamp(under - base, -0.45, 0.45) * (1 - air);
      // Lie along a slope; the edge of a stair step is not one.
      const toe = surface(wx + sin * 0.14, wz + cos * 0.14);
      const heel = surface(wx - sin * 0.06, wz - cos * 0.06);
      if (Math.abs(toe - heel) < 0.1) {
        pitch -= Math.atan2(toe - heel, 0.2) * (1 - air);
      }
      return { x: fx, y: fy + lift, z: fz, pitch, under, wx, wz, step };
    });

    // The hips ride as high as the walk wants and no higher than the feet allow.
    const mid = cycle - (duty / 2) * TAU;
    const bob = lerp(
      0.015 * Math.cos(2 * mid),
      -0.035 * Math.cos(2 * mid),
      run,
    );
    let height =
      lerp(0.945 + 0.003 * breath, lerp(0.925, 0.9, run) + bob, go) -
      0.17 * landing;
    for (const foot of feet) {
      const planted = go < 0.5 || foot.step.planted;
      if (!planted || air > 0.5) continue;
      const out = Math.hypot(foot.x * 0.3, foot.z);
      const most =
        foot.y + Math.sqrt(Math.max(LEG * LEG - out * out, 0.05)) + 0.03;
      height = Math.min(height, most);
    }
    height = Math.max(height, 0.55);

    const twist = Math.cos(cycle) * lerp(0.08, 0.16, run) * go;
    const lean = lerp(0.05, 0.2, run) * go + 0.22 * landing + 0.08 * air;
    bones.hips.position.set(Math.sin(cycle + 0.35) * 0.018 * go, height, 0);
    qHips.setFromAxisAngle(axisY.set(0, 1, 0), -twist);
    bones.hips.quaternion.copy(qHips);
    bones.spine.rotation.set(lean * 0.6, twist, 0);
    bones.chest.rotation.set(lean * 0.4 + 0.012 * breath, twist * 1.1, 0);
    bones.neck.rotation.set(-lean * 0.4, -twist * 0.6, 0);
    bones.head.rotation.set(
      -lean * 0.4 - 0.008 * breath,
      -twist * 0.6 + 0.06 * Math.sin(clock * 0.37) * (1 - moving),
      0,
    );

    for (const [i, side] of (["L", "R"] as const).entries()) {
      const s = i === 0 ? 1 : -1;
      // Opposite the leg on the same side.
      const swing = -s * Math.cos(cycle - 0.2);
      const forward =
        swing * lerp(0.42, 0.85, run) * go + 0.05 + (0.3 - s * 0.35) * air;
      const out = 0.06 + 0.05 * run * go + 0.45 * air + 0.004 * breath;
      const elbow =
        lerp(0.14, lerp(0.3 + 0.2 * swing, 1.45 + 0.25 * swing, run), go) +
        0.6 * air +
        0.3 * landing;
      bones[`arm${side}`].rotation.set(-forward, 0, s * out, "ZXY");
      bones[`forearm${side}`].rotation.set(-elbow, 0, 0);
      const foot = feet[i] as (typeof feet)[number];
      ankle.set(foot.x, foot.y, foot.z);
      solveLeg(side, foot.pitch);

      const patch = patches[i] as Mesh;
      const above = Math.max(base + foot.y - foot.under - ANKLE, 0);
      const local = foot.z + 0.045;
      patch.position.set(
        foot.x * cos + local * sin,
        foot.under - base + 0.006,
        -foot.x * sin + local * cos,
      );
      patch.rotation.y = heading;
      patch.scale.setScalar(Math.max(1 - above * 0.8, 0.25));
    }

    object.position.set(x, base, z);
    body.rotation.y = heading;
  }

  return { object, update };
}
