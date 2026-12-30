/** Streets, sidewalks, curbs, paint and stairs, from `public/data/streets.json`. */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshLambertMaterial,
  type MeshLambertMaterialParameters,
  RepeatWrapping,
  SRGBColorSpace,
} from "three";
import {
  coverage,
  drapePolygons,
  type Lift,
  type Rings,
  refine,
} from "./drape.ts";
import type { PartContext, WorldPart } from "./part.ts";
import {
  along,
  layStair,
  type Point,
  type Stair,
  type StairRecord,
  stairsSurfaceAt,
} from "./stairs.ts";

export interface StreetData {
  areas: { road: Rings[]; brick: Rings[]; sidewalk: Rings[] };
  curbs: Point[][];
  yellow: Point[][];
  white: Point[][];
  crosswalks: Point[][];
  stairs: StairRecord[];
}

/** Metres above the bare ground, so nothing flickers against it. */
const ROAD = 0.08;
const PAINT = 0.12;
const WALK = 0.18;

type Vec = [number, number, number];

function quad(out: number[], a: Vec, b: Vec, c: Vec, d: Vec): void {
  out.push(...a, ...b, ...c, ...a, ...c, ...d);
}

function mesh(
  positions: number[],
  options: MeshLambertMaterialParameters,
  uvScale?: number,
): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  if (uvScale) {
    const uv = new Float32Array((positions.length / 3) * 2);
    for (let i = 0; i < uv.length / 2; i++) {
      uv[i * 2] = (positions[i * 3] as number) / uvScale;
      uv[i * 2 + 1] = (positions[i * 3 + 2] as number) / uvScale;
    }
    geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  }
  geometry.computeVertexNormals();
  const result = new Mesh(geometry, new MeshLambertMaterial(options));
  // Surfaces lying on the ground cast nothing worth a second draw; stairs turn it on.
  result.castShadow = false;
  result.receiveShadow = true;
  return result;
}

/** A surface lying on the ground; the offset settles ties with the terrain. */
function flat(color: number, order: number): MeshLambertMaterialParameters {
  return {
    color,
    polygonOffset: true,
    polygonOffsetFactor: -order,
    polygonOffsetUnits: -order * 4,
  };
}

/** A running-bond brick pattern, four courses of two bricks. */
function brickTexture(): DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const course = Math.floor(y / 16);
      const shifted = (x + (course % 2) * 16) % size;
      const mortar = y % 16 < 2 || shifted % 32 < 2;
      const shade = ((course * 3 + Math.floor(shifted / 32) * 5) % 4) * 9;
      const rgb = mortar ? [150, 140, 128] : [142 + shade, 72 + shade / 2, 56];
      data.set([...rgb, 255], (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Painted lines as ribbons, cut like the road so they stay on top of it. */
function ribbons(lines: Point[][], width: number, lift: Lift): number[] {
  const quads: Rings[] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1] as Point;
      const [bx, bz] = line[i] as Point;
      const length = Math.hypot(bx - ax, bz - az) || 1;
      const sx = (-(bz - az) / length) * (width / 2);
      const sz = ((bx - ax) / length) * (width / 2);
      quads.push([
        [
          [ax - sx, az - sz],
          [ax + sx, az + sz],
          [bx + sx, bz + sz],
          [bx - sx, bz - sz],
        ],
      ]);
    }
  }
  return drapePolygons(quads, lift);
}

/** The upright faces between road and sidewalk. */
function curbFaces(lines: Point[][], groundAt: Lift): number[] {
  const out: number[] = [];
  for (const line of lines) {
    const points = refine(line);
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1] as Point;
      const [bx, bz] = points[i] as Point;
      const a = groundAt(ax, az);
      const b = groundAt(bx, bz);
      quad(
        out,
        [ax, a, az],
        [bx, b, bz],
        [bx, b + WALK, bz],
        [ax, a + WALK, az],
      );
    }
  }
  return out;
}

/** A box standing on a four-cornered footprint, without its underside. */
function prism(
  out: number[],
  foot: Point[],
  bottom: number,
  top: number[],
): void {
  const corner = (i: number, y: number): Vec => {
    const [x, z] = foot[i % 4] as Point;
    return [x, y, z];
  };
  const y = (i: number): number => top[i % 4] as number;
  quad(out, corner(0, y(0)), corner(1, y(1)), corner(2, y(2)), corner(3, y(3)));
  for (let i = 0; i < 4; i++) {
    quad(
      out,
      corner(i, bottom),
      corner(i + 1, bottom),
      corner(i + 1, y(i + 1)),
      corner(i, y(i)),
    );
  }
}

