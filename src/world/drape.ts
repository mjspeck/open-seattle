/** Lays flat plan shapes on the ground, finely enough to follow the hill. */
import { ShapeUtils, Vector2 } from "three";
import type { Point } from "./stairs.ts";

/** Metres between the grid lines that cut every surface, so no triangle spans more ground. */
export const CELL = 2;

type Corner = [number, number];
/** Outer ring first, then holes. No closing point. */
export type Rings = Point[][];

/** Keeps the part of a convex shape where `side * (p[axis] - at) >= 0`. */
function cut(shape: Corner[], axis: 0 | 1, at: number, side: 1 | -1): Corner[] {
  const out: Corner[] = [];
  for (let i = 0; i < shape.length; i++) {
    const a = shape[i] as Corner;
    const b = shape[(i + 1) % shape.length] as Corner;
    const da = side * (a[axis] - at);
    const db = side * (b[axis] - at);
    if (da >= 0) out.push(a);
    if (da * db < 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function span(shape: Corner[], axis: 0 | 1): [number, number] {
  const values = shape.map((p) => p[axis]);
  return [
    Math.floor(Math.min(...values) / CELL),
    Math.ceil(Math.max(...values) / CELL),
  ];
}

/** Cuts one triangle along the grid and appends the pieces as triangles that face up. */
function cutTriangle(triangle: Corner[], lift: Lift, out: number[]): void {
  const [x0, x1] = span(triangle, 0);
  for (let i = x0; i < x1; i++) {
    const column = cut(cut(triangle, 0, i * CELL, 1), 0, (i + 1) * CELL, -1);
    if (column.length < 3) continue;
    const [z0, z1] = span(column, 1);
    for (let j = z0; j < z1; j++) {
      const piece = cut(cut(column, 1, j * CELL, 1), 1, (j + 1) * CELL, -1);
      const a = piece[0];
      for (let k = 2; a && k < piece.length; k++) {
        const b = piece[k - 1] as Corner;
        const c = piece[k] as Corner;
        const up =
          (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
        if (Math.abs(up) < 1e-6) continue;
        for (const [x, z] of up > 0 ? [a, b, c] : [a, c, b]) {
          out.push(x, lift(x, z), z);
        }
      }
    }
  }
}

export type Lift = (x: number, z: number) => number;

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
