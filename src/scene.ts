import {
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";

const HAZE = new Color(0xb9cfe0);
/** Metres from the viewer to the edge of the box that gets sharp shadows. */
const SHADOW_REACH = 150;
const TOWARDS_SUN = new Vector3(-0.45, 0.72, 0.52).normalize();

export interface Stage {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** Moves the shadow box so that it surrounds a spot. */
  follow(spot: Vector3): void;
}

/** The renderer, the camera, one sun and one sky light. */
export function createStage(parent: HTMLElement): Stage {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  parent.append(renderer.domElement);

  const scene = new Scene();
  scene.background = HAZE;
  scene.fog = new Fog(HAZE, 600, 6000);
  const camera = new PerspectiveCamera(70, 1, 0.1, 20000);

  const sky = new HemisphereLight(0xcfe3ff, 0x6b6253, 1.4);
  const sun = new DirectionalLight(0xfff1dc, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  const box = sun.shadow.camera;
  box.left = box.bottom = -SHADOW_REACH;
  box.right = box.top = SHADOW_REACH;
  box.near = 1;
  box.far = 1000;
  scene.add(sky, sun, sun.target);

  const follow = (spot: Vector3): void => {
    sun.target.position.copy(spot);
    sun.position.copy(TOWARDS_SUN).multiplyScalar(500).add(spot);
  };
  follow(new Vector3());

  const resize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  return { renderer, scene, camera, follow };
}
