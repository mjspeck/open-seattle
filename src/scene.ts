import {
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from "three";

export const HAZE = new Color(0xb9cfe0);
const ZENITH = new Color(0x5b8fc4);
/** Metres from the viewer to the edge of the box that gets sharp shadows. */
const SHADOW_REACH = 150;
const TOWARDS_SUN = new Vector3(-0.45, 0.72, 0.52).normalize();

export interface Stage {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** The sky and the land out to the horizon, drawn first, in a pass of their own. */
  distant: Scene;
  render(): void;
  /** Moves the shadow box so that it surrounds a spot. */
  follow(spot: Vector3): void;
}

/** The sky: haze at the horizon, so the sea and the land fade into it, and blue above. */
function skyDome(): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { haze: { value: HAZE }, zenith: { value: ZENITH } },
    vertexShader: `
      varying vec3 direction;
      void main() {
        direction = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 haze;
      uniform vec3 zenith;
      varying vec3 direction;
      void main() {
        float up = clamp(normalize(direction).y, 0.0, 1.0);
        gl_FragColor = vec4(mix(haze, zenith, pow(up, 0.6)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const dome = new Mesh(new SphereGeometry(20000, 32, 16), material);
  dome.renderOrder = -1;
  return dome;
}

/** The renderer, the camera, one sun and one sky light. */
export function createStage(parent: HTMLElement): Stage {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // Rolls bright sunlit walls off instead of clipping them, and keeps their hue.
  renderer.toneMapping = NeutralToneMapping;
  parent.append(renderer.domElement);

  const scene = new Scene();
  scene.fog = new Fog(HAZE, 600, 6000);
  const camera = new PerspectiveCamera(70, 1, 0.15, 40000);
  // Its own depth range, far out, so that neither pass flickers. See docs/adr/0004.
  const distant = new Scene();
  const farCamera = new PerspectiveCamera(camera.fov, 1, 200, 250_000);
  const dome = skyDome();
  distant.add(dome);
  renderer.autoClear = false;

  // The sky light is all a shaded wall gets, so it is strong, nearly white, and warm from below.
  const sky = new HemisphereLight(0xeaf0f8, 0xb4aa9a, 3);
  const sun = new DirectionalLight(0xffefd8, 1.9);
  // The same light on the far land, without the shadows.
  const farSun = sun.clone();
  farSun.position.copy(TOWARDS_SUN);
  distant.add(sky.clone(), farSun);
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
    farCamera.aspect = camera.aspect;
    farCamera.updateProjectionMatrix();
  };
  window.addEventListener("resize", resize);
  resize();

  const render = (): void => {
    farCamera.position.copy(camera.position);
    farCamera.quaternion.copy(camera.quaternion);
    dome.position.copy(camera.position);
    renderer.clear();
    renderer.render(distant, farCamera);
    // Everything near is in front of everything far.
    renderer.clearDepth();
    renderer.render(scene, camera);
  };

  return { renderer, scene, camera, distant, render, follow };
}
