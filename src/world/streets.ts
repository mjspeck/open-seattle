/** Streets, sidewalks, curbs, paint and stairs, from `public/data/streets.json`. */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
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

/**
 * Radians from the game's x axis to Pike Place, read from the baked brick outline. The paving
 * patterns lie along it, as the downtown streets nearly do.
 */
export const BEARING = 0.75;
/** Metres of pale kerb stone along the road's edge. An estimate. */
const CURB = 0.2;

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
      const x = positions[i * 3] as number;
      const z = positions[i * 3 + 2] as number;
      uv[i * 2] = (x * Math.cos(BEARING) + z * Math.sin(BEARING)) / uvScale;
      uv[i * 2 + 1] = (z * Math.cos(BEARING) - x * Math.sin(BEARING)) / uvScale;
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

/** A number from 0 to 1 that depends only on the two given. */
function scatter(a: number, b: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff;
}

/** A repeating colour texture that fades to its average in the distance, without shimmer. */
function pattern(
  size: number,
  colour: (x: number, y: number) => Vec,
): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      data.set([...colour(x, y), 255], (y * size + x) * 4);
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  // A DataTexture takes the nearest pixel unless told otherwise, which sparkles.
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 16;
  texture.needsUpdate = true;
  return texture;
}

const tint = ([r, g, b]: Vec, by: number): Vec => [r + by, g + by, b + by];

/** Metres of street that one repeat of each pattern covers. */
const BRICK_TILE = 3.2;
export const WALK_TILE = 6;
const ROAD_TILE = 4;

/**
 * Pavers of 0.1 by 0.2 m in running bond, long side across the street. The size is that of a
 * common street paver and the muted colours are matched to photos by eye; neither is measured.
 */
function brickTexture(): DataTexture {
  const pavers: Vec[] = [
    [130, 94, 83],
    [123, 90, 82],
    [137, 101, 89],
    [120, 93, 87],
    [132, 102, 91],
  ];
  return pattern(512, (x, y) => {
    const course = Math.floor(x / 16);
    const shifted = (y + (course % 2) * 16) % 512;
    const grain = (scatter(x, y) - 0.5) * 12;
    if (x % 16 === 0 || shifted % 32 === 0) return tint([104, 94, 86], grain);
    const n = scatter(course, Math.floor(shifted / 32));
    return tint(pavers[Math.floor(n * 4.999)] as Vec, grain);
  });
}

export const WALK_COLOUR: Vec = [168, 164, 155];

/** Concrete in slabs 1.5 m square with scored joints. The slab size is an estimate. */
export function walkTexture(): DataTexture {
  return pattern(512, (x, y) => {
    const grain = (scatter(x, y) - 0.5) * 14;
    const patch = (scatter(x >> 4, y >> 4) - 0.5) * 6;
    const slab = (scatter(x >> 7, y >> 7) - 0.5) * 10;
    const joint = x % 128 < 2 || y % 128 < 2 ? -42 : 0;
    return tint(WALK_COLOUR, grain + patch + slab + joint);
  });
}

function roadTexture(): DataTexture {
  return pattern(256, (x, y) => {
    const grain = (scatter(x, y) - 0.5) * 22;
    const patch = (scatter(x >> 5, y >> 5) - 0.5) * 6;
    return tint([76, 77, 80], grain + patch);
  });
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

/**
 * The kerb stones: each curb line moved a little onto its sidewalk. The side is asked every few
 * metres, since a long segment can run past the end of its sidewalk; with none, there is no stone.
 */
function curbTops(
  lines: Point[][],
  onSidewalk: (x: number, z: number) => boolean,
): Point[][] {
  const stones: Point[][] = [];
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1] as Point;
      const [bx, bz] = line[i] as Point;
      const length = Math.hypot(bx - ax, bz - az) || 1;
      const sx = (-(bz - az) / length) * (CURB / 2);
      const sz = ((bx - ax) / length) * (CURB / 2);
      const pieces = Math.ceil(length / 2) || 1;
      const along = (t: number, side: number): Point => [
        ax + (bx - ax) * t + sx * side,
        az + (bz - az) * t + sz * side,
      ];
      // Pieces on the same side are joined into one stone.
      let from = 0;
      let side = 0;
      for (let piece = 0; piece <= pieces; piece++) {
        let next = 0;
        if (piece < pieces) {
          const t = (piece + 0.5) / pieces;
          if (onSidewalk(...along(t, 1))) next = 1;
          else if (onSidewalk(...along(t, -1))) next = -1;
        }
        if (next === side) continue;
        const t = piece / pieces;
        if (side) stones.push([along(from, side), along(t, side)]);
        from = t;
        side = next;
      }
    }
  }
  return stones;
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

  const onSidewalk = coverage(areas.sidewalk);
  const onRoad = coverage([...areas.road, ...areas.brick]);

  const object = new Group();
  object.name = "streets";
  const solid = [
    mesh(steps, { color: 0xa39d92, side: DoubleSide }),
    mesh(rails, { color: 0x2f3b36, side: DoubleSide }),
  ];
  for (const part of solid) part.castShadow = true;
  object.add(
    ...solid,
    mesh(
      drapePolygons(areas.road, at(ROAD)),
      { ...flat(0xffffff, 1), map: roadTexture() },
      ROAD_TILE,
    ),
    mesh(
      drapePolygons(areas.brick, at(ROAD)),
      { ...flat(0xffffff, 2), map: brickTexture() },
      BRICK_TILE,
    ),
    mesh(
      drapePolygons(areas.sidewalk, at(WALK)),
      { ...flat(0xffffff, 3), map: walkTexture() },
      WALK_TILE,
    ),
    mesh(curbFaces(data.curbs, groundAt), {
      color: 0x98948b,
      side: DoubleSide,
    }),
    mesh(
      ribbons(curbTops(data.curbs, onSidewalk), CURB, at(WALK + 0.005)),
      flat(0xc4c1b8, 3),
    ),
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
