// Keyboard, mouse (pointer lock, or drag if the browser refuses it) and touch. The keys are Open DC's.

/** Radians per pixel. */
const LOCKED_TURN = 0.0022;
const DRAG_TURN = 0.0042;
/** Pixels from the middle of the touch stick to full speed. */
const STICK = 55;

export interface Controls {
  right: number;
  forward: number;
  run: boolean;
  jump: boolean;
  /** -1 down to 1 up, for the drone. */
  lift: number;
  /** Radians to turn since the last read, to the right and downwards. */
  turn: number;
  pitch: number;
  /** Pressed since the last read. */
  toggleView: boolean;
  restart: boolean;
  toggleDrone: boolean;
}

export function createInput(canvas: HTMLCanvasElement) {
  const keys = new Set<string>();
  const hit = new Set<string>();
  let turn = 0;
  let pitch = 0;
  let enabled = false;
  const drags = new Map<
    number,
    { x: number; y: number; stick: boolean; fromX: number; fromY: number }
  >();
  const stick = { right: 0, forward: 0 };

  const clear = (): void => {
    keys.clear();
    hit.clear();
    drags.clear();
    stick.right = stick.forward = turn = pitch = 0;
  };

  window.addEventListener("keydown", (event) => {
    if (!enabled || event.metaKey || event.ctrlKey || event.altKey) return;
    // Space on a focused button presses the button.
    if (event.code === "Space" && event.target instanceof HTMLButtonElement) {
      return;
    }
    if (event.code === "Space" || event.code.startsWith("Arrow")) {
      event.preventDefault();
    }
    if (!event.repeat) hit.add(event.code);
    keys.add(event.code);
  });
  window.addEventListener("keyup", (event) => keys.delete(event.code));
  window.addEventListener("blur", clear);

  canvas.style.touchAction = "none";
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  const press = (event: PointerEvent): void => {
    if (!enabled) return;
    const { clientX: x, clientY: y, pointerType } = event;
    const onStick =
      pointerType === "touch" &&
      x < window.innerWidth * 0.4 &&
      y > window.innerHeight * 0.4;
    drags.set(event.pointerId, { x, y, stick: onStick, fromX: x, fromY: y });
    if (pointerType === "mouse" && !document.pointerLockElement) {
      // Refused in some browsers and frames; dragging still turns the view.
      Promise.resolve(canvas.requestPointerLock?.()).catch(() => {});
    }
  };
  canvas.addEventListener("pointerdown", press);
  window.addEventListener("pointermove", (event) => {
    if (!enabled) return;
    if (document.pointerLockElement === canvas) {
      // Some browsers report one huge jump after a hitch.
      if (Math.abs(event.movementX) < 400 && Math.abs(event.movementY) < 400) {
        turn += event.movementX * LOCKED_TURN;
        pitch += event.movementY * LOCKED_TURN;
      }
      return;
    }
    const drag = drags.get(event.pointerId);
    if (!drag) return;
    if (drag.stick) {
      stick.right = (event.clientX - drag.fromX) / STICK;
      stick.forward = (drag.fromY - event.clientY) / STICK;
    } else {
      // A drag pulls the view, as on a map.
      turn -= (event.clientX - drag.x) * DRAG_TURN;
      pitch -= (event.clientY - drag.y) * DRAG_TURN;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  const lift = (event: PointerEvent): void => {
    if (drags.get(event.pointerId)?.stick) stick.right = stick.forward = 0;
    drags.delete(event.pointerId);
  };
  window.addEventListener("pointerup", lift);
  window.addEventListener("pointercancel", lift);

  const held = (...codes: string[]): number =>
    codes.some((code) => keys.has(code) || hit.has(code)) ? 1 : 0;

  return {
    /**
     * Lets a thumb on something drawn over the view move and look as on the view itself. A tap
     * still clicks it; a drag does not.
     */
    touchThrough(element: HTMLElement): void {
      element.addEventListener("contextmenu", (event) =>
        event.preventDefault(),
      );
      element.addEventListener("pointerdown", (event) => {
        if (event.pointerType === "touch") press(event);
      });
    },
    setEnabled(value: boolean): void {
      enabled = value;
      clear();
      if (!value && document.pointerLockElement) document.exitPointerLock();
    },
    /** A press from an on-screen button. */
    tap(code: string): void {
      if (enabled) hit.add(code);
    },
    /** An on-screen button held down or let go. */
    hold(code: string, down: boolean): void {
      if (!down) keys.delete(code);
      else if (enabled) {
        keys.add(code);
        hit.add(code);
      }
    },
    read(): Controls {
      const controls: Controls = {
        right:
          held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft") + stick.right,
        forward:
          held("KeyW", "ArrowUp") - held("KeyS", "ArrowDown") + stick.forward,
        // Pushing the stick all the way out runs.
        run:
          held("ShiftLeft", "ShiftRight") === 1 ||
          Math.hypot(stick.right, stick.forward) > 1.6,
        jump: held("Space") === 1,
        lift: held("Space", "KeyE") - held("KeyQ", "KeyX"),
        turn,
        pitch,
        toggleView: hit.has("KeyV"),
        restart: hit.has("KeyR"),
        toggleDrone: hit.has("KeyF"),
      };
      turn = pitch = 0;
      hit.clear();
      return controls;
    },
  };
}
