import { Mesh, MeshLambertMaterial, PlaneGeometry, Timer } from "three";
import { CITY } from "./city.ts";
import { createStage } from "./scene.ts";
import type { PartContext } from "./world/part.ts";
import { PARTS } from "./world/parts.ts";

const stage = createStage(document.body);
const { renderer, scene, camera } = stage;

// A flat placeholder until the baked ground arrives.
const { minX, maxX, minZ, maxZ } = CITY.limits;
const ground = new Mesh(
  new PlaneGeometry(maxX - minX, maxZ - minZ).rotateX(-Math.PI / 2),
  new MeshLambertMaterial({ color: 0x8d9178 }),
);
ground.receiveShadow = true;
scene.add(ground);

camera.position.set(250, 180, 350);
camera.lookAt(0, 0, 0);

const context: PartContext = {
  dataUrl: `${import.meta.env.BASE_URL}data/`,
  groundAt: () => 0,
};
const parts = await Promise.all(PARTS.map((load) => load(context)));
for (const part of parts) scene.add(part.object);

const timer = new Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  for (const part of parts) part.update?.(timer.getDelta());
  renderer.render(scene, camera);
});
