/** Heights on an even grid, as pipeline/ground.py bakes them. */

export interface GridSpec {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  step: number;
}

export interface GroundMeta {
  /** Metres, NAVD88. */
  seaLevel: number;
  inner: GridSpec;
  outer: GridSpec;
}

export class HeightGrid {
  readonly spec: GridSpec;
  readonly cols: number;
  readonly rows: number;
  private readonly centimetres: Int16Array;

  constructor(spec: GridSpec, centimetres: Int16Array) {
    this.spec = spec;
    this.cols = (spec.maxX - spec.minX) / spec.step + 1;
    this.rows = (spec.maxZ - spec.minZ) / spec.step + 1;
    if (centimetres.length !== this.cols * this.rows) {
      throw new Error("The ground file does not match ground.json.");
    }
    this.centimetres = centimetres;
  }

  /** Height in metres of one grid point. */
  point(col: number, row: number): number {
    return (this.centimetres[row * this.cols + col] ?? 0) / 100;
  }

  contains(x: number, z: number): boolean {
    const { minX, maxX, minZ, maxZ } = this.spec;
    return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
  }

  /**
   * Height at any spot, on the same two triangles per cell that are drawn: the diagonal runs from
   * the south-west corner to the north-east one. Spots outside take the height of the nearest edge.
   */
  at(x: number, z: number): number {
    const { minX, minZ, step } = this.spec;
    const gx = Math.min(Math.max((x - minX) / step, 0), this.cols - 1);
    const gz = Math.min(Math.max((z - minZ) / step, 0), this.rows - 1);
    const col = Math.min(Math.floor(gx), this.cols - 2);
    const row = Math.min(Math.floor(gz), this.rows - 2);
    const fx = gx - col;
    const fz = gz - row;
    const northEast = this.point(col + 1, row);
    const southWest = this.point(col, row + 1);
    if (fx + fz <= 1) {
      const northWest = this.point(col, row);
      return (
        northWest + fx * (northEast - northWest) + fz * (southWest - northWest)
      );
    }
    const southEast = this.point(col + 1, row + 1);
    return (
      southEast +
      (1 - fx) * (southWest - southEast) +
      (1 - fz) * (northEast - southEast)
    );
  }
}

/** Splits ground.bin into its two grids and answers for the finer one where it reaches. */
export function readGround(meta: GroundMeta, data: ArrayBuffer) {
  const all = new Int16Array(data);
  const { inner: a, outer: b } = meta;
  const innerCount =
    ((a.maxX - a.minX) / a.step + 1) * ((a.maxZ - a.minZ) / a.step + 1);
  const inner = new HeightGrid(a, all.subarray(0, innerCount));
  const outer = new HeightGrid(b, all.subarray(innerCount));
  const heightAt = (x: number, z: number): number =>
    (inner.contains(x, z) ? inner : outer).at(x, z);
  return { inner, outer, heightAt, seaLevel: meta.seaLevel };
}
