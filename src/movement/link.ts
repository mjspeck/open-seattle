// Turns `#at=` links into a place and a facing in the game, and back. Links carry true headings;
// the game's axes follow grid north.
import { CITY } from "../city.ts";
import { formatAt, parseAt } from "../geo.ts";
import { gridCorrection, toLatLon, toLocal } from "../projection.ts";

const RAD = Math.PI / 180;
/** Metres a link may land outside the map: its six decimals round a spot on the edge. */
const ROUNDING = 0.1;

export interface Stance {
  x: number;
  z: number;
  /** Radians clockwise from grid north. */
  yaw: number;
}

function stance(lat: number, lon: number, heading: number): Stance {
  return {
    ...toLocal(lat, lon),
    yaw: (heading + gridCorrection(lon)) * RAD,
  };
}

/** The place a link points to. A bad link, or one outside the map, gives the start. */
export function stanceFromHash(hash: string): Stance {
  const view = parseAt(hash);
  if (view) {
    const there = stance(view.lat, view.lon, view.heading);
    const { minX, maxX, minZ, maxZ } = CITY.limits;
    if (
      there.x >= minX - ROUNDING &&
      there.x <= maxX + ROUNDING &&
      there.z >= minZ - ROUNDING &&
      there.z <= maxZ + ROUNDING
    ) {
      return there;
    }
  }
  const { lat, lon, heading } = CITY.start;
  return stance(lat, lon, heading);
}

export function hashFromStance({ x, z, yaw }: Stance): string {
  const { lat, lon } = toLatLon({ x, z });
  return formatAt({ lat, lon, heading: yaw / RAD - gridCorrection(lon) });
}
