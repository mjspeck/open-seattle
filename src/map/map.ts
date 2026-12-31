// The map: a corner map that turns with the visitor, and a full map that opens with M, from the Map
// button or from the corner map, and takes them to a place.
import type { BuildingRecord } from "../world/buildings.ts";
import { DECK } from "../world/great-wheel.ts";
import type { StreetData } from "../world/streets.ts";
import { createCorner } from "./corner.ts";
import { buildArt, namedRuns } from "./draw.ts";
import { type Footprint, footprints } from "./features.ts";
import { createFullMap } from "./full.ts";
import type { Target } from "./go.ts";
import { createSearch } from "./search.ts";

export async function createMap(options: {
  dataUrl: string;
  heightAt(x: number, z: number): number;
  seaLevel: number;
  onOpen(open: boolean): void;
  onGo(target: Target, buildings: readonly Footprint[]): void;
}) {
  const get = async <T>(name: string): Promise<T> => {
    const response = await fetch(`${options.dataUrl}${name}`);
    if (!response.ok) throw new Error(`Could not load ${name}.`);
    return (await response.json()) as T;
  };
  const [streets, baked] = await Promise.all([
    get<StreetData>("streets.json"),
    get<{ buildings: BuildingRecord[] }>("buildings.json"),
  ]);
  const buildings = footprints(baked.buildings);
  const art = buildArt({
    streets,
    buildings,
    heightAt: options.heightAt,
    seaLevel: options.seaLevel,
    pier: DECK,
  });
  const full = createFullMap({
    art,
    lines: namedRuns(streets),
    search: createSearch(streets),
    onOpen: options.onOpen,
    onGo: (target) => options.onGo(target, buildings),
  });
  const corner = createCorner(art, full.open);

  /** Set while the start card covers the game. */
  let hidden = false;
  window.addEventListener("keydown", (event) => {
    if (hidden || event.repeat || event.code !== "KeyM") return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // An M typed into the search box is a letter.
    if (event.target instanceof HTMLInputElement) return;
    if (full.isOpen) full.close();
    else full.open();
  });

  return {
    get isOpen(): boolean {
      return full.isOpen;
    },
    open: full.open,
    buildings,
    corner: corner.element,
    setHidden(value: boolean): void {
      hidden = value;
      corner.element.hidden = value;
    },
    update(x: number, z: number, yaw: number, flying: boolean): void {
      full.update(x, z, yaw);
      if (!full.isOpen) corner.update(x, z, yaw, flying);
    },
  };
}
