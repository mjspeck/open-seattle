// What the map draws, worked out from the baked data. No drawing here, so that tests can read it.
import type { BuildingRecord } from "../world/buildings.ts";
import type { Point } from "../world/stairs.ts";
import type { Bounds } from "./view.ts";

/** A building's plan in metres: the outer ring, then courtyards. */
export interface Footprint {
  rings: Point[][];
  /** Roof height, NAVD88 metres. */
  top: number;
  bounds: Bounds;
}

export function footprints(records: readonly BuildingRecord[]): Footprint[] {
  return records.map((record) => {
    const rings = record.rings.map((flat) => {
      const ring: Point[] = [];
      for (let i = 0; i < flat.length; i += 2) {
        ring.push([(flat[i] ?? 0) / 10, (flat[i + 1] ?? 0) / 10]);
      }
      return ring;
    });
    const xs = (rings[0] ?? []).map(([x]) => x);
    const zs = (rings[0] ?? []).map(([, z]) => z);
    return {
      rings,
      top: record.top,
      bounds: {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minZ: Math.min(...zs),
        maxZ: Math.max(...zs),
      },
    };
  });
}

/** Whether a spot is inside the outer ring and outside every courtyard. */
export function covers({ rings, bounds }: Footprint, x: number, z: number) {
  const { minX, maxX, minZ, maxZ } = bounds;
  if (x < minX || x > maxX || z < minZ || z > maxZ) return false;
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[i] as Point;
      const [bx, bz] = ring[j] as Point;
      if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** The highest roof over a spot, or -Infinity under open sky. */
export function roofAt(
  buildings: readonly Footprint[],
  x: number,
  z: number,
): number {
  let top = Number.NEGATIVE_INFINITY;
  for (const building of buildings) {
    if (building.top > top && covers(building, x, z)) top = building.top;
  }
  return top;
}

/**
 * Polygons that cover the ground below `level`, from squares of `step` metres. The shore is drawn
 * straight across each square it passes through. Whole squares of water in a row are one polygon.
 */
export function waterPolygons(
  heightAt: (x: number, z: number) => number,
  level: number,
  { minX, maxX, minZ, maxZ }: Bounds,
  step: number,
): Point[][] {
  const cols = Math.ceil((maxX - minX) / step);
  const rows = Math.ceil((maxZ - minZ) / step);
  const out: Point[][] = [];
  let upper = Array.from(
    { length: cols + 1 },
    (_, i) => heightAt(Math.min(minX + i * step, maxX), minZ) - level,
  );
  for (let row = 0; row < rows; row++) {
    const z = minZ + row * step;
    const next = Math.min(z + step, maxZ);
    const lower = Array.from(
      { length: cols + 1 },
      (_, i) => heightAt(Math.min(minX + i * step, maxX), next) - level,
    );
    /** Where the run of whole water squares began. */
    let run: number | null = null;
    const flush = (end: number): void => {
      if (run === null) return;
      out.push([
        [run, z],
        [end, z],
        [end, next],
        [run, next],
      ]);
      run = null;
    };
    for (let col = 0; col < cols; col++) {
      const x = minX + col * step;
      const right = Math.min(x + step, maxX);
      // Round the square: each corner, then where the shore crosses the side after it.
      const corners = [
        [x, z, upper[col] as number],
        [right, z, upper[col + 1] as number],
        [right, next, lower[col + 1] as number],
        [x, next, lower[col] as number],
      ] as const;
      if (corners.every(([, , h]) => h < 0)) {
        run ??= x;
        continue;
      }
      flush(x);
      const shape: Point[] = [];
      corners.forEach(([ax, az, a], i) => {
        const [bx, bz, b] = corners[(i + 1) % 4] as (typeof corners)[number];
        if (a < 0) shape.push([ax, az]);
        if (a < 0 !== b < 0) {
          const t = a / (a - b);
          shape.push([ax + (bx - ax) * t, az + (bz - az) * t]);
        }
      });
      if (shape.length) out.push(shape);
    }
    flush(maxX);
    upper = lower;
  }
  return out;
}
