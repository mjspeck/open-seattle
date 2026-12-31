import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PartContext, Wall, WorldPart } from "./part.ts";
import {
  glyphPaths,
  type LetterBox,
  type Point,
  strokeGeometry,
} from "./sign-strokes.ts";

/**
 * Where the sign stands. Positions are metres in the local frame; `heading` is the grid bearing the
 * face looks along; heights are metres above the street. Measured from the USGS point cloud of 2021
 * (project WA_KingCo_1_2021): the frame's beams, the roof and the street. Read each to about 0.5 m.
 */
export const SIGN = { x: 63.5, z: -31.3, heading: 63, roof: 3.9, top: 13.95 };
/**
 * The "Farmers Market" board on the arcade front. Estimates: fitted by eye and by the camera angle of
 * one photo, with its distance taken from the canopy edge in the survey.
 */
export const BOARD = {
  x: 63.5,
  z: -43.7,
  heading: 53,
  width: 10.7,
  bottom: 3.9,
  top: 5.35,
};
/** A spot on the cobbles of Pike Place, clear of any roof, where the street height is read. */
const STREET = { x: 68, z: -47 };

/** Pixels per metre in the photo the layout was traced from. An estimate, matched to the survey. */
const SCALE = 125;
const across = (px: number): number => (px - 1023) / SCALE;
/** The frame's top beam is at row 130 of the photo. */
const up = (py: number): number => SIGN.top - (py - 130) / SCALE;

const word = (
  text: string,
  top: number,
  bottom: number,
  spans: [number, number][],
): LetterBox[] =>
  [...text].map((char, i) => {
    const [left, right] = spans[i] as [number, number];
    return {
      char,
      left: across(left),
      right: across(right),
      top: up(top),
      bottom: up(bottom),
    };
  });

/** The three lines of the rooftop sign, each letter boxed as in the photo. */
export const ROOF_LINES: LetterBox[][] = [
  word("PUBLIC", 78, 350, [
    [512, 658],
    [720, 870],
    [936, 1090],
    [1146, 1270],
    [1306, 1356],
    [1402, 1575],
  ]),
  word("MARKET", 460, 766, [
    [207, 392],
    [432, 603],
    [645, 800],
    [868, 1030],
    [1085, 1212],
    [1243, 1405],
  ]),
  word("CENTER", 862, 1134, [
    [450, 622],
    [686, 812],
    [873, 1032],
    [1078, 1245],
    [1290, 1416],
    [1478, 1620],
  ]),
];

/** "FARMERS MARKET", spaced along the board, in the board's own plane. */
export const BOARD_LINE: LetterBox[] = (() => {
  const text = "FARMERS MARKET";
  const widths = [...text].map((c) =>
    c === " " ? 0.38 : c === "M" ? 0.68 : 0.5,
  );
  const gap = 0.18;
  const total = widths.reduce((sum, w) => sum + w, 0) + gap * (text.length - 1);
  let x = -total / 2;
  const boxes: LetterBox[] = [];
  [...text].forEach((char, i) => {
    const w = widths[i] as number;
    if (char !== " ") {
      boxes.push({ char, left: x, right: x + w, bottom: 4.2, top: 5.05 });
    }
    x += w + gap;
  });
  return boxes;
})();

const CLOCK = { x: across(1632), y: up(597), radius: 225 / SCALE };

/** The angles of the hands for an instant, in radians clockwise from 12, on Seattle time. */
export function clockAngles(now: Date): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const read = (type: string): number =>
    Number(parts.find((p) => p.type === type)?.value);
  const minute = read("minute") + read("second") / 60;
  const hour = (read("hour") % 12) + minute / 60;
  return {
    hour: (hour / 12) * Math.PI * 2,
    minute: (minute / 60) * Math.PI * 2,
  };
}

/** Geometry gathered by material, so that the sign costs one draw call per material. */
class Batch {
  private readonly lists = new Map<MeshStandardMaterial, BufferGeometry[]>();

  add(material: MeshStandardMaterial, geometry: BufferGeometry): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    for (const name of Object.keys(flat.attributes)) {
      if (name !== "position" && name !== "normal") flat.deleteAttribute(name);
    }
    const list = this.lists.get(material);
    if (list) list.push(flat);
    else this.lists.set(material, [flat]);
  }

  meshes(): Mesh[] {
    return [...this.lists].map(([material, list]) => {
      const mesh = new Mesh(mergeGeometries(list), material);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
  }
}

/** A square bar from one point to another. */
function bar(from: Vector3, to: Vector3, thickness: number): BufferGeometry {
  const along = to.clone().sub(from);
  const box = new BoxGeometry(thickness, thickness, along.length());
  box.lookAt(along);
  const middle = from.clone().add(to).multiplyScalar(0.5);
  return box.translate(middle.x, middle.y, middle.z);
}

const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

function paint(color: number, glow = 0): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    roughness: 0.6,
    emissive: color,
    emissiveIntensity: glow,
  });
}

