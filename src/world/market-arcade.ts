/**
 * The open halls of the Market along the west side of Pike Place, the corner under the sign and the
 * Main Arcade, with the awnings of the Corner Market across the street. pipeline/buildings.py cuts the City's
 * blocks down to the street floor here, and this part stands on what is left.
 *
 * Places and roof heights follow the City outlines and the lidar. Post spacing, hall depth, stalls,
 * lamps and colours are estimates, drawn by eye from photos.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { PartContext, Wall, WorldPart } from "./part.ts";

type Point = [number, number];

/*
 * The arcade's own axes: s runs along its street edge from the corner towards Virginia Street, and
 * d runs from that edge into the Market. ARCADE in pipeline/buildings.py uses the same numbers.
 */
const ORIGIN: Point = [73, -37];
const ALONG: Point = [-0.7308, -0.6826];
const IN: Point = [-0.6826, 0.7308];
export const at = (s: number, d: number): Point => [
  ORIGIN[0] + ALONG[0] * s + IN[0] * d,
  ORIGIN[1] + ALONG[1] * s + IN[1] * d,
];
/** Where the corner hall ends and the long arcade begins, and where the arcade ends. */
export const HALL = 12.5;
export const END = 124;
export const DEPTH = 7;
/** The floor under the sign, anticlockwise in (x, z). */
export const CORNER: Point[] = [
  at(HALL, 0),
  [72, -37.4],
  [74, -35],
  [74, -31],
  [70.5, -24.5],
  [62, -20],
  at(HALL, 14),
];
/** Heights above the floor. The roof under the sign must stay below the "Farmers Market" board. */
const CEILING = 3.45;
const LOW_ROOF = 3.8;
const HIGH_ROOF = 4.7;
/** Past this the arcade has its row of high windows; before it, the board stands on the edge. */
const CLERESTORY = 20.5;
const BAY = 4.3;
/** The floor lies as high as the sidewalk beside it. */
const PAVING = 0.19;
const STEP_S = 4;

const GREEN = 0x2f5c49;
const DARK_GREEN = 0x1f3f33;
const CREAM = 0xd9d0b4;
const WOOD = 0x7a5536;
const RED = 0xa72a22;
const WHITE = 0xeeeae0;
const SHADE = 0x24262a;
/** Weathered tar, the first of the roof greys in buildings.ts. */
const ROOF = 0x6f6d69;
const PRODUCE = [
  0xc4231c, 0xe8741a, 0xf0c419, 0x4f8f2f, 0x8a1f4d, 0x9cc23c, 0x6b2b6e,
];
const FLOWERS = [0xe0457b, 0xf2d21f, 0xf4f1ea, 0x8b4fbf, 0xe86a1c, 0xc8202c];

/** A steady stand-in for chance, so that every visitor sees the same stalls. */
const chance = (n: number): number => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

/** Every fixed shape in one geometry, coloured by vertex, so that it costs one draw call. */
class Batch {
  private readonly list: BufferGeometry[] = [];

  add(colour: number, geometry: BufferGeometry, glow = 0.18): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.deleteAttribute("uv");
    const count = flat.getAttribute("position").count;
    const { r, g, b } = new Color(colour);
    const colours = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colours.set([r, g, b], i * 3);
    flat.setAttribute("color", new BufferAttribute(colours, 3));
    flat.setAttribute(
      "glow",
      new BufferAttribute(new Float32Array(count).fill(glow), 1),
    );
    this.list.push(flat);
  }

  mesh(): Mesh {
    // Upright bands and ceilings are single sheets, seen from both sides.
    const material = new MeshLambertMaterial({
      vertexColors: true,
      side: DoubleSide,
    });
    // What is under the roof glows a little, or the roof's shadow would turn it black.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float glow;\nvarying float vGlow;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvGlow = glow;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vGlow;")
        .replace(
          "#include <emissivemap_fragment>",
          "#include <emissivemap_fragment>\ntotalEmissiveRadiance = diffuseColor.rgb * vGlow;",
        );
    };
    const mesh = new Mesh(mergeGeometries(this.list), material);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

/** A box given in the arcade's axes: `length` along s, `width` along d. */
function block(
  s: number,
  d: number,
  y: number,
  length: number,
  height: number,
  width: number,
): BoxGeometry {
  const [x, z] = at(s, d);
  return new BoxGeometry(length, height, width)
    .rotateY(Math.atan2(-ALONG[1], ALONG[0]))
    .translate(x, y, z) as BoxGeometry;
}

