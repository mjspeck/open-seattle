/**
 * The land and water from the ground's outer grid to the horizon, from the heights that
 * pipeline/surroundings.py bakes. It is scenery, drawn true to scale in a pass of its own: see
 * docs/adr/0004-draw-distant-land-in-its-own-pass.md.
 */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshLambertMaterial,
  Sphere,
  SRGBColorSpace,
  Vector3,
} from "three";
import type { HeightGrid } from "./height-grid.ts";
import { BEARING } from "./streets.ts";

/** As surroundings.json holds it. */
export interface SurroundingsMeta {
  azimuths: number;
  rings: number;
  /** Half the side of the ground's outer grid, metres. */
  first: number;
  growth: number;
  /** Ring radius at which the square rings have become circles. */
  roundBy: number;
}

const EARTH_RADIUS = 6_371_000;
/** Refraction bends sight down and lifts far things by about this share of the Earth's drop. */
const REFRACTION = 0.13;

/** Metres that the curve of the Earth hides of a thing this far from the Market. */
export const drop = (distance: number): number =>
  (distance * distance * (1 - REFRACTION)) / (2 * EARTH_RADIUS);

/** The land drawn in pieces, so that what is behind the viewer is not drawn. */
const SECTORS = 8;

interface Points {
  position: Float32Array;
  /** Metres above the sea, and 1 for water. */
  surface: Float32Array;
}

/** The edge of the outer grid, clockwise from grid north, as the first ring. */
function edgeOf(grid: HeightGrid): [col: number, row: number][] {
  const { cols, rows } = grid;
  const middle = (cols - 1) / 2;
  const edge: [number, number][] = [];
  for (let col = middle; col < cols - 1; col++) edge.push([col, 0]);
  for (let row = 0; row < rows - 1; row++) edge.push([cols - 1, row]);
  for (let col = cols - 1; col > 0; col--) edge.push([col, rows - 1]);
  for (let row = rows - 1; row > 0; row--) edge.push([0, row]);
  for (let col = 0; col < middle; col++) edge.push([col, 0]);
  return edge;
}

/** The bearing of a point, 0 up to a full turn, clockwise from grid north. */
const bearingOf = (x: number, z: number): number =>
  (Math.atan2(x, -z) + 2 * Math.PI) % (2 * Math.PI);

/**
 * Every point of the mesh: the outer grid's own edge, so that no seam opens, then the baked rings.
 */
export function surroundingPoints(
  meta: SurroundingsMeta,
  heights: Int16Array,
  outer: HeightGrid,
  seaLevel: number,
): Points & { edge: number } {
  const { azimuths, rings, first, growth, roundBy } = meta;
  if (heights.length !== azimuths * rings) {
    throw new Error("surroundings.bin does not match surroundings.json.");
  }
  const edge = edgeOf(outer);
  const count = edge.length + heights.length;
  const position = new Float32Array(count * 3);
  const surface = new Float32Array(count * 2);

  edge.forEach(([col, row], i) => {
    const height = outer.point(col, row);
    position[i * 3] = outer.spec.minX + col * outer.spec.step;
    position[i * 3 + 1] = Math.max(height, seaLevel);
    position[i * 3 + 2] = outer.spec.minZ + row * outer.spec.step;
    surface[i * 2] = height - seaLevel;
    surface[i * 2 + 1] = height < seaLevel ? 1 : 0;
  });

  let at = edge.length;
  for (let ring = 0; ring < rings; ring++) {
    const radius = first * (1 + growth) ** (ring + 1);
    const round = Math.min(
      Math.max(1 - Math.log(radius / first) / Math.log(roundBy / first), 0),
      1,
    );
    for (let i = 0; i < azimuths; i++, at++) {
      const bearing = (i * 2 * Math.PI) / azimuths;
      const sin = Math.sin(bearing);
      const cos = Math.cos(bearing);
      const square = 1 / Math.max(Math.abs(sin), Math.abs(cos));
      const distance = radius * (1 + (square - 1) * round);
      const code = heights[ring * azimuths + i] as number;
      const water = code < 0;
      // -1 is the sea; less is a lake at its own height.
      const height = !water ? code : code === -1 ? seaLevel : -1 - code;
      position[at * 3] = distance * sin;
      position[at * 3 + 1] = height - drop(distance);
      position[at * 3 + 2] = -distance * cos;
      surface[at * 2] = height - seaLevel;
      surface[at * 2 + 1] = water ? 1 : 0;
    }
  }
  return { position, surface, edge: edge.length };
}