/** Red channel letters, each with a lit neon tube along the middle of its face. */
function neon(
  batch: Batch,
  letters: LetterBox[],
  stroke: number,
  face: number,
  body: MeshStandardMaterial,
  tube: MeshStandardMaterial,
): void {
  for (const letter of letters) {
    for (const path of glyphPaths(letter, stroke)) {
      batch.add(body, strokeGeometry(path, stroke, face - 0.2, face));
      batch.add(tube, strokeGeometry(path, stroke * 0.14, face, face + 0.05));
    }
  }
}

/** The open steel frame: posts, beams, braces, catwalks and the struts that hold it from behind. */
function frame(batch: Batch, steel: MeshStandardMaterial): void {
  // Just inside the roof of the hall below, which is open to view from underneath.
  const foot = SIGN.roof - 0.3;
  const beam = (a: Point, b: Point, thick: number, z = -0.12): void => {
    batch.add(
      steel,
      bar(v(across(a[0]), up(a[1]), z), v(across(b[0]), up(b[1]), z), thick),
    );
  };
  const beams: [number, number, number][] = [
    [130, 215, 1832],
    [322, 275, 1735],
    [498, 275, 1735],
    [750, 285, 1750],
    [968, 285, 1855],
    [1125, 285, 1750],
  ];
  for (const [y, left, right] of beams) beam([left, y], [right, y], 0.13);
  for (const x of [285, 1130, 1735]) {
    batch.add(
      steel,
      bar(v(across(x), foot, -0.2), v(across(x), up(120), -0.2), 0.2),
    );
    // A back leg and two ties make each post a triangle against the wind.
    batch.add(
      steel,
      bar(v(across(x), up(140), -0.25), v(across(x), foot, -3), 0.16),
    );
    for (const y of [500, 968]) {
      const h = up(y);
      const reach = -3 + 2.75 * ((h - foot) / (up(140) - foot));
      batch.add(steel, bar(v(across(x), h, -0.2), v(across(x), h, reach), 0.1));
    }
  }
  for (const x of [430, 575, 705, 850, 990, 1270, 1410, 1560]) {
    beam([x, 130], [x, 1125], 0.05);
  }
  beam([285, 140], [1130, 750], 0.07);
  beam([1130, 750], [1735, 1125], 0.07);
  beam([1735, 140], [1130, 750], 0.07);
  beam([1130, 750], [285, 1125], 0.07);
  for (const y of [375, 800, 1150]) {
    batch.add(
      steel,
      new BoxGeometry(12, 0.06, 0.45).translate(across(1023), up(y), -0.5),
    );
  }
}

/** The clock face, its ticks and numerals. */
function clockFace(
  batch: Batch,
  white: MeshStandardMaterial,
  black: MeshStandardMaterial,
  red: MeshStandardMaterial,
): void {
  const { x, y, radius } = CLOCK;
  batch.add(black, new CircleGeometry(radius, 60).translate(x, y, 0.1));
  batch.add(white, new CircleGeometry(radius * 0.94, 60).translate(x, y, 0.12));
  batch.add(
    black,
    new CircleGeometry(radius, 30).rotateY(Math.PI).translate(x, y, 0.09),
  );
  for (let i = 0; i < 60; i++) {
    const tick = new BoxGeometry(0.07, radius * 0.06, 0.02)
      .translate(0, radius * 0.97, 0)
      .rotateZ((-i / 60) * Math.PI * 2);
    if (i % 2 === 0) batch.add(white, tick.translate(x, y, 0.12));
  }
  for (let n = 1; n <= 12; n++) {
    const angle = (n / 12) * Math.PI * 2;
    const cx = x + Math.sin(angle) * radius * 0.76;
    const cy = y + Math.cos(angle) * radius * 0.76;
    const digits = String(n);
    [...digits].forEach((char, i) => {
      const w = char === "1" ? 0.11 : 0.18;
      const centre = cx + (i - (digits.length - 1) / 2) * 0.19;
      const box = {
        char,
        left: centre - w / 2,
        right: centre + w / 2,
        bottom: cy - 0.16,
        top: cy + 0.16,
      };
      for (const path of glyphPaths(box, 0.055)) {
        batch.add(red, strokeGeometry(path, 0.055, 0.12, 0.15));
      }
    });
  }
}