function upright(
  [x, z]: Point,
  bottom: number,
  top: number,
  radius: number,
): CylinderGeometry {
  return new CylinderGeometry(radius, radius, top - bottom, 10).translate(
    x,
    (bottom + top) / 2,
    z,
  ) as CylinderGeometry;
}

/** A flat polygon at one height, facing up or down. */
function slab(points: Point[], y: (p: Point) => number, up = true): number[] {
  const out: number[] = [];
  for (let i = 1; i + 1 < points.length; i++) {
    let [a, b, c] = [points[0], points[i], points[i + 1]] as [
      Point,
      Point,
      Point,
    ];
    const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (turn > 0 === up) [b, c] = [c, b];
    for (const p of [a, b, c]) out.push(p[0], y(p), p[1]);
  }
  return out;
}

function geometryOf(positions: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.computeVertexNormals();
  return geometry;
}

/** Upright faces along a line, seen from both sides. */
function band(
  points: Point[],
  bottom: (p: Point) => number,
  top: (p: Point) => number,
): number[] {
  const out: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    const corners: [Point, number][] = [
      [a, bottom(a)],
      [b, bottom(b)],
      [b, top(b)],
      [a, bottom(a)],
      [b, top(b)],
      [a, top(a)],
    ];
    for (const [p, y] of corners) out.push(p[0], y, p[1]);
  }
  return out;
}

/** Square floor tiles with a grout line. Their size, 0.3 m, is an estimate. */
function tiles(): MeshLambertMaterial {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const grout = x % 16 < 1 || y % 16 < 1;
      const shade = ((Math.floor(x / 16) * 7 + Math.floor(y / 16) * 3) % 4) * 7;
      const rgb = grout
        ? [104, 96, 88]
        : [150 + shade, 118 + shade, 96 + shade];
      data.set([...rgb, 255], (y * size + x) * 4);
    }
  }
  const map = new DataTexture(data, size, size);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return new MeshLambertMaterial({ map });
}

/** Many small things of one shape, each with its own place and colour. */
class Scatter {
  private readonly places: [number, number, number, number][] = [];

  add(s: number, d: number, y: number, colour: number): void {
    const [x, z] = at(s, d);
    this.places.push([x, y, z, colour]);
  }

  mesh(geometry: BufferGeometry): InstancedMesh {
    const material = new MeshLambertMaterial({ emissive: 0x151008 });
    const mesh = new InstancedMesh(geometry, material, this.places.length);
    const matrix = new Matrix4();
    const colour = new Color();
    this.places.forEach(([x, y, z, hex], i) => {
      mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z));
      mesh.setColorAt(i, colour.setHex(hex));
    });
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** A collision wall between two points of the plan. */
function wall(a: Point, b: Point, bottom: number, top: number): Wall {
  return { x1: a[0], z1: a[1], x2: b[0], z2: b[1], bottom, top };
}

/** The height of the floor along the arcade, taken from the street beside it. */
export function floorProfile(
  groundAt: (x: number, z: number) => number,
): (s: number) => number {
  const count = Math.ceil((END - HALL) / STEP_S);
  const heights = Array.from({ length: count + 1 }, (_, i) => {
    const [x, z] = at(Math.min(HALL + i * STEP_S, END), -4);
    return groundAt(x, z) + PAVING;
  });
  return (s) => {
    const t = Math.min(Math.max((s - HALL) / STEP_S, 0), count);
    const i = Math.min(Math.floor(t), count - 1);
    const a = heights[i] as number;
    return a + ((heights[i + 1] as number) - a) * (t - i);
  };
}

function inside([x, z]: Point, ring: Point[]): boolean {
  let within = false;
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length] as Point;
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) {
      within = !within;
    }
  });
  return within;
}

interface Build {
  batch: Batch;
  produce: Scatter;
  blooms: Scatter;
  walls: Wall[];
}

/** A green post with its base and cap, as under the Market's canopies. */
function post(
  { batch, walls }: Build,
  spot: Point,
  bottom: number,
  top: number,
): void {
  const [x, z] = spot;
  batch.add(GREEN, upright(spot, bottom, top, 0.13));
  batch.add(DARK_GREEN, upright(spot, bottom, bottom + 0.35, 0.19));
  batch.add(
    DARK_GREEN,
    new BoxGeometry(0.42, 0.18, 0.42).translate(x, top - 0.09, z),
  );
  walls.push(
    wall([x - 0.1, z], [x + 0.1, z], bottom, top),
    wall([x, z - 0.1], [x, z + 0.1], bottom, top),
  );
}

