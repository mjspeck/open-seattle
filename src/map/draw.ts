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
/** Metres round the walkable limits that the corner map can show. */
const RIM = 250;
export const NEAR: Bounds = {
  minX: CITY.limits.minX - RIM,
  maxX: CITY.limits.maxX + RIM,
  minZ: CITY.limits.minZ - RIM,
  maxZ: CITY.limits.maxZ + RIM,
};
/** All that is painted: as far as the outer ground grid, more than the full map can zoom out to. */
const PAINTED: Bounds = { minX: -1200, maxX: 1200, minZ: -1200, maxZ: 1200 };
/** Metres between the heights the shore is drawn from: the steps of the two ground grids. */
const SHORE_STEP = 2;
const FAR_STEP = 8;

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
  // Fine near the visitor, coarse in the four strips round that.
  const water = (
    [
      [NEAR, SHORE_STEP],
      [{ ...PAINTED, maxZ: NEAR.minZ }, FAR_STEP],
      [{ ...PAINTED, minZ: NEAR.maxZ }, FAR_STEP],
      [{ ...NEAR, minX: PAINTED.minX, maxX: NEAR.minX }, FAR_STEP],
      [{ ...NEAR, minX: NEAR.maxX, maxX: PAINTED.maxX }, FAR_STEP],
    ] as const
  ).flatMap(([area, step]) => waterPolygons(heightAt, seaLevel, area, step));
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

/** Radians a street may bend and still be one straight run, to write a name along. */
const BEND = 0.09;

export type Segment = readonly [Point, Point];

/** A path as straight runs: each from one end of a stretch that hardly bends to the other. */
function runs(path: readonly Point[]): Segment[] {
  const out: Segment[] = [];
  let from = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[from] as Point;
    const [x, z] = path[i] as Point;
    const next = path[i + 1];
    if (next) {
      const bend =
        Math.atan2(next[1] - z, next[0] - x) - Math.atan2(z - az, x - ax);
      if (Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend))) < BEND) continue;
    }
    out.push([
      [ax, az],
      [x, z],
    ]);
    from = i;
  }
  return out;
}

/** Each named street's straight runs, under the name people use. */
export function namedRuns(streets: StreetData): Map<string, Segment[]> {
  const out = new Map<string, Segment[]>();
  for (const { name, paths } of streets.names) {
    const shown = streetName(name);
    out.set(shown, [...(out.get(shown) ?? []), ...paths.flatMap(runs)]);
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
  lines: Map<string, Segment[]>,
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
    if (!place.label) continue;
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
  for (const [name, segments] of lines) {
    for (const [from, to] of segments) {
      const line = clip(toScreen(view, ...from), toScreen(view, ...to), screen);
      if (!line) continue;
      const length = Math.hypot(line[2] - line[0], line[3] - line[1]);
      spans.push({ name, length, line });
    }
  }
  // Long stretches first: those are the streets people steer by. One name each.
  spans.sort((a, b) => b.length - a.length);
  const written = new Set<string>();
  for (const { name, length, line } of spans) {
    if (written.has(name)) continue;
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
      written.add(name);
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