/** Triangles of each sector: a stitch from the edge to the first ring, then ring to ring. */
export function surroundingIndices(
  { azimuths, rings }: SurroundingsMeta,
  { position, edge }: Points & { edge: number },
): number[][] {
  const sectors: number[][] = Array.from({ length: SECTORS }, () => []);
  const turn = 2 * Math.PI;
  const sectorOf = (bearing: number): number[] =>
    sectors[
      Math.min(Math.floor((bearing / turn) * SECTORS), SECTORS - 1)
    ] as [];
  const angle = (i: number): number =>
    i < edge
      ? bearingOf(position[i * 3] as number, position[i * 3 + 2] as number)
      : turn;

  // Both loops start at grid north; step along whichever has the nearer next point.
  let a = 0;
  let b = 0;
  while (a < edge || b < azimuths) {
    const nextA = a + 1 < edge ? angle(a + 1) : turn;
    const nextB = ((b + 1) * turn) / azimuths;
    const inner = a % edge;
    const outer = edge + (b % azimuths);
    if (b >= azimuths || (a < edge && nextA <= nextB)) {
      sectorOf((b * turn) / azimuths).push(inner, (a + 1) % edge, outer);
      a++;
    } else {
      const next = edge + ((b + 1) % azimuths);
      sectorOf((b * turn) / azimuths).push(inner, next, outer);
      b++;
    }
  }

  for (let ring = 0; ring + 1 < rings; ring++) {
    const near = edge + ring * azimuths;
    const far = near + azimuths;
    for (let i = 0; i < azimuths; i++) {
      const j = (i + 1) % azimuths;
      sectorOf((i * turn) / azimuths).push(
        near + i,
        near + j,
        far + i,
        near + j,
        far + j,
        far + i,
      );
    }
  }
  return sectors;
}

/** A colour as the shader source writes it, in linear light. */
const vec3 = (hex: number): string => {
  const { r, g, b } = new Color(hex);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};

/**
 * GLSL for the city seen from far off, at a spot (x, z): blocks of roofs, streets and trees, as
 * roofs that even out to their average
 * where they are too small to see. ground.ts
 * paints the outer grid with it too, so that no edge shows. The colours are estimates.
 */
export const TOWN_GLSL = `
  float speck(vec2 cell) {
    vec3 p = fract(vec3(cell.xyx) * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  // How much of a pattern to flatten to its average, for cells this small on screen.
  float tooSmall(vec2 p) {
    vec2 size = fwidth(p);
    return clamp(max(size.x, size.y) * 1.5 - 0.5, 0.0, 1.0);
  }
  // Smooth patches one unit across.
  float patches(vec2 p) {
    vec2 cell = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float value = mix(
      mix(speck(cell), speck(cell + vec2(1.0, 0.0)), f.x),
      mix(speck(cell + vec2(0.0, 1.0)), speck(cell + vec2(1.0, 1.0)), f.x),
      f.y);
    return mix(value, 0.5, tooSmall(p));
  }
  vec3 town(vec2 spot) {
    // Blocks along the downtown street grid, each cut into roofs and yards of about 18 m.
    vec2 p = vec2(
      spot.x * ${Math.cos(BEARING).toFixed(4)} + spot.y * ${Math.sin(BEARING).toFixed(4)},
      spot.y * ${Math.cos(BEARING).toFixed(4)} - spot.x * ${Math.sin(BEARING).toFixed(4)});
    vec2 lot = p / 18.0;
    float one = speck(floor(lot));
    vec3 roof = one < 0.25 ? ${vec3(0x4b5542)} : mix(${vec3(0x74716c)}, ${vec3(0xaaa49a)}, speck(floor(lot) + 17.0));
    vec3 mean = ${vec3(0x808077)};
    vec3 built = mix(roof, mean, tooSmall(lot));
    vec2 block = p / vec2(96.0, 72.0);
    vec2 road = step(fract(block), vec2(0.13, 0.17));
    float street = mix(max(road.x, road.y), 0.28, tooSmall(block * 4.0));
    built = mix(built, ${vec3(0x5c5e60)}, street);
    return built * (0.78 + 0.25 * patches(spot / 90.0) + 0.2 * patches(spot / 650.0));
  }`;