/** A lamp on a rod, with a green enamel shade and a lit bulb. */
function lamp(batch: Batch, s: number, d: number, ceiling: number): void {
  const [x, z] = at(s, d);
  batch.add(SHADE, upright([x, z], ceiling - 0.6, ceiling, 0.015));
  batch.add(
    DARK_GREEN,
    new ConeGeometry(0.24, 0.18, 12, 1, true).translate(x, ceiling - 0.66, z),
  );
  batch.add(
    0xfff1c4,
    new SphereGeometry(0.09, 8, 6).translate(x, ceiling - 0.74, z),
    1,
  );
}

/** A produce counter: a wooden front, a sloped bed of fruit and price cards. */
function greengrocer(
  build: Build,
  s: number,
  length: number,
  floor: number,
  seed: number,
): void {
  const { batch, produce } = build;
  batch.add(WOOD, block(s, 4.95, floor + 0.4, length, 0.8, 1.3));
  batch.add(DARK_GREEN, block(s, 4.28, floor + 0.78, length, 0.1, 0.06));
  const columns = Math.floor((length - 0.2) / 0.15);
  for (let column = 0; column < columns; column++) {
    const x = s - length / 2 + 0.17 + column * 0.15;
    // Fruit lies in patches, one kind to each.
    const kind = Math.floor(chance(seed + Math.floor(column / 4)) * 7);
    for (let row = 0; row < 8; row++) {
      const colour = PRODUCE[(kind + Math.floor(row / 4) * 3) % 7] as number;
      produce.add(x, 4.38 + row * 0.15, floor + 0.86 + row * 0.055, colour);
    }
  }
  for (let card = 0; card < 3; card++) {
    const x = s - length / 3 + (card * length) / 3;
    batch.add(WHITE, block(x, 4.55, floor + 1.15, 0.26, 0.2, 0.02), 0.4);
    batch.add(RED, block(x, 4.536, floor + 1.15, 0.16, 0.05, 0.02), 0.4);
  }
}

/** A flower stall: white buckets in two steps, full of bunches. */
function florist(
  build: Build,
  s: number,
  length: number,
  floor: number,
  seed: number,
): void {
  const { batch, blooms } = build;
  batch.add(WOOD, block(s, 5.15, floor + 0.25, length, 0.5, 0.8));
  const count = Math.floor(length / 0.42);
  for (let i = 0; i < count; i++) {
    for (const [d, lift] of [
      [4.45, 0],
      [5.05, 0.5],
    ] as const) {
      const x = s - length / 2 + 0.24 + i * 0.42;
      batch.add(
        WHITE,
        upright(at(x, d), floor + lift, floor + lift + 0.45, 0.14),
      );
      const n = seed + i + lift * 100;
      const colour = FLOWERS[Math.floor(chance(n) * 6)] as number;
      for (let head = 0; head < 9; head++) {
        const ax = chance(n + head) - 0.5;
        const ad = chance(n - head) - 0.5;
        const ay = chance(n * 2 + head);
        blooms.add(
          x + ax * 0.32,
          d + ad * 0.32,
          floor + lift + 0.6 + ay * 0.28,
          head < 7 ? colour : 0x3f7a33,
        );
      }
    }
  }
}

