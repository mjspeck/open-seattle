/** A spot on Earth and the way you face there. */
export interface View {
  /** Degrees north, -90 to 90. */
  lat: number;
  /** Degrees east, -180 to 180. */
  lon: number;
  /** Whole compass degrees, 0 to 359. 0 is north, 90 is east. */
  heading: number;
}

const NUMBER = String.raw`(-?\d+(?:\.\d+)?)`;
const AT = new RegExp(`^#at=${NUMBER},${NUMBER},${NUMBER}(?:&.*)?$`);

function wrapHeading(degrees: number): number {
  return ((Math.round(degrees) % 360) + 360) % 360;
}

/** Reads a link such as `#at=47.6097,-122.3425,90`. Other fields may follow after `&`. Returns null for bad input. */
export function parseAt(hash: string): View | null {
  const match = AT.exec(hash);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  const heading = Number(match[3]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || !Number.isFinite(heading)) {
    return null;
  }
  return { lat, lon, heading: wrapHeading(heading) };
}

/** Writes the link for a view. Six decimals place it within about 10 cm. */
export function formatAt({ lat, lon, heading }: View): string {
  return `#at=${lat.toFixed(6)},${lon.toFixed(6)},${wrapHeading(heading)}`;
}
