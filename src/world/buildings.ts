import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Mesh,
  MeshLambertMaterial,
  ShapeUtils,
  Vector2,
} from "three";
import type { PartContext, Wall, WorldPart } from "./part.ts";

/** One building, or one roof level of an outline, as pipeline/buildings.py bakes it. */
export interface BuildingRecord {
  /** The City's OUTLINE_ID. */
  id: number;
  /** Where the walls start, NAVD88 metres. */
  base: number;
  /** Lowest ground along the outline. */
  ground: number;
  /** Roof height, NAVD88 metres. */
  top: number;
  /** Outer ring, then courtyards, as flat [x, z, ...] lists in decimetres. */
  rings: number[][];
  /** Present when the height is a guess, and says why. */
  estimated?: string;
}

/**
 * Wall materials common in downtown Seattle. The colours and the choice for each block are
 * estimates: the City's outlines do not say what a building is made of.
 */
export const KIND = {
  roof: 0,
  brick: 1,
  greenTrim: 2,
  redTrim: 3,
  terracotta: 4,
  concrete: 5,
  glass: 6,
} as const;

type Finish = [kind: number, colour: Color];
const finishes = (kind: number, ...hexes: number[]): Finish[] =>
  hexes.map((hex) => [kind, new Color(hex)]);

const BRICK = finishes(KIND.brick, 0x9c6352, 0x86564a, 0xa77e66, 0xbba183);
const TERRACOTTA = finishes(KIND.terracotta, 0xddd0b4, 0xd3bd97, 0xe2dccc);
const CONCRETE = finishes(KIND.concrete, 0xb9b4a9, 0xa8a59e, 0xc6c0b2);
const STUCCO = [
  ...finishes(KIND.greenTrim, 0xd8cbaa, 0xc6b08a, 0xdcd6c6, 0xbfc0ac),
  ...finishes(KIND.redTrim, 0xd2c2a0),
];
const GLASS = finishes(KIND.glass, 0x6f909f, 0x7d9a9c, 0x5f7688);

/** The Market's own blocks are mostly cream and tan paint or brick, as photos of it show. */
const MARKET = [...STUCCO, ...BRICK];
const LOW = [...BRICK, ...STUCCO, ...CONCRETE];
const MIDDLE = [...BRICK, ...TERRACOTTA, ...CONCRETE];
const TALL = [
  ...GLASS,
  ...GLASS,
  ...CONCRETE,
  ...TERRACOTTA,
  BRICK[3] as Finish,
];
/** Roughly the middle of the Market, and how far its blocks reach from there. Estimates. */
const MARKET_AT = { x: 0, z: -70, reach: 130 };

const ROOF_COLOURS = [0x6f6d69, 0x85827c, 0x5f6366].map(
  (hex) => new Color(hex),
);

const BAY = 3; // metres between windows along a wall, a drawing choice
const STOREY = 3.4; // metres between window rows, a drawing choice
const SHOPFRONT = 3.9; // metres of ground floor, a drawing choice
const SINK = 0.5;
const GROUND_STEP = 5;
const SIDEWALK = 0.18; // the shop fronts stand on the paving, not under it
/** A wall whose ground varies less than this has one floor for all its bays. */
const LEVEL = 0.3;