/** The solid steps of one stair, and its rails. */
function stairGeometry(
  stair: Stair,
  groundAt: Lift,
  steps: number[],
  rails: number[],
): void {
  const { path, heights, tread, length, record } = stair;
  const half = record.width / 2;
  const side = (s: number, offset: number): Point => {
    const { x, z, dx, dz } = along(path, s);
    return [x - dz * offset, z + dx * offset];
  };
  heights.forEach((height, i) => {
    const s0 = i * tread;
    const s1 = Math.min(length, s0 + tread);
    const foot = [
      side(s0, -half),
      side(s0, half),
      side(s1, half),
      side(s1, -half),
    ];
    const bottom = Math.min(...foot.map((p) => groundAt(...p))) - 0.3;
    prism(steps, foot, bottom, [height, height, height, height]);
  });
  if (!record.rails) return;

  const stepAt = (s: number): number =>
    heights[Math.min(heights.length - 1, Math.floor(s / tread))] as number;
  const posts = Math.max(1, Math.ceil(length / 1.5));
  for (const offset of [-half, half]) {
    for (let i = 0; i <= posts; i++) {
      const s = (i / posts) * length;
      const y = stepAt(s);
      const post = (ds: number, dw: number): Point =>
        side(Math.min(length, Math.max(0, s + ds)), offset + dw);
      prism(
        rails,
        [
          post(-0.04, -0.04),
          post(-0.04, 0.04),
          post(0.04, 0.04),
          post(0.04, -0.04),
        ],
        y - 0.1,
        [y + 1, y + 1, y + 1, y + 1],
      );
      if (i === posts) continue;
      const next = ((i + 1) / posts) * length;
      const y2 = stepAt(next) + 1;
      prism(
        rails,
        [
          side(s, offset - 0.04),
          side(s, offset + 0.04),
          side(next, offset + 0.04),
          side(next, offset - 0.04),
        ],
        Math.min(y + 1, y2) - 0.06,
        [y + 1.04, y + 1.04, y2 + 0.04, y2 + 0.04],
      );
    }
  }
}

export function buildStreets(
  data: StreetData,
  groundAt: PartContext["groundAt"],
): WorldPart {
  const at =
    (offset: number): Lift =>
    (x, z) =>
      groundAt(x, z) + offset;
  const { areas } = data;
  const stairs = data.stairs.map((record) => layStair(record, groundAt));
  const steps: number[] = [];
  const rails: number[] = [];
  for (const stair of stairs) stairGeometry(stair, groundAt, steps, rails);

  const object = new Group();
  object.name = "streets";
  const solid = [
    mesh(steps, { color: 0xa39d92, side: DoubleSide }),
    mesh(rails, { color: 0x2f3b36, side: DoubleSide }),
  ];
  for (const part of solid) part.castShadow = true;
  object.add(
    ...solid,
    mesh(drapePolygons(areas.road, at(ROAD)), flat(0x4a4b4e, 1)),
    mesh(
      drapePolygons(areas.brick, at(ROAD)),
      { ...flat(0xffffff, 2), map: brickTexture() },
      1.6,
    ),
    mesh(drapePolygons(areas.sidewalk, at(WALK)), flat(0xb3afa6, 3)),
    mesh(curbFaces(data.curbs, groundAt), {
      color: 0x9b978f,
      side: DoubleSide,
    }),
    mesh(ribbons(data.yellow, 0.18, at(PAINT)), flat(0xd9a521, 4)),
    mesh(ribbons(data.white, 0.14, at(PAINT)), flat(0xe6e4dc, 4)),
    mesh(
      drapePolygons(
        data.crosswalks.map((ring) => [ring]),
        at(PAINT),
      ),
      flat(0xe6e4dc, 4),
    ),
  );

  const onSidewalk = coverage(areas.sidewalk);
  const onRoad = coverage([...areas.road, ...areas.brick]);

  return {
    object,
    surfaceAt(x, z, maxY) {
      const step = stairsSurfaceAt(stairs, x, z, maxY);
      // Feet stand on the paving as it is drawn, not on the ground under it.
      const lift = onSidewalk(x, z) ? WALK : onRoad(x, z) ? ROAD : null;
      if (lift === null) return step;
      const paving = groundAt(x, z) + lift;
      return paving <= maxY && (step === null || paving > step) ? paving : step;
    },
  };
}

export async function loadStreets(context: PartContext): Promise<WorldPart> {
  const response = await fetch(`${context.dataUrl}streets.json`);
  if (!response.ok) throw new Error(`streets.json: ${response.status}`);
  return buildStreets((await response.json()) as StreetData, context.groundAt);
}
