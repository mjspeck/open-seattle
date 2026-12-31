// The bare ground from the baked USGS heights, and the bay as one level sheet.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import { type GroundMeta, type HeightGrid, readGround } from "./height-grid.ts";
import { BEARING, WALK_COLOUR, WALK_TILE, walkTexture } from "./streets.ts";

/** How far the land goes on, level, past the outer grid. The haze hides its end. */
const APRON = 9000;

/**
 * The city blocks are built up, so flat land is worn concrete, a shade darker than the sidewalks.
 * Only steep banks are left green. Both the colour and the grade are estimates.
 */
const LAND = new Color(0x969289);
const GREEN_FROM = 0.25;
const GREEN_BY = 0.55;
const SLOPE = new Color(0x6f7458);
const SHORE = new Color(0x5d5a4e);

export interface Ground {
  object: Group;
  /** Bare ground height in metres, NAVD88. */
  heightAt(x: number, z: number): number;
  /** Mean sea level in metres, NAVD88. */
  seaLevel: number;
}

/** A mesh of one grid. `hole` leaves out the cells that a finer grid covers. */
function gridGeometry(
  grid: HeightGrid,
  seaLevel: number,
  hole?: HeightGrid["spec"],
): BufferGeometry {
  const { cols, rows, spec } = grid;
  const positions = new Float32Array(cols * rows * 3);
  const colors = new Float32Array(cols * rows * 3);
  const color = new Color();
  const paved = new Float32Array(cols * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const height = grid.point(col, row);
      const at = (row * cols + col) * 3;
      positions.set(
        [spec.minX + col * spec.step, height, spec.minZ + row * spec.step],
        at,
      );
      const east = grid.point(Math.min(col + 1, cols - 1), row);
      const south = grid.point(col, Math.min(row + 1, rows - 1));
      const rise = Math.hypot(east - height, south - height) / spec.step;
      const green = Math.min(
        Math.max((rise - GREEN_FROM) / (GREEN_BY - GREEN_FROM), 0),
        1,
      );
      const shore = height < seaLevel + 1;
      color.copy(LAND).lerp(SLOPE, green);
      if (shore) color.copy(SHORE);
      paved[row * cols + col] = shore ? 0 : 1 - green;
      colors.set([color.r, color.g, color.b], at);
    }
  }

  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row++) {
    for (let col = 0; col < cols - 1; col++) {
      const x = spec.minX + col * spec.step;
      const z = spec.minZ + row * spec.step;
      if (
        hole &&
        x >= hole.minX &&
        x < hole.maxX &&
        z >= hole.minZ &&
        z < hole.maxZ
      ) {
        continue;
      }
      const a = row * cols + col;
      const b = a + cols;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.setAttribute("paved", new BufferAttribute(paved, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The bare land with slab joints and patches on its paved parts. It borrows the sidewalk's texture,
 * divided by that texture's average, so the colour stays the land's own.
 */
function pavedMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ vertexColors: true });
  const [r, g, b] = WALK_COLOUR;
  const average = new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
  const uniforms = {
    paving: { value: walkTexture() },
    pavingAverage: { value: average },
  };
  const cos = Math.cos(BEARING).toFixed(4);
  const sin = Math.sin(BEARING).toFixed(4);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float paved;
        varying float vPaved;
        varying vec2 vSpot;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vPaved = paved;
        vSpot = position.xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform sampler2D paving;
        uniform vec3 pavingAverage;
        varying float vPaved;
        varying vec2 vSpot;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 slab = vec2(
          vSpot.x * ${cos} + vSpot.y * ${sin},
          vSpot.y * ${cos} - vSpot.x * ${sin}
        ) / ${WALK_TILE.toFixed(1)};
        float wear = sin(vSpot.x * 0.31 + 2.0 * sin(vSpot.y * 0.23))
          * sin(vSpot.y * 0.19 + 2.0 * sin(vSpot.x * 0.13));
        diffuseColor.rgb *= mix(
          vec3(1.0),
          texture2D(paving, slab).rgb / pavingAverage * (1.0 + 0.1 * wear),
          vPaved
        );`,
      );
  };
  return material;
}

/** Carries the outer grid's edge straight outwards, so the land has no cliff at its end. */
function apronGeometry(grid: HeightGrid, seaLevel: number): BufferGeometry {
  const { cols, rows, spec } = grid;
  const edge: [number, number][] = [];
  for (let col = 0; col < cols - 1; col++) edge.push([col, 0]);
  for (let row = 0; row < rows - 1; row++) edge.push([cols - 1, row]);
  for (let col = cols - 1; col > 0; col--) edge.push([col, rows - 1]);
  for (let row = rows - 1; row > 0; row--) edge.push([0, row]);

  const positions: number[] = [];
  const colors: number[] = [];
  for (const [col, row] of edge) {
    const x = spec.minX + col * spec.step;
    const z = spec.minZ + row * spec.step;
    const height = grid.point(col, row);
    const outX = col === 0 ? -APRON : col === cols - 1 ? APRON : 0;
    const outZ = row === 0 ? -APRON : row === rows - 1 ? APRON : 0;
    positions.push(x, height, z, x + outX, height, z + outZ);
    const { r, g, b } = height < seaLevel + 1 ? SHORE : LAND;
    colors.push(r, g, b, r, g, b);
  }
  const indices: number[] = [];
  for (let i = 0; i < edge.length; i++) {
    const a = i * 2;
    const b = ((i + 1) % edge.length) * 2;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  geometry.setAttribute(
    "color",
    new BufferAttribute(new Float32Array(colors), 3),
  );
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export async function loadGround(dataUrl: string): Promise<Ground> {
  const get = async (name: string): Promise<Response> => {
    const response = await fetch(`${dataUrl}${name}`);
    if (!response.ok) throw new Error(`Could not load ${name}.`);
    return response;
  };
  const [meta, data] = await Promise.all([
    get("ground.json").then((r) => r.json() as Promise<GroundMeta>),
    get("ground.bin").then((r) => r.arrayBuffer()),
  ]);
  const { inner, outer, heightAt, seaLevel } = readGround(meta, data);

  const land = new MeshLambertMaterial({ vertexColors: true });
  const object = new Group();
  // Only the inner grid can be walked on, so only it is near enough to show joints.
  for (const [geometry, material] of [
    [gridGeometry(inner, seaLevel), pavedMaterial()],
    [gridGeometry(outer, seaLevel, inner.spec), land],
    [apronGeometry(outer, seaLevel), land],
  ] as const) {
    const mesh = new Mesh(geometry, material);
    mesh.receiveShadow = true;
    object.add(mesh);
  }

  const bay = new Mesh(
    new PlaneGeometry(APRON * 4, APRON * 4).rotateX(-Math.PI / 2),
    new MeshLambertMaterial({ color: 0x3f6478 }),
  );
  bay.position.y = seaLevel;
  bay.receiveShadow = true;
  object.add(bay);

  return { object, heightAt, seaLevel };
}
