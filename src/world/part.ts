import type { Object3D } from "three";

/** What a part of the world may use while it loads. */
export interface PartContext {
  /** Folder that holds the baked files, with a trailing slash. */
  dataUrl: string;
  /** Bare ground height in metres, NAVD88. */
  groundAt(x: number, z: number): number;
}

/** A vertical wall the walker cannot pass, between two points, from bottom to top. */
export interface Wall {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  bottom: number;
  top: number;
}

export interface WorldPart {
  object: Object3D;
  walls?: Wall[];
  /** Height of the highest walkable surface of this part at or below `maxY`, or null. */
  surfaceAt?(x: number, z: number, maxY: number): number | null;
  update?(seconds: number): void;
}
