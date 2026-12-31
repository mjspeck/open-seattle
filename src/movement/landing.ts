// Where a drone puts you down: the nearest spot under it from which you can walk
// back to the start, by the walker's own rules. That rules out the inside of a
// building, a closed courtyard and deep water, so a landing never leaves you
// stuck.
import { HEIGHT, RADIUS, STEP, type Walker } from "./walker.ts";
import type { Walls } from "./walls.ts";

/** Metres between the spots tried. */
const GRID = 2;
/** Metres from the drone to the furthest spot tried. */
const FAR = 900;
/** Cells one search for the way back may look at. */
const EFFORT = 40_000;

interface Spot {
  x: number;
  y: number;
  z: number;
}

interface Node extends Spot {
  key: string;
  parent: Node | null;
}

/** What is already known of the way back from each cell. */
interface Known {
  home: Spot;
  open: Set<string>;
  shut: Set<string>;
}

const memory = new WeakMap<Walker, Known>();

/** Levels are told apart, so that a deck and the street under it are two cells. */
const keyOf = (x: number, y: number, z: number): string =>
  `${Math.round(x / GRID)},${Math.round(z / GRID)},${Math.round(y / GRID)}`;

/** A step of the search: straight there, and clear of every wall on arrival. */
function stride(
  walker: Walker,
  walls: Walls,
  from: Spot,
  x: number,
  z: number,
): Spot | null {
  const to = walker.walkTo(from, x, z);
  if (!to) return null;
  const clear = walls.push(to.x, to.z, RADIUS, to.y + STEP, to.y + HEIGHT);
  return clear.x === to.x && clear.z === to.z ? to : null;
}

/** Whether there is a way on foot from `from` to the start, looking towards the start first. */
function leadsHome(
  walker: Walker,
  walls: Walls,
  from: Spot,
  known: Known,
): boolean {
  const { home, open, shut } = known;
  const first: Node = {
    ...from,
    key: keyOf(from.x, from.y, from.z),
    parent: null,
  };
  if (shut.has(first.key)) return false;
  const seen = new Set([first.key]);
  // Cells waiting, filed by how far they are from the start.
  const waiting: Node[][] = [];
  let nearest = Number.MAX_SAFE_INTEGER;
  const wait = (node: Node): void => {
    const far = Math.floor(Math.hypot(node.x - home.x, node.z - home.z) / GRID);
    let bin = waiting[far];
    if (!bin) {
      bin = [];
      waiting[far] = bin;
    }
    bin.push(node);
    nearest = Math.min(nearest, far);
  };
  wait(first);

  while (nearest < waiting.length && seen.size < EFFORT) {
    const node = waiting[nearest]?.pop();
    if (!node) {
      nearest++;
      continue;
    }
    const arrived =
      open.has(node.key) ||
      (Math.hypot(node.x - home.x, node.z - home.z) < GRID * 2 &&
        stride(walker, walls, node, home.x, home.z) !== null);
    if (arrived) {
      for (let at: Node | null = node; at; at = at.parent) open.add(at.key);
      return true;
    }
    const i = Math.round(node.x / GRID);
    const j = Math.round(node.z / GRID);
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const x = (i + di) * GRID;
      const z = (j + dj) * GRID;
      // Most neighbours have been seen on this level, so spare them the walk.
      const flatKey = keyOf(x, node.y, z);
      if (seen.has(flatKey) || shut.has(flatKey)) continue;
      const to = stride(walker, walls, node, x, z);
      if (!to) continue;
      const key = keyOf(to.x, to.y, to.z);
      if (seen.has(key) || shut.has(key)) continue;
      seen.add(key);
      wait({ ...to, key, parent: node });
    }
  }
  for (const key of seen) shut.add(key);
  return false;
}

/**
 * Stands the walker on the ground or the surface under `from`, or as near to it as is safe.
 * Falls back to the start. `accept` may turn a spot down for reasons of its own.
 */
export function landWalker(
  walker: Walker,
  walls: Walls,
  from: Spot,
  start: { x: number; z: number },
  accept: (spot: Spot) => boolean = () => true,
): void {
  let known = memory.get(walker);
  if (!known) {
    walker.place(start.x, start.z);
    const home = { x: walker.x, y: walker.y, z: walker.z };
    known = { home, open: new Set(), shut: new Set() };
    memory.set(walker, known);
  }

  let best: Spot | null = null;
  let score = FAR;
  const attempt = (x: number, z: number): void => {
    const away = Math.hypot(x - from.x, z - from.z);
    if (away >= score || !walker.place(x, z, from.y)) return;
    // Brought inside the map limits, the spot is another one.
    if (walker.x !== x || walker.z !== z) return;
    const spot = { x, y: walker.y, z };
    const clear = walls.push(x, z, RADIUS, spot.y + STEP, spot.y + HEIGHT);
    if (clear.x !== x || clear.z !== z) return;
    if (!accept(spot) || !leadsHome(walker, walls, spot, known)) return;
    best = spot;
    score = away;
  };

  attempt(from.x, from.z);
  // Square rings around the drone, until no further ring can hold a nearer spot.
  for (let ring = 1; ring * GRID < score; ring++) {
    const edge = ring * GRID;
    for (let side = -ring; side < ring; side++) {
      const along = side * GRID;
      attempt(from.x + along, from.z - edge);
      attempt(from.x + edge, from.z + along);
      attempt(from.x - along, from.z + edge);
      attempt(from.x - edge, from.z - along);
    }
  }

  const { x, y, z } = (best as Spot | null) ?? known.home;
  walker.place(x, z, y);
}
