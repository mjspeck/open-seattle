// The full map: north up, drag to pan, wheel, pinch or buttons to zoom, and Go here.
import { CITY } from "../city.ts";
import {
  type Art,
  paint,
  paintLabels,
  paintVisitor,
  type Segment,
} from "./draw.ts";
import type { Target } from "./go.ts";
import type { Result } from "./search.ts";
import { createSearchBox } from "./search-box.ts";
import {
  clampView,
  type MapView,
  type Pixel,
  pan,
  toScreen,
  toWorld,
  zoomAt,
} from "./view.ts";

/** Metres the shorter side shows when the map opens. */
const FIRST_SPAN = 320;
/** Pixels a pointer may wander and still count as a click or a tap. */
const SLOP = 8;
/** Pixels an arrow key pans. */
const KEY_PAN = 60;
const ZOOM_STEP = 1.5;

export function createFullMap(options: {
  art: Art;
  lines: Map<string, Segment[]>;
  search(query: string): Result[];
  onOpen(open: boolean): void;
  onGo(target: Target): void;
}) {
  const { limits } = CITY;
  const dialog = document.createElement("dialog");
  dialog.id = "map";
  dialog.setAttribute("aria-label", "Map");
  dialog.innerHTML = `
    <canvas tabindex="0" autofocus aria-label="Map of the walkable area, north up. Arrow keys move it, plus and minus zoom, Enter drops a pin in the middle."></canvas>
    <button type="button" class="close" aria-label="Close the map">✕</button>
    <div class="zoom">
      <button type="button" class="in" aria-label="Zoom in">+</button>
      <button type="button" class="out" aria-label="Zoom out">−</button>
    </div>
    <button type="button" class="go" hidden>Go here</button>
    <p class="said" role="status"></p>`;
  document.body.append(dialog);
  const find = <T extends HTMLElement>(selector: string): T =>
    dialog.querySelector<T>(selector) as T;
  const canvas = find<HTMLCanvasElement>("canvas");
  const go = find<HTMLButtonElement>(".go");
  const said = find(".said");
  const context = canvas.getContext("2d", { alpha: false });

  const view: MapView = { x: 0, z: 0, scale: 1, width: 1, height: 1 };
  const visitor = { x: 0, z: 0, yaw: 0 };
  let pin: Target | null = null;
  let ratio = 1;
  let waiting = false;

  const draw = (): void => {
    waiting = false;
    if (!context || !dialog.open) return;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = "#77808c";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const k = view.scale * ratio;
    context.setTransform(
      k,
      0,
      0,
      k,
      canvas.width / 2 - view.x * k,
      canvas.height / 2 - view.z * k,
    );
    paint(context, options.art);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    paintLabels(context, view, options.lines);
    paintVisitor(context, ...toScreen(view, visitor.x, visitor.z), visitor.yaw);
    if (pin) paintPin(context, ...toScreen(view, pin.x, pin.z));
  };
  /** Draws at the next frame, once however much has changed. */
  const redraw = (): void => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(draw);
  };

  const resize = (): void => {
    if (!dialog.open) return;
    view.width = canvas.clientWidth;
    view.height = canvas.clientHeight;
    ratio = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.round(view.width * ratio);
    canvas.height = Math.round(view.height * ratio);
    clampView(view, limits);
    draw();
  };
  new ResizeObserver(resize).observe(canvas);

  const drop = (spot: Target | null): void => {
    pin = spot;
    go.hidden = !spot;
    said.textContent = spot ? "Pin placed. Go here is ready." : "";
    redraw();
  };

  const zoom = (factor: number, at?: Pixel): void => {
    zoomAt(view, at ?? [view.width / 2, view.height / 2], factor, limits);
    redraw();
  };

  const searchBox = createSearchBox(options.search, (result) => {
    view.x = result.x;
    view.z = result.z;
    view.scale = Math.min(view.width, view.height) / FIRST_SPAN;
    clampView(view, limits);
    drop(result);
    go.focus();
  });
  dialog.prepend(searchBox.element);

  const close = (): void => dialog.close();
  dialog.addEventListener("close", () => {
    pointers.clear();
    // Focus goes back to whatever opened the map, where Space would open it again.
    (document.activeElement as HTMLElement | null)?.blur();
    options.onOpen(false);
  });

  find(".close").addEventListener("click", close);
  find(".in").addEventListener("click", () => zoom(ZOOM_STEP));
  find(".out").addEventListener("click", () => zoom(1 / ZOOM_STEP));
  go.addEventListener("click", () => {
    const spot = pin;
    close();
    if (spot) options.onGo(spot);
  });

  const pointers = new Map<number, Pixel>();
  /** Set while the one pointer down has not moved far: it may yet be a click or a tap. */
  let still: Pixel | null = null;
  const where = (event: MouseEvent): Pixel => [event.offsetX, event.offsetY];

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, where(event));
    still = pointers.size === 1 ? where(event) : null;
  });
  canvas.addEventListener("pointermove", (event) => {
    const from = pointers.get(event.pointerId);
    if (!from) return;
    const to = where(event);
    if (still) {
      if (Math.hypot(to[0] - still[0], to[1] - still[1]) <= SLOP) return;
      still = null;
    }
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, to);
    if (!other) {
      pan(view, to[0] - from[0], to[1] - from[1], limits);
    } else {
      // A pinch: the middle of the two fingers drags, and their spread zooms.
      pan(view, (to[0] - from[0]) / 2, (to[1] - from[1]) / 2, limits);
      const before = Math.hypot(from[0] - other[0], from[1] - other[1]);
      const after = Math.hypot(to[0] - other[0], to[1] - other[1]);
      if (before > 0) {
        zoom(after / before, [(to[0] + other[0]) / 2, (to[1] + other[1]) / 2]);
      }
    }
    redraw();
  });
  const lift = (event: PointerEvent): void => {
    if (!pointers.delete(event.pointerId)) return;
    if (still && event.type === "pointerup") {
      const [x, z] = toWorld(view, still);
      drop({ x, z });
    }
    still = null;
  };
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);
  dialog.addEventListener(
    "wheel",
    (event) => {
      if (event.target !== canvas) return;
      event.preventDefault();
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 30 : 1;
      // A pinch on a trackpad arrives as a wheel with Control held, in small steps.
      const rate = event.ctrlKey ? 0.01 : 0.0015;
      zoom(Math.exp(-event.deltaY * lines * rate), where(event));
    },
    { passive: false },
  );

  canvas.addEventListener("keydown", (event) => {
    const step = {
      ArrowLeft: [KEY_PAN, 0],
      ArrowRight: [-KEY_PAN, 0],
      ArrowUp: [0, KEY_PAN],
      ArrowDown: [0, -KEY_PAN],
    }[event.key] as [number, number] | undefined;
    if (step) {
      pan(view, ...step, limits);
      redraw();
    } else if (event.key === "+" || event.key === "=") zoom(ZOOM_STEP);
    else if (event.key === "-") zoom(1 / ZOOM_STEP);
    else if (event.key === "Enter") drop({ x: view.x, z: view.z });
    else return;
    event.preventDefault();
  });

  return {
    get isOpen(): boolean {
      return dialog.open;
    },
    open(): void {
      if (dialog.open) return;
      options.onOpen(true);
      dialog.showModal();
      view.x = visitor.x;
      view.z = visitor.z;
      view.width = canvas.clientWidth;
      view.height = canvas.clientHeight;
      view.scale = Math.min(view.width, view.height) / FIRST_SPAN;
      searchBox.clear();
      drop(null);
      resize();
    },
    close,
    /** Where the visitor is; redraws an open map when that changes. */
    update(x: number, z: number, yaw: number): void {
      const moved =
        Math.hypot(x - visitor.x, z - visitor.z) * view.scale > 0.5 ||
        Math.abs(yaw - visitor.yaw) > 0.01;
      if (!moved) return;
      visitor.x = x;
      visitor.z = z;
      visitor.yaw = yaw;
      if (dialog.open) redraw();
    },
  };
}

/** A pin whose point stands on the chosen spot. */
function paintPin(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
): void {
  context.beginPath();
  context.moveTo(x, y);
  context.bezierCurveTo(x - 4, y - 12, x - 12, y - 16, x - 12, y - 25);
  context.arc(x, y - 25, 12, Math.PI, 0);
  context.bezierCurveTo(x + 12, y - 16, x + 4, y - 12, x, y);
  context.fillStyle = "#1f5f7a";
  context.strokeStyle = "#fff";
  context.lineWidth = 2.5;
  context.stroke();
  context.fill();
  context.beginPath();
  context.arc(x, y - 25, 4.5, 0, 2 * Math.PI);
  context.fillStyle = "#fff";
  context.fill();
}
