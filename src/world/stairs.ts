/** The shape of a flight of stairs on real ground, and where a walker stands on it. */

export type Point = readonly [x: number, z: number];

/** One stair as the pipeline bakes it. */
export interface StairRecord {
  id: string;
  name: string;
  path: Point[];
  width: number;
  /** True when the City records no width, so `width` is an estimate. */
  widthEstimated: boolean;
  /** Metres the pipeline added at the bottom because the drawn line is too short. */
  addedM?: number;
  /** Risers the City counted. */
  steps: number;
  rails: boolean;
}

/** The riser used where the City's count would make steps taller than this. */
const TALLEST_COUNTED_RISER = 0.18;
/** Where the ground is steeper than the stair, no step climbs more than this. */
const TALLEST_RISER = 0.4;

export interface Stair {
  record: StairRecord;
  /** From the bottom end to the top end. */
  path: Point[];
  length: number;
  tread: number;
  /** Height of each step's top, from the bottom step up. */
  heights: number[];
  /** The box that holds every step. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export function pathLength(path: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1] as Point;
    const [bx, bz] = path[i] as Point;
    total += Math.hypot(bx - ax, bz - az);
  }
  return total;
}

/** The spot `s` metres along the path, and the unit direction there. */
export function along(
  path: readonly Point[],
  s: number,
): { x: number; z: number; dx: number; dz: number } {
  let left = s;
  for (let i = 1; ; i++) {
    const [ax, az] = path[i - 1] as Point;
    const [bx, bz] = path[i] as Point;
    const length = Math.hypot(bx - ax, bz - az);
    if (left <= length || i === path.length - 1) {
      const dx = (bx - ax) / (length || 1);
      const dz = (bz - az) / (length || 1);
      return { x: ax + dx * left, z: az + dz * left, dx, dz };
    }
    left -= length;
  }
}

/**
 * Steps follow the straight line from the ground at one end to the ground at the other.
 * Where the ground stands higher than that line, the steps ride over it.
 */
export function layStair(
  record: StairRecord,
  groundAt: (x: number, z: number) => number,
): Stair {
  let path = record.path;
  const first = path[0] as Point;
  const last = path[path.length - 1] as Point;
  if (groundAt(...first) > groundAt(...last)) path = [...path].reverse();

  const length = pathLength(path);
  const groundAlong = (s: number): number => {
    const { x, z } = along(path, s);
    return groundAt(x, z);
  };
  const bottom = groundAlong(0);
  const rise = groundAlong(length) - bottom;
  const count = Math.max(
    record.steps,
    Math.ceil(rise / TALLEST_COUNTED_RISER),
    1,
  );
  const tread = length / count;
  const steepest = TALLEST_RISER / tread;

  const samples = Math.max(1, Math.ceil(length * 10));
  const ground = Array.from({ length: samples + 1 }, (_, i) => {
    const s = (i / samples) * length;
    return { s, y: groundAlong(s) };
  });
  // The line, lifted so that it never climbs more steeply than `steepest` to clear the ground.
  const profile = (s: number): number => {
    let y = bottom + (rise * s) / length;
    for (const g of ground) y = Math.max(y, g.y - steepest * Math.abs(g.s - s));
    return y;
  };
  // A step is flat, so it takes the highest point of the profile across its tread.
  const heights = Array.from({ length: count }, (_, i) => {
    const from = i * tread;
    const to = (i + 1) * tread;
    let y = Math.max(profile(from), profile(to));
    for (const g of ground) if (g.s > from && g.s < to) y = Math.max(y, g.y);
    return y;
  });
  const xs = path.map(([x]) => x);
  const zs = path.map(([, z]) => z);
  const half = record.width / 2;
  const bounds = {
    minX: Math.min(...xs) - half,
    maxX: Math.max(...xs) + half,
    minZ: Math.min(...zs) - half,
    maxZ: Math.max(...zs) + half,
  };
  return { record, path, length, tread, heights, bounds };
}

/** Height of the step under a spot, or null when the spot is off the stair. */
export function stairHeightAt(
  stair: Stair,
  x: number,
  z: number,
): number | null {
  const { path, record, heights, tread, length, bounds } = stair;
  const { minX, maxX, minZ, maxZ } = bounds;
  if (x < minX || x > maxX || z < minZ || z > maxZ) return null;
  let best = record.width / 2;
  let found: number | null = null;
  let start = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1] as Point;
    const [bx, bz] = path[i] as Point;
    const size = Math.hypot(bx - ax, bz - az);
    if (size === 0) continue;
    const raw = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / (size * size);
    const t = Math.min(1, Math.max(0, raw));
    const distance = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t);
    const s = start + t * size;
    start += size;
    // Past either end of the whole flight is off the stair; inner corners are not.
    const beyond = (i === 1 && raw < 0) || (i === path.length - 1 && raw > 1);
    if (!beyond && distance <= best && s <= length + 1e-6) {
      best = distance;
      found =
        heights[Math.min(heights.length - 1, Math.floor(s / tread))] ?? null;
    }
  }
  return found;
}

/** The highest step at or below `maxY` among all stairs, or null. */
export function stairsSurfaceAt(
  stairs: readonly Stair[],
  x: number,
  z: number,
  maxY: number,
): number | null {
  let top: number | null = null;
  for (const stair of stairs) {
    const y = stairHeightAt(stair, x, z);
    if (y !== null && y <= maxY && (top === null || y > top)) top = y;
  }
  return top;
}