/**
 * The colours of the far land, chosen by height, slope and distance. All are estimates, and so are
 * the snow line of late December, about 1,000 m, and where forest gives way to rock.
 */
const PAINT = `#include <color_fragment>
  {
    float away = length(vSpot);
    float height = vSurface.x;
    float steep = 1.0 - vUp;
    float fine = patches(vSpot / 90.0);
    float broad = patches(vSpot / 650.0);
    // The city near by, as the ground's outer grid draws it, then streets and roofs among trees,
    // then forest.
    vec3 land = town(vSpot);
    vec3 forest = mix(${vec3(0x243230)}, ${vec3(0x404838)}, broad);
    float wooded = smoothstep(2000.0, 6000.0, away) * smoothstep(0.2, 0.6, broad * 0.6 + fine * 0.4 + 0.1);
    land = mix(land, forest, max(wooded, smoothstep(200.0, 500.0, height)));
    float rock = max(smoothstep(1500.0, 1900.0, height + 300.0 * broad), smoothstep(0.2, 0.45, steep) * smoothstep(700.0, 1200.0, height));
    land = mix(land, ${vec3(0x55514f)}, rock);
    float snow = smoothstep(750.0, 1350.0, height + (broad - 0.5) * 500.0 + (fine - 0.5) * 150.0);
    snow *= 1.0 - 0.55 * smoothstep(0.1, 0.35, steep) * (1.0 - smoothstep(2500.0, 3800.0, height));
    // Cliffs, gullies and timbered ribs break the snow up.
    snow *= 0.7 + 0.3 * smoothstep(0.25, 0.6, patches(vSpot / 420.0) + smoothstep(1800.0, 2600.0, height));
    vec3 cover = mix(${vec3(0xf6f8fb)}, ${vec3(0xbccbe2)}, smoothstep(0.35, 0.7, patches(vSpot / 800.0)));
    land = mix(land, cover, snow);
    if (height < 1.0 && away < 2500.0) land = ${vec3(0x5d5a4e)};
    // The sun is high here and the sky light is flat, so lean harder on the slopes that face the
    // sun, or a range reads as one flat shape. This changes the shade, not the heights.
    land *= 1.0 + mix(0.9, 0.7, snow) * clamp(vRelief, -0.35, 0.3) * smoothstep(250.0, 900.0, height);
    // The bay's own colour, as ground.ts draws it.
    diffuseColor.rgb = vWater > 0.5 ? ${vec3(0x3f6478)} : land;
  }`;

/**
 * The air between, in place of the near scene's fog. Up to 1.5 km it is that fog, so the two
 * passes meet without a step; beyond, it turns blue and thickens toward a limit that leaves the
 * ranges plain. The limit, the reach and the blue are estimates for a clear day.
 */