/** The long arcade: posts, beam, roof, high windows, back wall, stalls and lamps. */
function mainArcade(build: Build, floor: (s: number) => number): void {
  const { batch, walls } = build;
  const bays = Math.round((END - HALL) / BAY);
  const bay = (END - HALL) / bays;
  for (let i = 0; i < bays; i++) {
    const s0 = HALL + i * bay;
    const s = s0 + bay / 2;
    const y = floor(s);
    const high = s > CLERESTORY;
    const roof = y + (high ? HIGH_ROOF : LOW_ROOF);
    const long = bay + 0.06;

    post(build, at(s0 + bay, 0.3), floor(s0 + bay) - 0.1, y + CEILING - 0.2);
    batch.add(GREEN, block(s, 0.25, y + CEILING, long, 0.4, 0.22));
    batch.add(CREAM, block(s, 3.5, y + CEILING + 0.12, long, 0.14, 7), 0.45);
    batch.add(ROOF, block(s, 3.55, roof, long, 0.12, 7.3), 0);
    batch.add(DARK_GREEN, block(s, 0, roof + 0.02, long, 0.18, 0.2), 0.1);
    if (high) {
      // A cream band with a row of small-paned windows, under the roof's edge.
      const middle = (y + CEILING + roof) / 2;
      const height = roof - y - CEILING - 0.2;
      batch.add(CREAM, block(s, 0.2, middle, long, height, 0.12), 0.1);
      for (let pane = 0; pane < 4; pane++) {
        const x = s0 + ((pane + 0.5) * bay) / 4;
        batch.add(
          DARK_GREEN,
          block(x, 0.13, middle, bay / 4 - 0.14, height * 0.66, 0.04),
        );
        batch.add(
          0x8fb0b8,
          block(x, 0.1, middle, bay / 4 - 0.28, height * 0.5, 0.02),
        );
      }
    } else {
      batch.add(CREAM, block(s, 0.14, y + CEILING + 0.06, long, 0.16, 0.04));
    }

    // Back wall with a dark stall opening and a painted board over it.
    const back = DEPTH - 0.1;
    batch.add(CREAM, block(s, back, y + 1.75, long, 3.6, 0.2), 0.25);
    batch.add(SHADE, block(s, back - 0.11, y + 1.3, bay - 0.7, 2.2, 0.03));
    const board = [RED, DARK_GREEN, 0x23456b, 0xc9962a][i % 4] as number;
    batch.add(
      board,
      block(s, back - 0.14, y + 2.8, bay - 0.9, 0.55, 0.04),
      0.35,
    );
    batch.add(
      WHITE,
      block(s, back - 0.17, y + 2.8, bay - 1.8, 0.12, 0.02),
      0.45,
    );
    for (const shelf of [1.1, 1.7]) {
      batch.add(WOOD, block(s, back - 0.25, y + shelf, bay - 0.8, 0.06, 0.3));
      for (let jar = 0; jar < 8; jar++) {
        const x = s0 + 0.6 + (jar * (bay - 1.2)) / 7;
        const colour = PRODUCE[(i + jar) % 7] as number;
        batch.add(
          colour,
          block(x, back - 0.27, y + shelf + 0.16, 0.2, 0.26, 0.2),
        );
      }
    }

    // One bay in four is left open, as a way through.
    if (i % 4 !== 3) {
      const length = bay - 0.7;
      if (i % 3 === 1) florist(build, s, length, y, i * 31);
      else greengrocer(build, s, length, y, i * 17);
      walls.push(
        wall(at(s - length / 2, 4.3), at(s + length / 2, 4.3), y, y + 1.3),
      );
      for (const end of [s - length / 2, s + length / 2]) {
        walls.push(wall(at(end, 4.3), at(end, 5.6), y, y + 1.3));
      }
      // A striped valance over the stall, on the beam that carries its lamps.
      for (let stripe = 0; stripe < 8; stripe++) {
        batch.add(
          stripe % 2 ? WHITE : GREEN,
          block(
            s - length / 2 + ((stripe + 0.5) * length) / 8,
            4.2,
            y + 2.75,
            length / 8,
            0.32,
            0.05,
          ),
          0.3,
        );
      }
      batch.add(SHADE, block(s, 4.2, y + 2.95, bay, 0.1, 0.1));
    }
    lamp(batch, s0 + bay * 0.3, 2.3, y + CEILING);
    lamp(batch, s0 + bay * 0.75, 3.9, y + CEILING);
    walls.push(
      wall(at(s0, back - 0.1), at(s0 + bay, back - 0.1), y - 1, y + HIGH_ROOF),
    );
  }
  const y = floor(END);
  batch.add(CREAM, block(END + 0.1, 3.5, y + 1.75, 0.2, 3.6, 7), 0.25);
  walls.push(wall(at(END, 0), at(END, DEPTH), y - 1, y + HIGH_ROOF));
}