/** The same number for the same block on every visit. */
function mix(...values: number[]): number {
  let h = 2166136261;
  for (const value of values) {
    h = Math.imul(h ^ value, 16777619);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

/**
 * The material and colour of one record: one roof level of an outline. An outline can cover many
 * blocks, so the place picks as well as the id. Towers use a coarser place, so that their
 * set-backs match.
 */
function finishOf(record: BuildingRecord, outer: Vector2[]): Finish {
  let x = 0;
  let z = 0;
  for (const p of outer) {
    x += p.x / outer.length;
    z += p.y / outer.length;
  }
  const height = record.top - record.ground;
  const near = Math.hypot(x - MARKET_AT.x, z - MARKET_AT.z) < MARKET_AT.reach;
  const list = height > 45 ? TALL : height > 22 ? MIDDLE : near ? MARKET : LOW;
  const cell = height > 45 ? 60 : 8;
  const pick = mix(record.id, Math.round(x / cell), Math.round(z / cell));
  return list[pick % list.length] as Finish;
}

/** Walls and flat roofs of every building in one geometry, plus the walls for collision. */
export function buildBuildings(
  records: BuildingRecord[],
  groundAt: (x: number, z: number) => number,
): { geometry: BufferGeometry; walls: Wall[] } {
  const position: number[] = [];
  const normal: number[] = [];
  const colour: number[] = [];
  // Window column (negative: no windows), metres above the bay's own ground floor, metres below
  // the roof, and metres above the building's datum, from which the window rows are counted.
  const facade: number[] = [];
  const kinds: number[] = [];
  const walls: Wall[] = [];

  for (const record of records) {
    const tar = ROOF_COLOURS[record.id % ROOF_COLOURS.length] as Color;
    const rings = record.rings.map((flat) => {
      const points: Vector2[] = [];
      for (let i = 0; i < flat.length; i += 2) {
        points.push(new Vector2((flat[i] ?? 0) / 10, (flat[i + 1] ?? 0) / 10));
      }
      return points;
    });
    const [kind, paint] = finishOf(record, rings[0] ?? []);

    // The game's ground may differ a little from the lidar, so look again before standing on it.
    let bottom = record.base;
    for (const ring of rings) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length] as Vector2;
        const steps = Math.ceil(a.distanceTo(b) / GROUND_STEP);
        for (let step = 0; step < steps; step++) {
          const t = step / steps;
          const y = groundAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
          bottom = Math.min(bottom, y - SINK);
        }
      });
    }

    const vertex = (
      x: number,
      y: number,
      z: number,
      n: [number, number, number],
      c: Color,
      f: [number, number, number, number],
      k: number,
    ): void => {
      position.push(x, y, z);
      normal.push(...n);
      colour.push(c.r, c.g, c.b);
      facade.push(...f);
      kinds.push(k);
    };

    for (const ring of rings) {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length] as Vector2;
        const length = a.distanceTo(b);
        if (length === 0) return;
        // Vector2.y is the world's z. The outer ring runs so that (dz, -dx) points outwards.
        const n: [number, number, number] = [
          (b.y - a.y) / length,
          0,
          (a.x - b.x) / length,
        ];
        const bays = length < 2.2 ? 0 : Math.max(1, Math.round(length / BAY));
        const floorOf = (from: number, to: number): number => {
          let highest = -Infinity;
          const steps = Math.max(2, Math.ceil(((to - from) * length) / 0.5));
          for (let step = 0; step <= steps; step++) {
            const t = from + ((to - from) * step) / steps;
            const y = groundAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
            highest = Math.max(highest, y);
          }
          return highest + SIDEWALK;
        };
        // Upper windows run level along a slope; the shop fronts step down it bay by bay.
        let floors = Array.from({ length: bays || 1 }, (_, bay) =>
          floorOf(bay / (bays || 1), (bay + 1) / (bays || 1)),
        );
        const highest = Math.max(...floors);
        if (highest - Math.min(...floors) < LEVEL) floors = [highest];
        floors.forEach((floor, part) => {
          const from = part / floors.length;
          const to = (part + 1) / floors.length;
          const corner = (t: number, y: number): void => {
            const column = bays > 0 ? t * bays : -1;
            vertex(
              a.x + (b.x - a.x) * t,
              y,
              a.y + (b.y - a.y) * t,
              n,
              paint,
              [column, y - floor, record.top - y, y - record.ground],
              kind,
            );
          };
          corner(from, bottom);
          corner(to, record.top);
          corner(to, bottom);
          corner(from, bottom);
          corner(from, record.top);
          corner(to, record.top);
        });
        walls.push({
          x1: a.x,
          z1: a.y,
          x2: b.x,
          z2: b.y,
          bottom,
          top: record.top,
        });
      });
    }

    const [outer = [], ...holes] = rings;
    const points = [outer, ...holes].flat();
    for (const face of ShapeUtils.triangulateShape(outer, holes)) {
      let [a, b, c] = face.map((i) => points[i] as Vector2) as [
        Vector2,
        Vector2,
        Vector2,
      ];
      // Seen from above, a front face must run this way round in (x, z).
      if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0) {
        [b, c] = [c, b];
      }
      for (const p of [a, b, c]) {
        vertex(p.x, record.top, p.y, [0, 1, 0], tar, [-1, 0, 0, 0], KIND.roof);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colour, 3));
  geometry.setAttribute("facade", new Float32BufferAttribute(facade, 4));
  geometry.setAttribute("kind", new Float32BufferAttribute(kinds, 1));
  geometry.computeBoundingSphere();
  return { geometry, walls };
}

