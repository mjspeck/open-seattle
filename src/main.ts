import { Timer } from "three";
import { CITY } from "./city.ts";
import { createFigure } from "./movement/figure.ts";
import { createInput } from "./movement/input.ts";
import { hashFromStance, stanceFromHash } from "./movement/link.ts";
import { aim } from "./movement/view.ts";
import { Walker } from "./movement/walker.ts";
import { Walls } from "./movement/walls.ts";
import { createStage } from "./scene.ts";
import { createScreen } from "./ui/start.ts";
import { loadGround } from "./world/ground.ts";
import type { PartContext } from "./world/part.ts";
import { PARTS } from "./world/parts.ts";

const stage = createStage(document.body);
const { renderer, scene, camera } = stage;

const dataUrl = `${import.meta.env.BASE_URL}data/`;
const ground = await loadGround(dataUrl);
scene.add(ground.object);

const context: PartContext = { dataUrl, groundAt: ground.heightAt };
const parts = await Promise.all(PARTS.map((load) => load(context)));
for (const part of parts) scene.add(part.object);

const walls = new Walls(parts.flatMap((part) => part.walls ?? []));
const walker = new Walker({
  groundAt: ground.heightAt,
  surfaceAt(x, z, maxY) {
    let highest: number | null = null;
    for (const part of parts) {
      const height = part.surfaceAt?.(x, z, maxY) ?? null;
      if (height !== null && (highest === null || height > highest)) {
        highest = height;
      }
    }
    return highest;
  },
  walls,
  seaLevel: ground.seaLevel,
  limits: CITY.limits,
});

let yaw = 0;
let pitch = 0;
let first = true;
let linked = "";
const figure = createFigure(walker);
scene.add(figure.object);

function arrive(hash: string): void {
  let there = stanceFromHash(hash);
  if (!walker.place(there.x, there.z)) {
    there = stanceFromHash("");
    walker.place(there.x, there.z);
  }
  yaw = there.yaw;
  pitch = 0;
}
arrive(location.hash);
// Only the reader changes the hash this way: replaceState does not fire it.
window.addEventListener("hashchange", () => {
  arrive(location.hash);
  linked = "";
});

/** Keeps the address bar pointing here, without adding to the history. */
function publish(): void {
  const hash = hashFromStance({ x: walker.x, z: walker.z, yaw });
  if (hash !== linked) {
    linked = hash;
    history.replaceState(null, "", hash);
  }
}
// Going to the address bar takes the focus, so the link there is fresh when it is copied.
window.addEventListener("blur", publish);

const input = createInput(renderer.domElement);
createScreen({
  onOpen: (open) => input.setEnabled(!open),
  onTap: (code) => input.tap(code),
});

const timer = new Timer();
let sinceLink = 0;
renderer.setAnimationLoop((time) => {
  timer.update(time);
  // A hidden tab comes back with one long frame.
  const seconds = Math.min(timer.getDelta(), 0.1);

  const controls = input.read();
  yaw += controls.turn;
  pitch = Math.min(Math.max(pitch - controls.pitch, -1.45), 1.45);
  if (controls.toggleView) first = !first;
  if (controls.restart) arrive("");
  walker.update(seconds, { ...controls, yaw });

  figure.object.visible = !first;
  figure.update(seconds, yaw);
  aim({ camera, walker, walls, groundAt: ground.heightAt }, yaw, pitch, first);
  stage.follow(figure.object.position);
  for (const part of parts) part.update?.(seconds);

  sinceLink += seconds;
  if (sinceLink > 0.5) {
    sinceLink = 0;
    publish();
  }
  renderer.render(scene, camera);
});