const HAZE_FRAGMENT = `{
    float near = smoothstep(600.0, 6000.0, min(vViewPosition.z, 1500.0));
    float away = length(vViewPosition);
    float air = near + (0.55 - near) * (1.0 - exp(-max(away - 1500.0, 0.0) / 34000.0));
    // The air thins with height, so summits and their snow stand clearer than their feet.
    air *= 1.0 - 0.5 * smoothstep(700.0, 2000.0, vSurface.x);
    vec3 tint = mix(hazeNear, hazeFar, smoothstep(2000.0, 30000.0, away));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, tint, air);
  }`;

/** `haze` is the near scene's fog colour, so that the two meet. */
function landMaterial(haze: Color): MeshLambertMaterial {
  const material = new MeshLambertMaterial();
  // Mixed into the finished pixel, so these two are in sRGB.
  const srgb = (colour: Color): Vector3 => {
    const { r, g, b } = colour.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
    return new Vector3(r, g, b);
  };
  const uniforms = {
    hazeNear: { value: srgb(haze) },
    hazeFar: { value: srgb(new Color(0x6890c2)) },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec2 surface;
        varying vec2 vSurface;
        varying float vWater;
        varying float vUp;
        varying float vRelief;
        varying vec2 vSpot;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vSurface = surface;
        vWater = surface.y;
        vUp = normal.y;
        // How much more the slope faces the sun than flat ground does; see scene.ts.
        vRelief = dot(normal, normalize(vec3(-0.45, 0.72, 0.52))) - 0.723;
        vSpot = position.xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 hazeNear;
        uniform vec3 hazeFar;
        varying vec2 vSurface;
        varying float vWater;
        varying float vUp;
        varying float vRelief;
        varying vec2 vSpot;
        ${TOWN_GLSL}`,
      )
      .replace("#include <color_fragment>", PAINT)
      .replace("#include <fog_fragment>", HAZE_FRAGMENT);
  };
  return material;
}

export function buildSurroundings(
  meta: SurroundingsMeta,
  heights: Int16Array,
  outer: HeightGrid,
  seaLevel: number,
  haze: Color,
): Group {
  const points = surroundingPoints(meta, heights, outer, seaLevel);
  const sectors = surroundingIndices(meta, points);

  const position = new BufferAttribute(points.position, 3);
  const surface = new BufferAttribute(points.surface, 2);
  // Normals from the whole mesh, so that no line shows where two sectors meet.
  const whole = new BufferGeometry();
  whole.setAttribute("position", position);
  whole.setIndex(sectors.flat());
  whole.computeVertexNormals();
  const normal = whole.getAttribute("normal");

  const material = landMaterial(haze);
  const group = new Group();
  group.name = "surroundings";
  const spot = new Vector3();
  for (const indices of sectors) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", position);
    geometry.setAttribute("normal", normal);
    geometry.setAttribute("surface", surface);
    geometry.setIndex(indices);
    // three.js would bound the shared points of every sector, not this one's.
    const centre = new Vector3();
    for (const i of indices) centre.add(spot.fromBufferAttribute(position, i));
    centre.divideScalar(indices.length);
    let radius = 0;
    for (const i of indices) {
      spot.fromBufferAttribute(position, i);
      radius = Math.max(radius, centre.distanceTo(spot));
    }
    geometry.boundingSphere = new Sphere(centre, radius);
    group.add(new Mesh(geometry, material));
  }
  return group;
}

export async function loadSurroundings(
  dataUrl: string,
  outer: HeightGrid,
  seaLevel: number,
  haze: Color,
): Promise<Group> {
  const get = async (name: string): Promise<Response> => {
    const response = await fetch(`${dataUrl}${name}`);
    if (!response.ok) throw new Error(`Could not load ${name}.`);
    return response;
  };
  const [meta, data] = await Promise.all([
    get("surroundings.json").then((r) => r.json() as Promise<SurroundingsMeta>),
    get("surroundings.bin").then((r) => r.arrayBuffer()),
  ]);
  return buildSurroundings(meta, new Int16Array(data), outer, seaLevel, haze);
}
