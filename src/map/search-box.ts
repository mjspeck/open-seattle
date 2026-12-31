// The search box on the full map: a list under it, moved through with the arrow keys.
import type { Result } from "./search.ts";

export function createSearchBox(
  search: (query: string) => Result[],
  choose: (result: Result) => void,
) {
  const element = document.createElement("div");
  element.className = "search";
  element.innerHTML = `
    <input type="search" role="combobox" aria-label="Search places, streets and corners" placeholder="Search: 1st and Pike" aria-controls="found" aria-expanded="false" aria-autocomplete="list" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search">
    <ul id="found" role="listbox" aria-label="Results" hidden></ul>`;
  const input = element.querySelector("input") as HTMLInputElement;
  const list = element.querySelector("ul") as HTMLUListElement;
  let results: Result[] = [];
  let active = 0;

  const mark = (index: number): void => {
    active = index;
    [...list.children].forEach((item, i) => {
      item.setAttribute("aria-selected", String(i === active));
    });
    const item = list.children[active];
    if (item && results.length > 0) {
      input.setAttribute("aria-activedescendant", item.id);
      item.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  };
  const shut = (): void => {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };
  const take = (result: Result): void => {
    input.value = result.label;
    shut();
    choose(result);
  };
  const show = (): void => {
    results = search(input.value);
    list.replaceChildren(
      ...results.map((result, i) => {
        const item = document.createElement("li");
        item.id = `found-${i}`;
        item.setAttribute("role", "option");
        const kind = document.createElement("small");
        kind.textContent = result.kind;
        item.append(result.label, kind);
        // Before the box loses the focus, which on a phone would move the list.
        item.addEventListener("pointerdown", (event) => event.preventDefault());
        item.addEventListener("click", () => take(result));
        return item;
      }),
    );
    if (results.length === 0 && input.value.trim()) {
      const none = document.createElement("li");
      none.textContent = "Nothing found";
      list.append(none);
    }
    list.hidden = list.children.length === 0;
    input.setAttribute("aria-expanded", String(!list.hidden));
    mark(0);
  };

  input.addEventListener("input", show);
  input.addEventListener("focus", () => {
    input.select();
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (list.hidden) show();
      else if (results.length > 0) {
        const step = event.key === "ArrowDown" ? 1 : -1;
        mark((active + step + results.length) % results.length);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (list.hidden) results = search(input.value);
      const result = results[list.hidden ? 0 : active];
      if (result) take(result);
    } else if (event.key === "Escape" && !list.hidden) {
      // The first Esc shuts the list; the next one shuts the map.
      event.preventDefault();
      shut();
    }
  });

  return {
    element,
    clear(): void {
      input.value = "";
      shut();
    },
  };
}
