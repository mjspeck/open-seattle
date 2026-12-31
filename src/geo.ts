/** A spot on Earth and the way you face there. */
export interface View {
  /** Degrees north, -90 to 90. */
  lat: number;
  /** Degrees east, -180 to 180. */
  lon: number;
  /** Whole compass degrees, 0 to 359. 0 is north, 90 is east. */
  heading: number;
  /** Set when the view is the drone's. */
  drone?: {
    /** Metres, NAVD88. */
    height: number;
    /** Degrees above the horizon, -90 to 90. */
    tilt: number;
  };
}

const NUMBER = String.raw`(-?\d+(?:\.\d+)?)`;
const AT = new RegExp(`^#at=${NUMBER},${NUMBER}(?:,${NUMBER})?(?:&.*)?$`);
const DRONE = new RegExp(`&drone=${NUMBER},${NUMBER}(?:&|$)`);

function wrapHeading(degrees: number): number {
  return ((Math.round(degrees) % 360) + 360) % 360;
}

/**
 * Reads a link such as `#at=47.6097,-122.3425,90`. Without a heading it faces north. Other fields
 * may follow after `&`, such as `drone=120,-90` for the drone's height and tilt. Returns null for bad
 * input.
 */
export function parseAt(hash: string): View | null {
  const match = AT.exec(hash);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  const heading = Number(match[3] ?? 0);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || !Number.isFinite(heading)) {
    return null;
  }
  const view: View = { lat, lon, heading: wrapHeading(heading) };
  const drone = DRONE.exec(hash);
  if (drone) {
    const height = Number(drone[1]);
    const tilt = Math.min(Math.max(Number(drone[2]), -90), 90);
    if (Number.isFinite(height)) view.drone = { height, tilt };
  }
  return view;
}

/** Writes the link for a view. Six decimals place it within about 10 cm. */
export function formatAt({ lat, lon, heading, drone }: View): string {
  const at = `#at=${lat.toFixed(6)},${lon.toFixed(6)},${wrapHeading(heading)}`;
  if (!drone) return at;
  return `${at}&drone=${drone.height.toFixed(1)},${Math.round(drone.tilt)}`;
}