/** The fish counter under the sign: a bed of ice with a row of salmon and crab. */
function fishCounter(build: Build, floor: number): void {
  const { batch, walls } = build;
  batch.add(WHITE, block(6, 8.2, floor + 0.4, 5.6, 0.8, 1.4), 0.3);
  batch.add(RED, block(6, 7.48, floor + 0.55, 5.6, 0.34, 0.04), 0.35);
  batch.add(0xdfeaf0, block(6, 8.2, floor + 0.84, 5.4, 0.1, 1.25), 0.45);
  for (let i = 0; i < 24; i++) {
    const s = 3.6 + (i % 12) * 0.43;
    const d = i < 12 ? 7.9 : 8.5;
    const colour = [0x9aa8b4, 0xd9735c, 0x71808c][i % 3] as number;
    batch.add(colour, block(s, d, floor + 0.94, 0.17, 0.1, 0.52), 0.3);
  }
  batch.add(WOOD, block(6, 10.6, floor + 1, 6, 2, 0.3));
  batch.add(RED, block(6, 10.4, floor + 2.5, 5, 0.6, 0.1), 0.4);
  batch.add(WHITE, block(6, 10.34, floor + 2.5, 3.8, 0.14, 0.02), 0.5);
  walls.push(
    wall(at(3.2, 7.5), at(8.8, 7.5), floor, floor + 1.3),
    wall(at(3.2, 7.5), at(3.2, 10.7), floor, floor + 2),
    wall(at(8.8, 7.5), at(8.8, 10.7), floor, floor + 2),
    wall(at(3, 10.6), at(9, 10.6), floor, floor + 2),
  );
}

/** Rachel, the bronze pig at the corner: about life size, built of simple solids. */
function pig(build: Build, floor: number): void {
  const bronze = 0x8a6a3a;
  const { batch, walls } = build;
  const [x, z] = at(1.6, 2);
  const turn = Math.atan2(IN[1], -IN[0]);
  const part = (g: BufferGeometry, px: number, py: number, pz = 0): void => {
    g.translate(px, py, pz).rotateY(turn).translate(x, floor, z);
    batch.add(bronze, g, 0.2);
  };
  part(new SphereGeometry(0.34, 14, 10).scale(1.5, 1, 1), 0, 0.62);
  part(new SphereGeometry(0.22, 12, 8), 0.55, 0.76);
  part(
    new CylinderGeometry(0.09, 0.1, 0.16, 10).rotateZ(Math.PI / 2),
    0.78,
    0.73,
  );
  for (const side of [-0.14, 0.14]) {
    part(new ConeGeometry(0.07, 0.16, 6), 0.52, 0.98, side);
    for (const along of [-0.28, 0.28]) {
      part(new CylinderGeometry(0.07, 0.055, 0.4, 8), along, 0.2, side);
    }
  }
  walls.push(wall(at(1.6, 1.5), at(1.6, 2.5), floor, floor + 1));
}

/** The hall under the sign: roof, posts round its open sides, the fish counter and the pig. */
function cornerHall(build: Build, floor: number): number[] {
  const { batch, walls } = build;
  const ceiling = floor + CEILING;
  const top = floor + LOW_ROOF;
  batch.add(CREAM, geometryOf(slab(CORNER, () => ceiling, false)), 0.45);
  batch.add(ROOF, geometryOf(slab(CORNER, () => top)), 0);
  const open = CORNER.slice(0, 6);
  batch.add(
    GREEN,
    geometryOf(
      band(
        open,
        () => ceiling - 0.2,
        () => top,
      ),
    ),
    0.2,
  );
  // The sides away from the street are walled.
  const closed: Point[] = [...CORNER.slice(5), CORNER[0] as Point];
  batch.add(
    CREAM,
    geometryOf(
      band(
        closed.slice(0, 2),
        () => floor,
        () => ceiling,
      ),
    ),
    0.2,
  );
  walls.push(wall(closed[0] as Point, closed[1] as Point, floor - 1, top));
  walls.push(wall(at(HALL, DEPTH), at(HALL, 14), floor - 1, top));
  batch.add(CREAM, block(HALL, 10.5, floor + 1.75, 0.2, 3.6, 7), 0.2);
  // A green edge board on the open sides.
  for (let i = 1; i < open.length; i++) {
    const [ax, az] = open[i - 1] as Point;
    const [bx, bz] = open[i] as Point;
    const length = Math.hypot(bx - ax, bz - az);
    const bays = Math.max(1, Math.round(length / 4));
    for (let k = 0; k < bays; k++) {
      // The board's own posts hold the first stretch.
      if (i === 1 && k < bays - 1) continue;
      const t = (k + 1) / bays;
      post(
        build,
        [ax + (bx - ax) * t, az + (bz - az) * t],
        floor - 0.1,
        ceiling - 0.2,
      );
    }
  }
  post(build, at(5.5, 0.4), floor - 0.1, ceiling - 0.2);
  for (const s of [1, 5, 9]) {
    for (const d of [3, 6.5]) lamp(batch, s, d, ceiling);
  }
  fishCounter(build, floor);
  pig(build, floor);
  // Below the floor, down to the street, where no block of the City's is left.
  const skirt = [...open];
  return band(
    skirt,
    () => floor - 5,
    () => floor,
  );
}

