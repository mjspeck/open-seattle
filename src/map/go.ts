// Go here: puts the visitor at a spot chosen on the map.
import { CLEARANCE, type Drone } from "../movement/drone.ts";
import { landWalker } from "../movement/landing.ts";
import { stanceFromHash } from "../movement/link.ts";
import { STEP, type Walker } from "../movement/walker.ts";
import type { Walls } from "../movement/walls.ts";
import { type Footprint, roofAt } from "./features.ts";

/** Metres the footing must reach round a spot, so that a link's rounding does not miss a deck. */
const ROOM = 0.15;

/** A spot brought inside the walkable limits. */
function within({ land }: Walker | Drone, x: number, z: number) {
  const { minX, maxX, minZ, maxZ } = land.limits;
  return {
    x: Math.min(Math.max(x, minX), maxX),
    z: Math.min(Math.max(z, minZ), maxZ),
  };
}

/** Whether there is footing above the sea all round a spot. */
function dry({ land }: Walker, x: number, z: number): boolean {
  return [
    [0, 0],
    [ROOM, 0],
    [-ROOM, 0],
    [0, ROOM],
    [0, -ROOM],
  ].every(([dx = 0, dz = 0]) => {
    const built = land.surfaceAt(x + dx, z + dz, Number.POSITIVE_INFINITY);
    const under = Math.max(land.groundAt(x + dx, z + dz), built ?? -Infinity);
    return under >= land.seaLevel;
  });
}

/**
 * Stands the walker on the nearest safe spot: on the highest walkable surface there, with a way back
 * to the start, above the sea and not under a building.
 */
export function goOnFoot(
  walker: Walker,
  walls: Walls,
  buildings: readonly Footprint[],
  x: number,
  z: number,
): void {
  landWalker(
    walker,
    walls,
    { ...within(walker, x, z), y: Number.POSITIVE_INFINITY },
    stanceFromHash(""),
    (spot) =>
      dry(walker, spot.x, spot.z) &&
      roofAt(buildings, spot.x, spot.z) <= spot.y + STEP,
  );
}

/** Flies the drone to a spot at the height it has, or just over the roof there. */
export function goInDrone(
  drone: Drone,
  buildings: readonly Footprint[],
  x: number,
  z: number,
): void {
  const there = within(drone, x, z);
  const roof = roofAt(buildings, there.x, there.z);
  drone.start(there.x, Math.max(drone.y, roof + CLEARANCE), there.z);
}
