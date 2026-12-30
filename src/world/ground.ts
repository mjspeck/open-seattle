// The bare ground from the baked USGS heights, and the bay as one level sheet.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
} from "three";
import { type GroundMeta, type HeightGrid, readGround } from "./height-grid.ts";

/** How far the land goes on, level, past the outer grid. The haze hides its end. */
const APRON = 9000;

const LAND = new Color(0x8f8d80);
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
      color.copy(LAND).lerp(SLOPE, Math.min(rise * 2.5, 1));
      if (height < seaLevel + 1) color.copy(SHORE);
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
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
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
  for (const geometry of [
    gridGeometry(inner, seaLevel),
    gridGeometry(outer, seaLevel, inner.spec),
    apronGeometry(outer, seaLevel),
  ]) {
    const mesh = new Mesh(geometry, land);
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