/** A hand that points at 12, with its short tail, turning about the origin. */
function hand(
  length: number,
  width: number,
  material: MeshStandardMaterial,
): Mesh {
  const tail = length * 0.3;
  // Wide near the middle and sharp at the tip.
  const corners: Point[] = [
    [-width * 0.35, -tail],
    [width * 0.35, -tail],
    [width / 2, length * 0.78],
    [0, length],
    [-width / 2, length * 0.78],
  ];
  const positions: number[] = [];
  for (let i = 1; i + 1 < corners.length; i++) {
    for (const [px, py] of [
      corners[0],
      corners[i],
      corners[i + 1],
    ] as Point[]) {
      positions.push(px, py, 0);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.computeVertexNormals();
  return new Mesh(geometry, material);
}

/** Places a group on the street, turned so that its +z looks along a grid heading. */
function place(
  group: Group,
  spot: { x: number; z: number; heading: number },
  ground: number,
): void {
  group.position.set(spot.x, ground, spot.z);
  group.rotation.y = Math.PI - (spot.heading * Math.PI) / 180;
}

/** The "Public Market Center" sign and clock at Pike Street, and the "Farmers Market" board beside it. */
export async function loadMarketSign(context: PartContext): Promise<WorldPart> {
  const ground = context.groundAt(STREET.x, STREET.z);
  const red = paint(0xb3101c, 0.3);
  const tube = paint(0xff4438, 1.3);
  const steel = paint(0x17181a);
  const white = paint(0xeeeae2, 0.45);
  const black = paint(0x1b1b1d);
  const green = paint(0x2f5c49);

  const sign = new Group();
  sign.name = "public-market-center";
  place(sign, SIGN, ground);
  const roof = new Batch();
  neon(roof, ROOF_LINES.flat(), 0.37, 0.25, red, tube);
  frame(roof, steel);
  clockFace(roof, white, black, red);
  sign.add(...roof.meshes());

  const hands = [hand(1.08, 0.2, red), hand(1.55, 0.15, red)] as const;
  hands.forEach((mesh, i) => {
    mesh.position.set(CLOCK.x, CLOCK.y, 0.18 + i * 0.02);
    sign.add(mesh);
  });
  const hub = new Mesh(
    new CircleGeometry(0.13, 16).translate(CLOCK.x, CLOCK.y, 0.22),
    red,
  );
  sign.add(hub);

  const board = new Group();
  board.name = "farmers-market";
  place(board, BOARD, ground);
  const front = new Batch();
  const height = BOARD.top - BOARD.bottom;
  const middle = (BOARD.top + BOARD.bottom) / 2;
  front.add(
    white,
    new BoxGeometry(BOARD.width, height, 0.2).translate(0, middle, -0.1),
  );
  for (const y of [BOARD.bottom, BOARD.top]) {
    front.add(
      green,
      new BoxGeometry(BOARD.width, 0.18, 0.3).translate(0, y, -0.08),
    );
  }
  const posts = [-BOARD.width / 2, 0, BOARD.width / 2];
  for (const x of posts) {
    front.add(
      green,
      new BoxGeometry(0.45, BOARD.top + 0.3, 0.45).translate(
        x,
        (BOARD.top + 0.3) / 2,
        -0.1,
      ),
    );
  }
  neon(front, BOARD_LINE, 0.11, 0.12, red, tube);
  board.add(...front.meshes());

  // The posts of the board stand on the pavement, so the walker must go round them.
  board.updateMatrixWorld();
  const walls: Wall[] = posts.map((x) => {
    const a = board.localToWorld(v(x - 0.22, 0, -0.1));
    const b = board.localToWorld(v(x + 0.22, 0, -0.1));
    return {
      x1: a.x,
      z1: a.z,
      x2: b.x,
      z2: b.z,
      bottom: ground,
      top: ground + 3,
    };
  });
  // The board is above head height, but the camera behind the walker must not end up inside it.
  const left = board.localToWorld(v(-BOARD.width / 2, 0, -0.1));
  const right = board.localToWorld(v(BOARD.width / 2, 0, -0.1));
  walls.push({
    x1: left.x,
    z1: left.z,
    x2: right.x,
    z2: right.z,
    bottom: ground + BOARD.bottom,
    top: ground + BOARD.top,
  });

  const object = new Group();
  object.name = "market-sign";
  object.add(sign, board);

  const update = (): void => {
    const angles = clockAngles(new Date());
    hands[0].rotation.z = -angles.hour;
    hands[1].rotation.z = -angles.minute;
  };
  update();

  return { object, walls, update };
}
