// EPSG:32148 (NAD83 / Washington North, metres) and the game's local frame. A Lambert conformal conic
// projection, after Snyder, USGS Professional Paper 1395, pages 107 to 109. pipeline/projection.py
// does the same for the baked data. WGS84 positions are taken as NAD83, about a metre or two apart.
import { CITY } from "./city.ts";

const RAD = Math.PI / 180;
const A = 6378137; // GRS80
const F = 1 / 298.257222101;
const E = Math.sqrt(F * (2 - F));
const LAT0 = 47 * RAD;
const LON0 = -(120 + 50 / 60) * RAD;
const LAT1 = (48 + 44 / 60) * RAD;
const LAT2 = 47.5 * RAD;
const FALSE_EAST = 500000;

const eccentric = (lat: number): number =>
  ((1 - E * Math.sin(lat)) / (1 + E * Math.sin(lat))) ** (E / 2);
const m = (lat: number): number =>
  Math.cos(lat) / Math.sqrt(1 - (E * Math.sin(lat)) ** 2);
const t = (lat: number): number =>
  Math.tan(Math.PI / 4 - lat / 2) / eccentric(lat);

const N = Math.log(m(LAT1) / m(LAT2)) / Math.log(t(LAT1) / t(LAT2));
const BIG_F = m(LAT1) / (N * t(LAT1) ** N);
const RHO0 = A * BIG_F * t(LAT0) ** N;

/** A place in the game: metres, +x is grid east and -z is grid north. */
export interface Local {
  x: number;
  z: number;
}

export function toLocal(lat: number, lon: number): Local {
  const rho = A * BIG_F * t(lat * RAD) ** N;
  const theta = N * (lon * RAD - LON0);
  return {
    x: FALSE_EAST + rho * Math.sin(theta) - CITY.origin.east,
    z: CITY.origin.north - (RHO0 - rho * Math.cos(theta)),
  };
}

export function toLatLon({ x, z }: Local): { lat: number; lon: number } {
  const dx = CITY.origin.east + x - FALSE_EAST;
  const dy = RHO0 - (CITY.origin.north - z);
  const ts = (Math.hypot(dx, dy) / (A * BIG_F)) ** (1 / N);
  let lat = Math.PI / 2 - 2 * Math.atan(ts);
  for (let i = 0; i < 6; i++) {
    lat = Math.PI / 2 - 2 * Math.atan(ts * eccentric(lat));
  }
  return { lat: lat / RAD, lon: (Math.atan(dx / dy) / N + LON0) / RAD };
}

/**
 * Degrees to add to a true heading at a longitude to get the heading against grid north.
 * About 1.12 here: grid north points west of true north.
 */
export function gridCorrection(lon: number): number {
  return (-N * (lon * RAD - LON0)) / RAD;
}
