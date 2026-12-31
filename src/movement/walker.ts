// The walker's body: walking, running, jumping and what stops it. Speeds, size and jump follow
// Open DC's src/modules/player.js.
import type { Walls } from "./walls.ts";

export const RADIUS = 0.29;
export const HEIGHT = 1.74;
export const EYE = 1.655;
export const STEP = 0.45;
const WALK = 2;
const RUN = 6.2;
const GRAVITY = 19;
const JUMP = 6.1;
/** Bare ground that climbs more than this per metre is a wall of earth. */
const STEEP = 1.2;
/** Bare ground this far below the sea is deep water. */
const WADE = 0.3;
/** A surface no higher than this over the ground is paving: the rules for bare ground still hold. */
const PAVING = 0.2;

export interface Land {
  groundAt(x: number, z: number): number;
  /** Highest surface of a built part at or below `maxY`, or null. */
  surfaceAt(x: number, z: number, maxY: number): number | null;
  walls: Walls;
  seaLevel: number;
  limits: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface Intent {
  /** -1 left to 1 right. */
  right: number;
  /** -1 back to 1 forward. */
  forward: number;
  /** Radians clockwise from grid north. */
  yaw: number;
  run: boolean;
  jump: boolean;
}

export class Walker {
  x = 0;
  y = 0;
  z = 0;
  grounded = true;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  readonly land: Land;

  constructor(land: Land) {
    this.land = land;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /**
   * Stands the walker at a spot, on the ground or on a surface within a step of it, or on a deck
   * over deep water. With `from`, on the highest surface at or below that height instead.
   * Returns false, and stays put, where there is only deep water.
   */
  place(x: number, z: number, from?: number): boolean {
    const { land } = this;
    const { minX, maxX, minZ, maxZ } = land.limits;
    const toX = Math.min(Math.max(x, minX), maxX);
    const toZ = Math.min(Math.max(z, minZ), maxZ);
    const ground = land.groundAt(toX, toZ);
    let y = this.support(toX, toZ, from === undefined ? ground : from - STEP);
    const deep = land.seaLevel - WADE;
    if (y < deep) {
      const deck = land.surfaceAt(toX, toZ, Number.POSITIVE_INFINITY);
      if (deck === null || deck < deep) return false;
      y = deck;
    }
    this.x = toX;
    this.y = y;
    this.z = toZ;
    this.vx = this.vy = this.vz = 0;
    this.grounded = true;
    return true;
  }

  private support(x: number, z: number, y: number): number {
    const ground = this.land.groundAt(x, z);
    const built = this.land.surfaceAt(x, z, y + STEP);
    return built === null ? ground : Math.max(ground, built);
  }

  /** Whether the walker may move to a spot. Returns the spot after walls have pushed it, or null. */
  private tryMove(toX: number, toZ: number) {
    const { land } = this;
    const { minX, maxX, minZ, maxZ } = land.limits;
    const pushed = land.walls.push(
      toX,
      toZ,
      RADIUS,
      this.y + (this.grounded ? STEP : 0),
      this.y + HEIGHT,
    );
    const x = Math.min(Math.max(pushed.x, minX), maxX);
    const z = Math.min(Math.max(pushed.z, minZ), maxZ);
    const support = this.support(x, z, this.y);
    if (support > this.y + (this.grounded ? STEP : 0.05)) return null;
    const ground = land.groundAt(x, z);
    if (support - ground <= PAVING) {
      const run = Math.hypot(x - this.x, z - this.z);
      const from = land.groundAt(this.x, this.z);
      // Measure the climb from the earth, or the lift of the paving would hide it. In the air too,
      // or jump after jump would carry the walker up a bank.
      const climb =
        ground - (this.grounded ? Math.max(from, this.y - PAVING) : from);
      if (climb > STEEP * run + 1e-9) return null;
      const deep = land.seaLevel - WADE;
      if (ground < deep && from >= deep) return null;
    }
    return { x, z };
  }

  /**
   * Where walking straight from a spot towards another ends, or null if something is in the way.
   * The walker itself stays put.
   */
  walkTo(
    from: { x: number; y: number; z: number },
    toX: number,
    toZ: number,
  ): { x: number; y: number; z: number } | null {
    const { x, y, z, grounded } = this;
    this.x = from.x;
    this.y = from.y;
    this.z = from.z;
    this.grounded = true;
    const strides = Math.ceil(Math.hypot(toX - from.x, toZ - from.z) / 0.5);
    let open = true;
    for (let left = strides; open && left > 0; left--) {
      const move = this.tryMove(
        this.x + (toX - this.x) / left,
        this.z + (toZ - this.z) / left,
      );
      // A stride that starts on a wall is not pushed back, so look for the crossing too.
      const knee = this.y + STEP + 0.01;
      if (
        move &&
        this.land.walls.reach(
          { x: this.x, y: knee, z: this.z },
          { x: move.x, y: knee, z: move.z },
        ) === 1
      ) {
        this.x = move.x;
        this.z = move.z;
        this.y = this.support(this.x, this.z, this.y);
      } else {
        open = false;
      }
    }
    const end =
      open && Math.hypot(this.x - toX, this.z - toZ) < 0.35
        ? { x: this.x, y: this.y, z: this.z }
        : null;
    this.x = x;
    this.y = y;
    this.z = z;
    this.grounded = grounded;
    return end;
  }

  update(seconds: number, intent: Intent): void {
    // Small steps, so that nothing is thin enough to pass through.
    const steps = Math.max(1, Math.ceil(seconds * 120));
    for (let i = 0; i < steps; i++) this.step(seconds / steps, intent);
  }

  private step(h: number, intent: Intent): void {
    let { right, forward } = intent;
    const length = Math.hypot(right, forward);
    if (length > 1) {
      right /= length;
      forward /= length;
    }
    const sin = Math.sin(intent.yaw);
    const cos = Math.cos(intent.yaw);
    const speed = intent.run ? RUN : WALK;
    const ease = 1 - Math.exp(-(this.grounded ? 11 : 2.5) * h);
    this.vx += ((sin * forward + cos * right) * speed - this.vx) * ease;
    this.vz += ((-cos * forward + sin * right) * speed - this.vz) * ease;

    const toX = this.x + this.vx * h;
    const toZ = this.z + this.vz * h;
    // If the way is shut, slide along one axis.
    const move =
      this.tryMove(toX, toZ) ??
      this.tryMove(toX, this.z) ??
      this.tryMove(this.x, toZ);
    if (move) {
      this.x = move.x;
      this.z = move.z;
    } else {
      this.vx = this.vz = 0;
    }

    if (this.grounded && intent.jump) {
      this.vy = JUMP;
      this.grounded = false;
    }
    const support = this.support(this.x, this.z, this.y);
    if (this.grounded) {
      if (support >= this.y - STEP) this.y = support;
      else this.grounded = false;
    } else {
      this.vy -= GRAVITY * h;
      this.y += this.vy * h;
      if (this.vy <= 0 && this.y <= support) {
        this.y = support;
        this.vy = 0;
        this.grounded = true;
      }
    }
    this.y = Math.max(this.y, this.land.groundAt(this.x, this.z));
  }
}
