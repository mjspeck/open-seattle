// The full map's window on the world: north up, so +x is right and +z is down the screen.

export interface MapView {
  /** The spot in the middle, in the local frame. */
  x: number;
  z: number;
  /** CSS pixels per metre. */
  scale: number;
  width: number;
  height: number;
}

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export type Pixel = readonly [x: number, y: number];

/** The closest zoom, in pixels per metre. */
export const CLOSEST = 8;

export function toScreen(
  view: MapView,
  x: number,
  z: number,
): [number, number] {
  return [
    (x - view.x) * view.scale + view.width / 2,
    (z - view.z) * view.scale + view.height / 2,
  ];
}

export function toWorld(view: MapView, [px, py]: Pixel): [number, number] {
  return [
    (px - view.width / 2) / view.scale + view.x,
    (py - view.height / 2) / view.scale + view.z,
  ];
}

/** The farthest zoom: everywhere one can walk, with a little round it. */
function farthest(view: MapView, { minX, maxX, minZ, maxZ }: Bounds): number {
  return (
    Math.min(view.width / (maxX - minX), view.height / (maxZ - minZ)) * 0.9
  );
}

/** Holds the zoom in range and the middle inside the walkable limits. */
export function clampView(view: MapView, limits: Bounds): MapView {
  const least = Math.min(farthest(view, limits), CLOSEST);
  view.scale = Math.min(Math.max(view.scale, least), CLOSEST);
  view.x = Math.min(Math.max(view.x, limits.minX), limits.maxX);
  view.z = Math.min(Math.max(view.z, limits.minZ), limits.maxZ);
  return view;
}

/** Moves the map with a drag of so many pixels. */
export function pan(
  view: MapView,
  dx: number,
  dy: number,
  limits: Bounds,
): MapView {
  view.x -= dx / view.scale;
  view.z -= dy / view.scale;
  return clampView(view, limits);
}

/** Zooms by a factor, keeping the spot under a pixel where it is. */
export function zoomAt(
  view: MapView,
  at: Pixel,
  factor: number,
  limits: Bounds,
): MapView {
  const [x, z] = toWorld(view, at);
  view.scale *= factor;
  clampView(view, limits);
  view.x = x - (at[0] - view.width / 2) / view.scale;
  view.z = z - (at[1] - view.height / 2) / view.scale;
  return clampView(view, limits);
}
