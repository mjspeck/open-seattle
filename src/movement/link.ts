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
  /** Set for the drone: metres NAVD88, and radians above the horizon. */
  drone?: { height: number; pitch: number };
}

function stance(lat: number, lon: number, heading: number): Stance {
  return {
    ...toLocal(lat, lon),
    yaw: (heading + gridCorrection(lon)) * RAD,
  };
}

function onMap({ x, z }: Stance): boolean {
  const { minX, maxX, minZ, maxZ } = CITY.limits;
  return (
    x >= minX - ROUNDING &&
    x <= maxX + ROUNDING &&
    z >= minZ - ROUNDING &&
    z <= maxZ + ROUNDING
  );
}

/** Whether a link names a spot, but one that is not on this map. */
export function outsideMap(hash: string): boolean {
  const view = parseAt(hash);
  return view !== null && !onMap(stance(view.lat, view.lon, view.heading));
}

/** The place a link points to. A bad link, or one outside the map, gives the start. */
export function stanceFromHash(hash: string): Stance {
  const view = parseAt(hash);
  if (view) {
    const there = stance(view.lat, view.lon, view.heading);
    if (onMap(there)) {
      if (view.drone) {
        const { height, tilt } = view.drone;
        return { ...there, drone: { height, pitch: tilt * RAD } };
      }
      return there;
    }
  }
  const { lat, lon, heading } = CITY.start;
  return stance(lat, lon, heading);
}

export function hashFromStance({ x, z, yaw, drone }: Stance): string {
  const { lat, lon } = toLatLon({ x, z });
  const heading = yaw / RAD - gridCorrection(lon);
  if (!drone) return formatAt({ lat, lon, heading });
  const { height, pitch } = drone;
  return formatAt({
    lat,
    lon,
    heading,
    drone: { height, tilt: pitch / RAD },
  });
}
