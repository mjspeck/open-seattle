import { Timer, Vector3 } from "three";
import { CITY } from "./city.ts";
import { arriveOnFoot, goHere } from "./map/go.ts";
import { createMap } from "./map/map.ts";
import { Drone } from "./movement/drone.ts";
import { createFigure } from "./movement/figure.ts";
import { createInput } from "./movement/input.ts";
import { landWalker } from "./movement/landing.ts";
import { hashFromStance, outsideMap, stanceFromHash } from "./movement/link.ts";
import { aim } from "./movement/view.ts";
import { EYE, type Land, Walker } from "./movement/walker.ts";
import { Walls } from "./movement/walls.ts";
import { createStage, HAZE } from "./scene.ts";
import { destinations, wayBack } from "./travel.ts";
import { createScreen } from "./ui/start.ts";
import { loadGround } from "./world/ground.ts";
import type { PartContext } from "./world/part.ts";
import { PARTS } from "./world/parts.ts";
import { loadSurroundings } from "./world/surroundings.ts";

const stage = createStage(document.body);
const { renderer, scene, camera } = stage;

const dataUrl = `${import.meta.env.BASE_URL}data/`;
const ground = await loadGround(dataUrl);
scene.add(ground.object);

const context: PartContext = { dataUrl, groundAt: ground.heightAt };
const parts = await Promise.all(PARTS.map((load) => load(context)));
for (const part of parts) scene.add(part.object);

const walls = new Walls(parts.flatMap((part) => part.walls ?? []));
const land: Land = {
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
};
const walker = new Walker(land);
const drone = new Drone(land);

/** As far as anyone on foot can tilt their head, in radians. */
const NECK = 1.45;
/** How far from the drone, level with the ground, the sharp shadows may be centred. */
const SHADOW_LEAD = 150;

const input = createInput(renderer.domElement);
const map = await createMap({
  dataUrl,
  heightAt: ground.heightAt,
  seaLevel: ground.seaLevel,
  onOpen: (open) => input.setEnabled(!open),
  onGo: (target, buildings) => {
    yaw = goHere({ walker, walls, drone }, buildings, flying, target) ?? yaw;
    if (!flying) pitch = 0;
    publish();
  },
});
input.touchThrough(map.corner);
const cities = destinations();
const screen = createScreen({
  cities,
  // Read once, before the address bar is rewritten without it.
  back: wayBack(location.hash, cities),
  onOpen: (open) => {
    input.setEnabled(!open);
    map.setHidden(open);
  },
  onMap: () => map.open(),
  onTap: (code) => input.tap(code),
  onHold: (code, down) => input.hold(code, down),
});

let yaw = 0;
let pitch = 0;
let flying = false;
let first = true;
let linked = "";
const figure = createFigure(walker);
scene.add(figure.object);
const shadowSpot = new Vector3();

function setFlying(value: boolean): void {
  flying = value;
  screen.setFlying(value);
  // From high up, a farther near plane keeps the paving from flickering through the ground.
  camera.near = value ? 0.5 : 0.15;
  camera.updateProjectionMatrix();
}

function arrive(hash: string): void {
  const there = stanceFromHash(hash);
  if (there.drone) {
    // A drone may hang over the bay or a roof, where nobody can stand.
    drone.start(there.x, there.drone.height, there.z);
  } else {
    arriveOnFoot(walker, walls, map.buildings, there.x, there.z);
  }
  yaw = there.yaw;
  pitch = there.drone?.pitch ?? 0;
  setFlying(there.drone !== undefined);
  if (outsideMap(hash)) {
    screen.say("That spot is off this map, so you are at the start.");
  }
}
arrive(location.hash);
// Only the reader changes the hash this way: replaceState does not fire it.
window.addEventListener("hashchange", () => {
  arrive(location.hash);
  linked = "";
});

/** Keeps the address bar pointing here, without adding to the history. */
function publish(): void {
  const hash = hashFromStance(
    flying
      ? { x: drone.x, z: drone.z, yaw, drone: { height: drone.y, pitch } }
      : { x: walker.x, z: walker.z, yaw },
  );
  if (hash !== linked) {
    linked = hash;
    history.replaceState(null, "", hash);
  }
}
// Going to the address bar takes the focus, so the link there is fresh when it is copied.
window.addEventListener("blur", publish);

function takeOffOrLand(): void {
  if (flying) {
    landWalker(walker, walls, drone, stanceFromHash(""));
    pitch = Math.min(Math.max(pitch, -0.4), 0.3);
  } else {
    drone.start(walker.x, walker.y + EYE, walker.z, 5);
  }
  setFlying(!flying);
}

/** Flies the camera, and centres the shadows on the ground in view. */
function fly(): void {
  camera.position.set(drone.x, drone.y, drone.z);
  camera.rotation.set(pitch, -yaw, 0, "YXZ");
  const height = drone.y - ground.heightAt(drone.x, drone.z);
  const lead =
    pitch < 0 ? Math.min(height / Math.tan(-pitch), SHADOW_LEAD) : SHADOW_LEAD;
  const x = drone.x + Math.sin(yaw) * lead;
  const z = drone.z - Math.cos(yaw) * lead;
  stage.follow(shadowSpot.set(x, ground.heightAt(x, z), z));
}

const timer = new Timer();
let sinceLink = 0;
let askedForDistance = false;
renderer.setAnimationLoop((time) => {
  timer.update(time);
  // A hidden tab comes back with one long frame.
  const seconds = Math.min(timer.getDelta(), 0.1);

  const controls = input.read();
  if (controls.toggleDrone) takeOffOrLand();
  if (controls.restart) arrive("");
  yaw += controls.turn;
  const limit = flying ? Math.PI / 2 : NECK;
  pitch = Math.min(Math.max(pitch - controls.pitch, -limit), limit);
  if (controls.toggleView && !flying) first = !first;

  figure.object.visible = !flying && !first;
  if (flying) {
    drone.update(seconds, { ...controls, yaw });
    fly();
  } else {
    walker.update(seconds, { ...controls, yaw });
    figure.update(seconds, yaw);
    aim(
      { camera, walker, walls, groundAt: ground.heightAt },
      yaw,
      pitch,
      first,
    );
    stage.follow(figure.object.position);
  }
  for (const part of parts) part.update?.(seconds);

  sinceLink += seconds;
  if (sinceLink > 0.5) {
    sinceLink = 0;
    publish();
  }
  const visitor = flying ? drone : walker;
  map.update(visitor.x, visitor.z, yaw, flying);
  // The full map covers the whole view.
  if (!map.isOpen) stage.render();

  // Only after the first view, so that the walk starts no later for the mountains.
  if (!askedForDistance) {
    askedForDistance = true;
    loadSurroundings(dataUrl, ground.outer, ground.seaLevel, HAZE).then(
      (land) => stage.distant.add(land),
      (error) => console.error(error),
    );
  }
});
