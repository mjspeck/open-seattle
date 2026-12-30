// First and third person cameras, and the simple figure seen in third person.
import {
  CapsuleGeometry,
  Group,
  Mesh,
  MeshLambertMaterial,
  type PerspectiveCamera,
  SphereGeometry,
  Vector3,
} from "three";
import { EYE, type Walker } from "./walker.ts";
import type { Walls } from "./walls.ts";

const BEHIND = 4.5;

export function createFigure(): Group {
  const figure = new Group();
  const coat = new Mesh(
    new CapsuleGeometry(0.25, 0.9, 4, 12),
    new MeshLambertMaterial({ color: 0xb8452f }),
  );
  coat.position.y = 0.7;
  const head = new Mesh(
    new SphereGeometry(0.16, 16, 12),
    new MeshLambertMaterial({ color: 0xd9b59a }),
  );
  head.position.y = 1.57;
  coat.castShadow = head.castShadow = true;
  figure.add(coat, head);
  return figure;
}

export interface Eye {
  camera: PerspectiveCamera;
  walker: Walker;
  walls: Walls;
  groundAt(x: number, z: number): number;
}

/** Puts the camera at the walker's eyes, or behind and above in third person. */
export function aim(
  { camera, walker, walls, groundAt }: Eye,
  yaw: number,
  pitch: number,
  first: boolean,
): void {
  camera.rotation.set(pitch, -yaw, 0, "YXZ");
  if (first) {
    camera.position.set(walker.x, walker.y + EYE, walker.z);
    return;
  }
  const head = new Vector3(walker.x, walker.y + EYE, walker.z);
  const back = new Vector3(0, 0, BEHIND).applyEuler(camera.rotation);
  const far = head.clone().add(back);
  // Come closer rather than look through a wall or out of a hill.
  const reach = Math.max(walls.reach(head, far) - 0.05, 0);
  camera.position.copy(head).addScaledVector(back, reach);
  camera.position.y = Math.max(
    camera.position.y,
    groundAt(camera.position.x, camera.position.z) + 0.3,
  );
}
