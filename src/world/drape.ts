/** Lays flat plan shapes on the ground, finely enough to follow the hill. */
import { ShapeUtils, Vector2 } from "three";
import type { Point } from "./stairs.ts";

/**
 * Metres between the grid lines that cut every surface. It is the spacing of the drawn
 * ground, and each cell is split along the same south-west to north-east diagonal, so a
 * surface lies flat on the ground's own triangles and cannot dip through them.
 */
export const CELL = 2;

type Corner = [number, number];
/** Outer ring first, then holes. No closing point. */
export type Rings = Point[][];

type Side = (p: Corner) => number;

/** Keeps the part of a convex shape where `side(p) >= 0`, for a straight-line `side`. */
function cut(shape: Corner[], side: Side): Corner[] {
  const out: Corner[] = [];
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i] as Corner;
    const b = shape[(i + 1) % shape.length] as Corner;
    const da = side(a);
    const db = side(b);
    if (da >= 0) out.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function span(shape: Corner[], of: Side): [number, number] {
  const values = shape.map(of);
  return [
    Math.floor(Math.min(...values) / CELL),
    Math.ceil(Math.max(...values) / CELL),
  ];
}

const X: Side = (p) => p[0];
const Z: Side = (p) => p[1];
/** Constant along a south-west to north-east line, since z grows southwards. */
const DIAGONAL: Side = (p) => p[0] + p[1];

/** The parts of a shape in each band between two grid lines of one direction. */
function bands(shape: Corner[], of: Side): Corner[][] {
  const [from, to] = span(shape, of);
  const out: Corner[][] = [];
  for (let i = from; i < to; i++) {
    const above = cut(shape, (p) => of(p) - i * CELL);
    const band = cut(above, (p) => (i + 1) * CELL - of(p));
    if (band.length >= 3) out.push(band);
  }
  return out;
}

/** Cuts one triangle along the grid and appends the pieces as triangles that face up. */
function cutTriangle(triangle: Corner[], lift: Lift, out: number[]): void {
  const pieces = bands(triangle, X)
    .flatMap((column) => bands(column, Z))
    .flatMap((square) => bands(square, DIAGONAL));
  for (const piece of pieces) {
    const a = piece[0] as Corner;
    for (let k = 2; k < piece.length; k++) {
      const b = piece[k - 1] as Corner;
      const c = piece[k] as Corner;
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
      if (Math.abs(up) < 1e-6) continue;
      for (const [x, z] of up > 0 ? [a, b, c] : [a, c, b]) {
        out.push(x, lift(x, z), z);
      }
    }
  }
}

export type Lift = (x: number, z: number) => number;

/** A test of whether a spot lies on any of the polygons, holes left out. */
export function coverage(
  polygons: readonly Rings[],
): (x: number, z: number) => boolean {
  // Each polygon's box, so that a step only walks the outlines near it.
  const boxed = polygons.map((rings) => {
    const xs = (rings[0] ?? []).map((p) => p[0]);
    const zs = (rings[0] ?? []).map((p) => p[1]);
    return {
      rings,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
    };
  });
  return (x, z) =>
    boxed.some(({ rings, minX, maxX, minZ, maxZ }) => {
      if (x < minX || x > maxX || z < minZ || z > maxZ) return false;
      // Even-odd: a line east from the spot crosses the outlines an odd number of times.
      let inside = false;
      for (const ring of rings) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [ax, az] = ring[i] as Point;
          const [bx, bz] = ring[j] as Point;
          if (
            az > z !== bz > z &&
            x < ax + ((z - az) / (bz - az)) * (bx - ax)
          ) {
            inside = !inside;
          }
        }
      }
      return inside;
    });
}

/** Triangle positions (x, y, z) that cover the polygons, with y from `lift`. */
export function drapePolygons(
  polygons: readonly Rings[],
  lift: Lift,
): number[] {
  const out: number[] = [];
  for (const rings of polygons) {
    const loops = rings.map((ring) => ring.map(([x, z]) => new Vector2(x, z)));
    const [outer, ...holes] = loops;
    if (!outer) continue;
    // triangulateShape drops repeated end points from these arrays in place.
    const faces = ShapeUtils.triangulateShape(outer, holes);
    const all = [outer, ...holes].flat();
    for (const face of faces) {
      const triangle = face.map((i): Corner => {
        const v = all[i] as Vector2;
        return [v.x, v.y];
      });
      cutTriangle(triangle, lift, out);
    }
  }
  return out;
}

/** The polyline with extra points so that none are more than `step` apart. */
export function refine(line: readonly Point[], step = 1): Point[] {
  const out: Point[] = line.slice(0, 1);
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1] as Point;
    const [bx, bz] = line[i] as Point;
    const count = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= count; k++) {
      out.push([ax + ((bx - ax) * k) / count, az + ((bz - az) * k) / count]);
    }
  }
  return out;
}
