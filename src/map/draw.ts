// Paints the map on a 2D canvas, from our own baked data only.
import { CITY } from "../city.ts";
import type { Point } from "../world/stairs.ts";
import type { StreetData } from "../world/streets.ts";
import { type Footprint, waterPolygons } from "./features.ts";
import { streetName } from "./names.ts";
import { type Bounds, type MapView, toScreen } from "./view.ts";

const LAND = "#d9d5cb";
const WATER = "#8fb8ce";
const PAVEMENT = "#c6c1b5";
const ROAD = "#ffffff";
const BRICK = "#d9a48c";
const STAIRS = "#7a6a58";
const BUILDING = "#a69c8c";
const ROOF_EDGE = "#7f7565";
const PIER = "#b59a78";
const OUTSIDE = "rgb(28 38 52 / 48%)";
const INK = "#1c2935";
const HALO = "rgb(255 255 255 / 90%)";
/** Metres of land and water painted round the walkable limits. */
export const MARGIN = 250;
/** Metres between the heights the shore is drawn from: the inner ground grid's own step. */
const SHORE_STEP = 2;

export const PAINTED: Bounds = {
  minX: CITY.limits.minX - MARGIN,
  maxX: CITY.limits.maxX + MARGIN,
  minZ: CITY.limits.minZ - MARGIN,
  maxZ: CITY.limits.maxZ + MARGIN,
};

export interface Sources {
  streets: StreetData;
  buildings: readonly Footprint[];
  heightAt(x: number, z: number): number;
  seaLevel: number;
  /** The outline of the pier deck at the Great Wheel. */
  pier: readonly Point[];
}

/** The shapes of the still map, built once, in metres. */
export interface Art {
  water: Path2D;
  pavement: Path2D;
  road: Path2D;
  brick: Path2D;
  stairs: { path: Path2D; width: number }[];
  buildings: Path2D;
  pier: Path2D;
  outside: Path2D;
}

function trace(path: Path2D, ring: readonly Point[], closed = true): void {
  ring.forEach(([x, z], i) => {
    if (i) path.lineTo(x, z);
    else path.moveTo(x, z);
  });
  if (closed) path.closePath();
}

/** Twice the area, positive when the ring runs clockwise on the map. */
function winding(ring: readonly Point[]): number {
  return ring.reduce((sum, [x, z], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length] as Point;
    return sum + x * bz - bx * z;
  }, 0);
}

/**
 * One path for many polygons with holes, to fill with the nonzero rule: outer rings run one way and
 * holes the other, so that overlapping polygons join and courtyards stay open.
 */
function areas(polygons: readonly (readonly (readonly Point[])[])[]): Path2D {
  const path = new Path2D();
  for (const rings of polygons) {
    rings.forEach((ring, i) => {
      const outward = winding(ring) > 0 === (i === 0);
      trace(path, outward ? ring : ring.toReversed());
    });
  }
  return path;
}

export function buildArt(sources: Sources): Art {
  const { streets, buildings, heightAt, seaLevel, pier } = sources;
  const { limits } = CITY;
  const outside = new Path2D();
  const wide = 10_000;
  outside.rect(-wide, -wide, 2 * wide, 2 * wide);
  outside.rect(
    limits.minX,
    limits.minZ,
    limits.maxX - limits.minX,
    limits.maxZ - limits.minZ,
  );
  const water = waterPolygons(heightAt, seaLevel, PAINTED, SHORE_STEP);
  return {
    water: areas(water.map((ring) => [ring])),
    pavement: areas(streets.areas.sidewalk),
    road: areas(streets.areas.road),
    brick: areas(streets.areas.brick),
    stairs: streets.stairs.map((stair) => {
      const path = new Path2D();
      trace(path, stair.path, false);
      return { path, width: stair.width };
    }),
    buildings: areas(buildings.map((b) => b.rings)),
    pier: areas([[pier]]),
    outside,
  };
}

/** Paints the still map, in whatever transform from metres the canvas has. */
export function paint(context: CanvasRenderingContext2D, art: Art): void {
  const { minX, maxX, minZ, maxZ } = PAINTED;
  context.fillStyle = LAND;
  context.fillRect(minX, minZ, maxX - minX, maxZ - minZ);
  for (const [path, colour] of [
    [art.water, WATER],
    [art.pavement, PAVEMENT],
    [art.road, ROAD],
    [art.brick, BRICK],
    [art.pier, PIER],
  ] as const) {
    context.fillStyle = colour;
    context.fill(path);
  }
  context.strokeStyle = STAIRS;
  context.setLineDash([0.6, 0.6]);
  for (const { path, width } of art.stairs) {
    context.lineWidth = width;
    context.stroke(path);
  }
  context.setLineDash([]);
  context.fillStyle = BUILDING;
  context.fill(art.buildings);
  context.strokeStyle = ROOF_EDGE;
  context.lineWidth = 0.4;
  context.stroke(art.buildings);

  // Out of bounds: dimmed, behind a dashed edge.
  context.fillStyle = OUTSIDE;
  context.fill(art.outside, "evenodd");
  const { limits } = CITY;
  context.strokeStyle = INK;
  context.lineWidth = 2;
  context.setLineDash([8, 6]);
  context.strokeRect(
    limits.minX,
    limits.minZ,
    limits.maxX - limits.minX,
    limits.maxZ - limits.minZ,
  );
  context.setLineDash([]);
}

