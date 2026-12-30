// The start screen, and the small buttons that stay on the page.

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
    <dt>R</dt><dd>back to the start</dd>
    <dt>Touch</dt><dd>left thumb walks, drag elsewhere to look</dd>
  </dl>
  <p>The address bar holds a link to where you stand.</p>
  <button type="button">Start walking</button>
  <p class="small">Data: U.S. Geological Survey (3DEP), NOAA, City of Seattle. <a href="${REPOSITORY}/blob/main/DATA_LICENSES.md" target="_blank" rel="noopener">Sources and terms</a>.
  <a href="${REPOSITORY}" target="_blank" rel="noopener">Code and data on GitHub</a>. Not connected to the City of Seattle or to the group Open Seattle.</p>
`;

export function createScreen(options: {
  onOpen(open: boolean): void;
  onTap(code: string): void;
}): void {
  const screen = document.createElement("div");
  screen.id = "start";
  screen.innerHTML = `<div role="dialog" aria-label="Open Seattle">${CARD}</div>`;
  const buttons = document.createElement("nav");

  const show = (open: boolean): void => {
    screen.hidden = !open;
    buttons.hidden = open;
    options.onOpen(open);
  };
  const button = (label: string, act: () => void): void => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.addEventListener("click", () => {
      element.blur();
      act();
    });
    buttons.append(element);
  };
  button("Jump", () => options.onTap("Space"));
  button("View", () => options.onTap("KeyV"));
  button("Help", () => show(true));

  screen.querySelector("button")?.addEventListener("click", () => show(false));
  document.body.append(screen, buttons);
  show(true);
}