/**
 * Awnings over the shops of the Corner Market, across Pike Place. They follow the City outline's
 * front, about 15 m from the arcade's edge; their height and stripes are estimates.
 */
function cornerMarket(
  { batch }: Build,
  groundAt: (x: number, z: number) => number,
): void {
  const bay = 6.4;
  for (let i = 0; i < 8; i++) {
    const s0 = 17 + i * bay;
    const s = s0 + bay / 2;
    const y = groundAt(...at(s, -11)) + 3.3;
    batch.add(GREEN, block(s, -14.6, y + 0.1, bay + 0.05, 0.2, 4.6));
    batch.add(DARK_GREEN, block(s, -12.3, y + 0.2, bay + 0.05, 0.45, 0.14));
    for (let stripe = 0; stripe < 10; stripe++) {
      const x = s0 + ((stripe + 0.5) * bay) / 10;
      const colour = stripe % 2 ? WHITE : GREEN;
      batch.add(colour, block(x, -12.25, y - 0.22, bay / 10, 0.42, 0.06), 0.25);
    }
  }
}

export async function loadMarketArcade(
  context: PartContext,
): Promise<WorldPart> {
  const floor = floorProfile(context.groundAt);
  const hall = floor(HALL);
  const build: Build = {
    batch: new Batch(),
    produce: new Scatter(),
    blooms: new Scatter(),
    walls: [],
  };

  const paved: number[] = slab(CORNER, () => hall);
  for (let s = HALL; s < END; s += STEP_S) {
    const next = Math.min(s + STEP_S, END);
    const ends: Point[] = [
      at(s, 0),
      at(next, 0),
      at(next, DEPTH),
      at(s, DEPTH),
    ];
    const heights = [floor(s), floor(next), floor(next), floor(s)];
    paved.push(...slab(ends, (p) => heights[ends.indexOf(p)] as number));
  }
  const paving = geometryOf(paved);
  const uv = new Float32Array((paved.length / 3) * 2);
  // Four tiles of 0.3 m to one repeat of the picture.
  for (let i = 0; i < uv.length / 2; i++) {
    uv[i * 2] = (paved[i * 3] as number) / 1.2;
    uv[i * 2 + 1] = (paved[i * 3 + 2] as number) / 1.2;
  }
  paving.setAttribute("uv", new BufferAttribute(uv, 2));
  const floorMesh = new Mesh(paving, tiles());
  floorMesh.receiveShadow = true;

  const skirt = cornerHall(build, hall);
  mainArcade(build, floor);
  cornerMarket(build, context.groundAt);
  const front: Point[] = [];
  for (let s = HALL; s < END; s += STEP_S) front.push(at(s, 0));
  front.push(at(END, 0));
  const sOf = ([x, z]: Point): number =>
    (x - ORIGIN[0]) * ALONG[0] + (z - ORIGIN[1]) * ALONG[1];
  skirt.push(
    ...band(
      front,
      (p) => floor(sOf(p)) - 5,
      (p) => floor(sOf(p)),
    ),
  );
  const base = new Mesh(
    geometryOf(skirt),
    new MeshLambertMaterial({ color: 0x55483f, side: DoubleSide }),
  );

  const object = new Group();
  object.name = "market-arcade";
  object.add(
    floorMesh,
    base,
    build.batch.mesh(),
    build.produce.mesh(new IcosahedronGeometry(0.085, 0)),
    build.blooms.mesh(new IcosahedronGeometry(0.075, 0)),
  );

  return {
    object,
    walls: build.walls,
    surfaceAt(x, z, maxY) {
      const s = sOf([x, z]);
      const d = (x - ORIGIN[0]) * IN[0] + (z - ORIGIN[1]) * IN[1];
      let height: number | null = null;
      if (s >= HALL && s <= END && d >= 0 && d <= DEPTH) height = floor(s);
      else if (inside([x, z], CORNER)) height = hall;
      return height !== null && height <= maxY ? height : null;
    },
  };
}
