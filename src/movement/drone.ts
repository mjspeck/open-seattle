// The drone: flies level the way you look, and up and down on its own keys. It passes through
// buildings, so that surveying is never stopped by a wall, but it stays above the ground, the
// water and the walkable surfaces under it.
import type { Intent, Land } from "./walker.ts";

/** Metres a second. Fast crosses the 800 m map in about 10 seconds. */
const CRUISE = 15;
const FAST = 85;
const CLIMB = 12;
const FAST_CLIMB = 40;
/** How quickly the speed follows the keys, per second. */
const START = 3;
const BRAKE = 4;
/** Metres kept between the drone and whatever is under it. */
export const CLEARANCE = 1;
/** Metres above the sea. */
export const CEILING = 500;

export interface FlightIntent extends Omit<Intent, "jump"> {
  /** -1 down to 1 up. */
  lift: number;
}

export class Drone {
  x = 0;
  y = 0;
  z = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private readonly land: Land;

  constructor(land: Land) {
    this.land = land;
  }

  /** Puts the drone at a spot, brought inside the limits, with an upward speed. */
  start(x: number, y: number, z: number, rise = 0): void {
    const { minX, maxX, minZ, maxZ } = this.land.limits;
    this.x = Math.min(Math.max(x, minX), maxX);
    this.z = Math.min(Math.max(z, minZ), maxZ);
    this.y = this.within(y, y);
    this.vx = this.vz = 0;
    this.vy = rise;
  }

  /** A height held between what is below `under` and the ceiling. */
  private within(y: number, under: number): number {
    const { land, x, z } = this;
    const below = Math.max(
      land.groundAt(x, z),
      land.seaLevel,
      land.surfaceAt(x, z, under) ?? Number.NEGATIVE_INFINITY,
    );
    return Math.max(Math.min(y, land.seaLevel + CEILING), below + CLEARANCE);
  }

  update(seconds: number, intent: FlightIntent): void {
    const steps = Math.max(1, Math.ceil(seconds * 60));
    for (let i = 0; i < steps; i++) this.step(seconds / steps, intent);
  }

  private step(h: number, intent: FlightIntent): void {
    let { right, forward } = intent;
    const length = Math.hypot(right, forward);
    if (length > 1) {
      right /= length;
      forward /= length;
    }
    const sin = Math.sin(intent.yaw);
    const cos = Math.cos(intent.yaw);
    const speed = intent.run ? FAST : CRUISE;
    const ease = 1 - Math.exp(-(length > 0 ? START : BRAKE) * h);
    this.vx += ((sin * forward + cos * right) * speed - this.vx) * ease;
    this.vz += ((-cos * forward + sin * right) * speed - this.vz) * ease;
    const climb = intent.lift * (intent.run ? FAST_CLIMB : CLIMB);
    this.vy += (climb - this.vy) * (1 - Math.exp(-BRAKE * h));

    const { minX, maxX, minZ, maxZ } = this.land.limits;
    this.x = Math.min(Math.max(this.x + this.vx * h, minX), maxX);
    this.z = Math.min(Math.max(this.z + this.vz * h, minZ), maxZ);
    const to = this.y + this.vy * h;
    this.y = this.within(to, this.y);
    if (this.y !== to) this.vy = 0;
  }
}
