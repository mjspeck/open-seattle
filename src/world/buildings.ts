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

const WALL_COLOURS = [
  0xb4766a, 0xc9b79c, 0xd8cfc0, 0x9c8f83, 0xa9b0ae, 0xbf9a76, 0x8f9aa5,
  0xc7c2b8,
].map((hex) => new Color(hex));
const ROOF_COLOURS = [0x6f6d69, 0x85827c, 0x5f6366].map(
  (hex) => new Color(hex),
);

const BAY = 3; // metres between windows along a wall, a drawing choice
const STOREY = 3.4; // metres between window rows, a drawing choice
const SINK = 0.5;
const GROUND_STEP = 5;

/** Walls and flat roofs of every building in one geometry, plus the walls for collision. */
export function buildBuildings(
  records: BuildingRecord[],
  groundAt: (x: number, z: number) => number,
): { geometry: BufferGeometry; walls: Wall[] } {
  const position: number[] = [];
  const normal: number[] = [];
  const colour: number[] = [];
  // Window column, window row, metres below the roof. A negative row means no windows.
  const facade: number[] = [];
  const walls: Wall[] = [];

  for (const record of records) {
    const paint = WALL_COLOURS[record.id % WALL_COLOURS.length] as Color;
    const tar = ROOF_COLOURS[record.id % ROOF_COLOURS.length] as Color;
    const rings = record.rings.map((flat) => {
      const points: Vector2[] = [];
      for (let i = 0; i < flat.length; i += 2) {
        points.push(new Vector2((flat[i] ?? 0) / 10, (flat[i + 1] ?? 0) / 10));
      }
      return points;
    });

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
      f: [number, number, number],
    ): void => {
      position.push(x, y, z);
      normal.push(...n);
      colour.push(c.r, c.g, c.b);
      facade.push(...f);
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
        const bays = Math.floor(length / BAY);
        const corner = (p: Vector2, column: number, y: number): void => {
          const row = bays > 0 ? (y - record.ground) / STOREY : -1000;
          vertex(p.x, y, p.y, n, paint, [column, row, record.top - y]);
        };
        corner(a, 0, bottom);
        corner(b, bays, record.top);
        corner(b, bays, bottom);
        corner(a, 0, bottom);
        corner(a, 0, record.top);
        corner(b, bays, record.top);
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
        vertex(p.x, record.top, p.y, [0, 1, 0], tar, [0, -1000, 0]);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colour, 3));
  geometry.setAttribute("facade", new Float32BufferAttribute(facade, 3));
  geometry.computeBoundingSphere();
  return { geometry, walls };
}

/** A Lambert material that paints a grid of windows on the walls. */
function facadeMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 facade;\nvarying vec3 vFacade;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvFacade = facade;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFacade;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (vFacade.y > 0.0 && vFacade.z > 0.9) {
          vec2 cell = fract(vFacade.xy);
          vec2 soft = fwidth(vFacade.xy);
          vec2 pane = smoothstep(vec2(0.22, 0.28) - soft, vec2(0.22, 0.28) + soft, cell)
            - smoothstep(vec2(0.78, 0.8) - soft, vec2(0.78, 0.8) + soft, cell);
          // Far away the windows are smaller than a pixel, so blend to their average.
          float far = clamp(max(soft.x, soft.y) * 2.0 - 0.3, 0.0, 1.0);
          float glass = mix(pane.x * pane.y, 0.29, far);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.07, 0.1), glass * 0.85);
        }`,
      );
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
