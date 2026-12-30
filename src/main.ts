import { Timer } from "three";
import { createStage } from "./scene.ts";
import { loadGround } from "./world/ground.ts";
import type { PartContext } from "./world/part.ts";
import { PARTS } from "./world/parts.ts";

const stage = createStage(document.body);
const { renderer, scene, camera } = stage;

const dataUrl = `${import.meta.env.BASE_URL}data/`;
const ground = await loadGround(dataUrl);
scene.add(ground.object);

camera.position.set(-500, 220, 300);
camera.lookAt(0, 20, -20);

const context: PartContext = { dataUrl, groundAt: ground.heightAt };
const parts = await Promise.all(PARTS.map((load) => load(context)));
for (const part of parts) scene.add(part.object);

const timer = new Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  for (const part of parts) part.update?.(timer.getDelta());
  renderer.render(scene, camera);
});