/** Each named street's centre lines, under the name people use. */
export function namedLines(streets: StreetData): Map<string, Point[][]> {
  const out = new Map<string, Point[][]>();
  for (const { name, paths } of streets.names) {
    const shown = streetName(name);
    out.set(shown, [...(out.get(shown) ?? []), ...paths]);
  }
  return out;
}

/** The part of a segment inside a box, or null. After Liang and Barsky. */
function clip(
  [ax, ay]: [number, number],
  [bx, by]: [number, number],
  { minX, maxX, minZ, maxZ }: Bounds,
): [number, number, number, number] | null {
  let from = 0;
  let to = 1;
  const dx = bx - ax;
  const dy = by - ay;
  for (const [p, q] of [
    [-dx, ax - minX],
    [dx, maxX - ax],
    [-dy, ay - minZ],
    [dy, maxZ - ay],
  ] as const) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
  }
  if (from >= to) return null;
  return [ax + dx * from, ay + dy * from, ax + dx * to, ay + dy * to];
}

/** Room a label takes on screen, to keep the next one off it. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clash = (a: Box, b: Box): boolean =>
  Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;

function write(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
): void {
  context.strokeText(text, x, y);
  context.fillText(text, x, y);
}

/** Writes place and street names over the map, in screen pixels. */
export function paintLabels(
  context: CanvasRenderingContext2D,
  view: MapView,
  lines: Map<string, Point[][]>,
): void {
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineJoin = "round";
  context.strokeStyle = HALO;
  context.fillStyle = INK;
  context.lineWidth = 4;
  const taken: Box[] = [];

  context.font = "700 14px system-ui, sans-serif";
  for (const place of CITY.places) {
    const [x, y] = toScreen(view, place.x, place.z);
    const w = context.measureText(place.name).width;
    context.beginPath();
    context.arc(x, y, 4, 0, 2 * Math.PI);
    context.stroke();
    context.fill();
    write(context, place.name, x, y - 14);
    taken.push({ x, y: y - 14, w: w + 8, h: 18 });
  }

  context.font = "600 12px system-ui, sans-serif";
  const screen = { minX: 0, maxX: view.width, minZ: 0, maxZ: view.height };
  const spans: { name: string; length: number; line: number[] }[] = [];
  for (const [name, paths] of lines) {
    let best: { length: number; line: number[] } | null = null;
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) {
        const a = toScreen(view, ...(path[i - 1] as Point));
        const b = toScreen(view, ...(path[i] as Point));
        const seen = clip(a, b, screen);
        if (!seen) continue;
        const length = Math.hypot(seen[2] - seen[0], seen[3] - seen[1]);
        if (!best || length > best.length) best = { length, line: seen };
      }
    }
    if (best) spans.push({ name, ...best });
  }
  // Long streets first: they are the ones people steer by.
  spans.sort((a, b) => b.length - a.length);
  for (const { name, length, line } of spans) {
    const w = context.measureText(name).width;
    if (w > length) continue;
    const [ax = 0, ay = 0, bx = 0, by = 0] = line;
    let angle = Math.atan2(by - ay, bx - ax);
    // Never upside down.
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    const box = {
      w: Math.abs(w * Math.cos(angle)) + Math.abs(14 * Math.sin(angle)),
      h: Math.abs(w * Math.sin(angle)) + Math.abs(14 * Math.cos(angle)),
    };
    // The middle first, then either side of it.
    for (const t of [0.5, 0.3, 0.7]) {
      const spot = { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, ...box };
      const half = w / 2 / length;
      if (t < half || t > 1 - half) continue;
      if (taken.some((other) => clash(spot, other))) continue;
      taken.push(spot);
      context.save();
      context.translate(spot.x, spot.y);
      context.rotate(angle);
      write(context, name, 0, 0);
      context.restore();
      break;
    }
  }
}

/** The visitor: a dot with a wedge that points the way they face, `angle` clockwise from up. */
export function paintVisitor(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
): void {
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.beginPath();
  context.moveTo(0, -13);
  context.lineTo(9, 10);
  context.lineTo(0, 5);
  context.lineTo(-9, 10);
  context.closePath();
  context.lineJoin = "round";
  context.strokeStyle = "#fff";
  context.lineWidth = 4;
  context.stroke();
  context.fillStyle = "#d0342c";
  context.fill();
  context.restore();
}