const metres = (value: number): string => value.toFixed(2);

/** Paints ground-floor shop fronts, framed windows and a cornice on the walls. */
const FACADE = `#include <color_fragment>
  if (vKind > 0.5) {
    float column = vFacade.x;
    float h = vFacade.y;
    float d = vFacade.z;
    float kind = floor(vKind + 0.5);
    float wx = fwidth(column) + 1e-4;
    float wh = fwidth(h) + 1e-4;
    float x = fract(column);
    float bay = floor(column);
    vec3 wall = diffuseColor.rgb;
    vec3 trim = kind == 2.0 ? vec3(0.07, 0.17, 0.12)
      : kind == 3.0 ? vec3(0.2, 0.055, 0.045)
      : kind == 1.0 ? vec3(0.55, 0.5, 0.42)
      : wall * 0.55;
    vec3 pale = mix(wall, vec3(0.75, 0.72, 0.65), 0.45);
    vec3 paint = wall;
    // Brick courses and joints, only near enough to be wider than a pixel.
    if (kind == 1.0) {
      float course = floor(h / 0.08);
      float joint = max(step(0.85, fract(h / 0.08)), step(0.93, fract(column * 13.0 + course * 0.5)));
      paint *= 1.0 + (joint * 0.16 - 0.03) * (1.0 - smoothstep(0.012, 0.03, max(wh, wx * 3.0)));
    }

    float above = vFacade.w - ${metres(SHOPFRONT)};
    float row = floor(above / ${metres(STOREY)});
    float up = above - row * ${metres(STOREY)};
    float y = up / ${metres(STOREY)};
    float wy = fwidth(vFacade.w) / ${metres(STOREY)} + 1e-4;
    // Whole windows only: clear of the shop fronts below and of the cornice above.
    bool storey = column >= 0.0 && above >= 0.0 && h - up >= ${metres(SHOPFRONT - 0.5)}
      && d - (${metres(STOREY)} - up) >= 0.35;
    float far = clamp(max(wx, wy) * 2.5 - 0.3, 0.0, 1.0);
    float shade = fract(sin(bay * 12.9898 + row * 78.233) * 43758.5453);
    vec3 glass = mix(vec3(0.035, 0.06, 0.085), vec3(0.13, 0.2, 0.28), smoothstep(0.3, 0.85, y) * 0.7 + shade * 0.2);

    if (storey && kind == 6.0) {
      vec3 pane = mix(glass, wall, 0.45);
      float inside = band(0.04, 0.96, x, wx) * band(0.2, 0.98, y, wy);
      paint = mix(paint, pane, mix(inside, 0.72, far));
    } else if (storey) {
      float frame = band(0.2, 0.8, x, wx) * band(0.2, 0.83, y, wy);
      float pane = band(0.24, 0.76, x, wx) * band(0.25, 0.79, y, wy);
      float bars = max(band(0.485, 0.515, x, wx), band(0.55, 0.575, y, wy));
      float sill = band(0.17, 0.83, x, wx) * band(0.15, 0.2, y, wy);
      vec3 near = mix(paint, trim, frame);
      near = mix(near, mix(glass, trim, bars * 0.8), pane);
      near = mix(near, pale, sill);
      paint = mix(near, mix(wall, mix(glass, trim, 0.2), 0.36), far);
    }

    // The ground floor: a stone base, shop windows, then a sign board under a belt course.
    float tall = h + d;
    if (tall >= 4.0 && h < ${metres(SHOPFRONT)}) {
      float fx = clamp(wx * 2.5 - 0.3, 0.0, 1.0);
      vec3 base = mix(wall * 0.72, vec3(0.3, 0.29, 0.27), 0.3);
      paint = mix(paint, base, 1.0 - smoothstep(0.45 - wh, 0.45 + wh, h));
      if (column >= 0.0) {
        float front = band(0.07, 0.93, x, wx) * band(0.45, 3.0, h, wh);
        float pane = band(0.11, 0.89, x, wx) * band(0.55, 2.9, h, wh);
        float bars = max(max(band(0.36, 0.385, x, wx), band(0.64, 0.665, x, wx)), band(2.3, 2.38, h, wh));
        vec3 shop = mix(vec3(0.045, 0.05, 0.055), vec3(0.15, 0.18, 0.2), smoothstep(0.6, 2.9, h) * 0.7) + vec3(0.05, 0.03, 0.0) * shade;
        paint = mix(paint, mix(trim, mix(shop, trim, bars), pane), mix(front, 0.7, fx));
        float pick = fract(sin(bay * 43.17 + vKind * 7.3) * 9631.7);
        vec3 board = pick < 0.3 ? vec3(0.05, 0.13, 0.09)
          : pick < 0.55 ? vec3(0.23, 0.045, 0.035)
          : pick < 0.7 ? vec3(0.03, 0.05, 0.11)
          : pale;
        paint = mix(paint, board, band(0.07, 0.93, x, wx) * band(3.05, 3.55, h, wh));
      }
      paint = mix(paint, pale, band(3.65, ${metres(SHOPFRONT)}, h, wh));
    }

    // The cornice, with the shadow it throws under it.
    float wd = fwidth(d) + 1e-4;
    vec3 cap = kind == 6.0 ? wall * 0.6 : pale;
    paint = mix(paint, cap, 1.0 - smoothstep(0.3 - wd, 0.3 + wd, d));
    paint = mix(paint, wall * 0.55, band(0.3, 0.5, d, wd));
    diffuseColor.rgb = paint;
  }`;

/** A Lambert material that paints the facades in the shader, so that they cost no geometry. */
function facadeMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec4 facade;\nattribute float kind;\nvarying vec4 vFacade;\nvarying float vKind;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvFacade = facade;\nvKind = kind;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec4 vFacade;
        varying float vKind;
        // How much of a pixel, w wide at v, lies between lo and hi.
        float band(float lo, float hi, float v, float w) {
          return clamp((min(v + 0.5 * w, hi) - max(v - 0.5 * w, lo)) / w, 0.0, 1.0);
        }`,
      )
      .replace("#include <color_fragment>", FACADE);
  };
  return material;
}

export async function loadBuildings(context: PartContext): Promise<WorldPart> {
  const response = await fetch(`${context.dataUrl}buildings.json`);
  if (!response.ok) {
    throw new Error(`buildings.json: ${response.status}`);
  }
  const { buildings } = (await response.json()) as {
    buildings: BuildingRecord[];
  };
  const { geometry, walls } = buildBuildings(buildings, context.groundAt);
  const object = new Mesh(geometry, facadeMaterial());
  object.name = "buildings";
  object.castShadow = true;
  object.receiveShadow = true;
  return { object, walls };
}
