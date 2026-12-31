// The corner map: round, and turned so that the way the visitor faces is up.
import { CITY } from "../city.ts";
import { gridCorrection } from "../projection.ts";
import { type Art, PAINTED, paint, paintVisitor } from "./draw.ts";

/** Metres from the middle of the corner map to its rim: on foot, and in the drone. */
const ON_FOOT = 80;
const IN_AIR = 200;
/** Pixels a metre of the picture the corner map is cut from. */
const SHARP = 2;

export function createCorner(art: Art, onPick: () => void) {
  // The still parts, painted once.
  const still = document.createElement("canvas");
  still.width = (PAINTED.maxX - PAINTED.minX) * SHARP;
  still.height = (PAINTED.maxZ - PAINTED.minZ) * SHARP;
  const paper = still.getContext("2d", { alpha: false });
  if (paper) {
    paper.setTransform(
      SHARP,
      0,
      0,
      SHARP,
      -PAINTED.minX * SHARP,
      -PAINTED.minZ * SHARP,
    );
    paint(paper, art);
  }

  const button = document.createElement("button");
  button.id = "corner";
  button.type = "button";
  button.setAttribute("aria-label", "Open the map");
  const canvas = document.createElement("canvas");
  button.append(canvas);
  button.addEventListener("click", () => {
    button.blur();
    onPick();
  });
  document.body.append(button);
  const context = canvas.getContext("2d");
  const north = gridCorrection(CITY.origin.lon) * (Math.PI / 180);

  /** CSS pixels across. */
  let size = 0;
  let ratio = 1;
  let drawn = "";
  new ResizeObserver(() => {
    size = canvas.clientWidth;
    ratio = Math.min(window.devicePixelRatio, 2);
    canvas.width = canvas.height = Math.round(size * ratio);
    drawn = "";
  }).observe(canvas);

  return {
    element: button,
    /** Redraws if the visitor has moved or turned enough to show. */
    update(x: number, z: number, yaw: number, flying: boolean): void {
      if (!context || size === 0) return;
      const scale = size / 2 / (flying ? IN_AIR : ON_FOOT);
      const turn = Math.round(yaw * 200);
      const now = `${Math.round(x * scale * ratio)},${Math.round(z * scale * ratio)},${turn},${scale}`;
      if (now === drawn) return;
      drawn = now;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.fillStyle = "#77808c";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.translate(size / 2, size / 2);
      context.rotate(-yaw);
      context.scale(scale, scale);
      context.translate(-x, -z);
      context.drawImage(
        still,
        PAINTED.minX,
        PAINTED.minZ,
        still.width / SHARP,
        still.height / SHARP,
      );
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      paintVisitor(context, size / 2, size / 2, 0);

      // The north mark rides the rim.
      const rim = size / 2 - 11;
      const nx = size / 2 + Math.sin(north - yaw) * rim;
      const ny = size / 2 - Math.cos(north - yaw) * rim;
      context.beginPath();
      context.arc(nx, ny, 9, 0, 2 * Math.PI);
      context.fillStyle = "#1c2935";
      context.fill();
      context.fillStyle = "#fff";
      context.font = "700 12px system-ui, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText("N", nx, ny + 0.5);
    },
  };
}
