import type { Wall } from "../world/part.ts";

const BIN = 8;
const key = (i: number, j: number): string => `${i},${j}`;

/** Walls filed by the squares they cross, so a step only looks at the ones nearby. */
export class Walls {
  private readonly bins = new Map<string, Wall[]>();

  constructor(walls: readonly Wall[] = []) {
    for (const wall of walls) {
      this.visit(wall.x1, wall.z1, wall.x2, wall.z2, (i, j) => {
        const bin = this.bins.get(key(i, j));
        if (bin) bin.push(wall);
        else this.bins.set(key(i, j), [wall]);
      });
    }
  }

  private visit(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    each: (i: number, j: number) => void,
  ): void {
    for (
      let i = Math.floor(Math.min(x1, x2) / BIN);
      i <= Math.floor(Math.max(x1, x2) / BIN);
      i++
    ) {
      for (
        let j = Math.floor(Math.min(z1, z2) / BIN);
        j <= Math.floor(Math.max(z1, z2) / BIN);
        j++
      ) {
        each(i, j);
      }
    }
  }

  /**
   * Moves a circle out of every wall that reaches into its height, from `low` to `high`.
   * A wall whose top is at or below `low` is stepped over.
   */
  push(x: number, z: number, radius: number, low: number, high: number) {
    for (let pass = 0; pass < 2; pass++) {
      this.visit(x - radius, z - radius, x + radius, z + radius, (i, j) => {
        for (const wall of this.bins.get(key(i, j)) ?? []) {
          if (wall.top <= low || wall.bottom >= high) continue;
          const dx = wall.x2 - wall.x1;
          const dz = wall.z2 - wall.z1;
          const length = dx * dx + dz * dz;
          const t = length
            ? Math.min(
                Math.max(((x - wall.x1) * dx + (z - wall.z1) * dz) / length, 0),
                1,
              )
            : 0;
          const awayX = x - (wall.x1 + dx * t);
          const awayZ = z - (wall.z1 + dz * t);
          const away = Math.hypot(awayX, awayZ);
          if (away >= radius || away === 0) continue;
          x += (awayX / away) * (radius - away);
          z += (awayZ / away) * (radius - away);
        }
      });
    }
    return { x, z };
  }

  /** How far along the line from `a` to `b`, 0 to 1, it first meets a wall. 1 if it never does. */
  reach(
    a: { x: number; y: number; z: number },
    b: { x: number; y: number; z: number },
  ): number {
    let first = 1;
    const rx = b.x - a.x;
    const rz = b.z - a.z;
    this.visit(a.x, a.z, b.x, b.z, (i, j) => {
      for (const wall of this.bins.get(key(i, j)) ?? []) {
        const sx = wall.x2 - wall.x1;
        const sz = wall.z2 - wall.z1;
        const cross = rx * sz - rz * sx;
        if (cross === 0) continue;
        const t = ((wall.x1 - a.x) * sz - (wall.z1 - a.z) * sx) / cross;
        const u = ((wall.x1 - a.x) * rz - (wall.z1 - a.z) * rx) / cross;
        if (t < 0 || t >= first || u < 0 || u > 1) continue;
        const y = a.y + (b.y - a.y) * t;
        if (y >= wall.bottom && y <= wall.top) first = t;
      }
    });
    return first;
  }
}
