// The start screen, the travel panel, and the small buttons that stay on the page.
import type { Destination } from "../travel.ts";

const REPOSITORY = "https://github.com/mjspeck/open-seattle";

const CARD = `
  <h1>Open Seattle</h1>
  <p><strong>Early version.</strong> A walk around Pike Place Market, built from public data. Heights, shapes and colours are rough.</p>
  <dl>
    <dt>W A S D or arrows</dt><dd>walk</dd>
    <dt>Shift</dt><dd>run</dd>
    <dt>Space</dt><dd>jump</dd>
    <dt>Mouse</dt><dd>look (click to hold the pointer, Esc to let go)</dd>
    <dt>V</dt><dd>first or third person</dd>
    <dt>F or Drone</dt><dd>take off and land</dd>
    <dt>In the drone</dt><dd>W A S D fly level, Space or E up, Q or X down, Shift much faster</dd>
    <dt>R</dt><dd>back to the start</dd>
    <dt>M or Map</dt><dd>open the map, or click the corner map. Pick a spot or search for a place, street or corner such as 1st and Pike, then Go here. M or Esc closes it</dd>
    <dt>Touch</dt><dd>left thumb moves, drag elsewhere to look, Up and Down buttons in the drone</dd>
  </dl>
  <p>The address bar holds a link to where you stand.</p>
  <button type="button">Start walking</button>
  <p class="small">Data: U.S. Geological Survey (3DEP), NOAA, City of Seattle. <a href="${REPOSITORY}/blob/main/DATA_LICENSES.md" target="_blank" rel="noopener">Sources and terms</a>.
  <a href="${REPOSITORY}" target="_blank" rel="noopener">Code and data on GitHub</a>. Not connected to the City of Seattle or to the group Open Seattle.</p>
`;

/** How long a notice stays, in milliseconds. */
const NOTICE = 8000;

function add<K extends keyof HTMLElementTagNameMap>(
  parent: Element,
  tag: K,
  text = "",
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

function backLink(parent: Element, back: Destination): HTMLElement {
  const line = add(parent, "p");
  add(line, "a", `Back to ${back.name}`).href = back.href;
  return line;
}

/** The panel of cities to fly to, in the start screen's style. */
function createTravel(
  cities: readonly Destination[],
  back: Destination | null,
): HTMLDialogElement {
  const panel = document.createElement("dialog");
  panel.id = "travel";
  panel.className = "screen";
  panel.setAttribute("aria-label", "Travel");
  const card = add(panel, "div");
  add(card, "h1", "Travel");
  if (back) backLink(card, back);
  add(card, "p", "Fly to another city.");
  const list = add(card, "ul");
  for (const city of cities) {
    const item = add(list, "li");
    add(add(item, "h2"), "a", city.name).href = city.href;
    add(item, "p", city.place);
    add(item, "p", city.description);
  }
  const close = add(card, "button", "Close");
  close.type = "button";
  close.addEventListener("click", () => panel.close());
  return panel;
}

export function createScreen(options: {
  cities: readonly Destination[];
  back: Destination | null;
  onOpen(open: boolean): void;
  onTap(code: string): void;
  onHold(code: string, down: boolean): void;
  onMap(): void;
}): { setFlying(flying: boolean): void; say(text: string): void } {
  const screen = document.createElement("div");
  screen.id = "start";
  screen.className = "screen";
  screen.innerHTML = `<div role="dialog" aria-label="Open Seattle">${CARD}</div>`;
  const buttons = document.createElement("nav");

  const show = (open: boolean): void => {
    screen.hidden = !open;
    buttons.hidden = open;
    options.onOpen(open);
  };
  const button = (label: string, act: () => void): HTMLButtonElement => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.addEventListener("click", () => {
      element.blur();
      act();
    });
    buttons.append(element);
    return element;
  };
  /** A button that acts for as long as it is held. */
  const holding = (label: string, code: string): HTMLButtonElement => {
    const element = button(label, () => {});
    element.className = "hold";
    element.addEventListener("pointerdown", () => options.onHold(code, true));
    for (const end of ["pointerup", "pointercancel", "pointerleave"]) {
      element.addEventListener(end, () => options.onHold(code, false));
    }
    return element;
  };
  const onFoot = [
    button("Jump", () => options.onTap("Space")),
    button("View", () => options.onTap("KeyV")),
  ];
  const inAir = [holding("Up", "KeyE"), holding("Down", "KeyQ")];
  const drone = button("Drone", () => options.onTap("KeyF"));
  button("Map", options.onMap);
  if (options.cities.length > 0) {
    const travel = createTravel(options.cities, options.back);
    travel.addEventListener("close", () => {
      buttons.hidden = false;
      options.onOpen(false);
    });
    document.body.append(travel);
    button("Travel", () => {
      buttons.hidden = true;
      options.onOpen(true);
      travel.showModal();
    });
  }
  button("Help", () => show(true));
  const setFlying = (flying: boolean): void => {
    for (const element of onFoot) element.hidden = flying;
    for (const element of inAir) element.hidden = !flying;
    drone.textContent = flying ? "Land" : "Drone";
  };
  setFlying(false);

  const start = screen.querySelector("button");
  start?.addEventListener("click", () => show(false));
  if (start && options.back) {
    start.before(backLink(screen, options.back));
  }
  // In the page before it has anything to say, so that a screen reader announces it.
  const notice = document.createElement("p");
  notice.id = "notice";
  notice.setAttribute("role", "status");
  document.body.append(notice);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const say = (text: string): void => {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      notice.textContent = text;
      timeout = setTimeout(() => {
        notice.textContent = "";
      }, NOTICE);
    }, 100);
  };
  document.body.append(screen);
  document.getElementById("dock")?.append(buttons);
  show(true);
  return { setFlying, say };
}
