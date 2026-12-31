import { loadBuildings } from "./buildings.ts";
import { loadGreatWheel } from "./great-wheel.ts";
import { loadMarketArcade } from "./market-arcade.ts";
import { loadMarketSign } from "./market-sign.ts";
import type { PartContext, WorldPart } from "./part.ts";
import { loadStreets } from "./streets.ts";
import { loadTrees } from "./trees.ts";

export type PartLoader = (context: PartContext) => Promise<WorldPart>;

/** Every part of the world. Adding one means one import and one entry here. */
export const PARTS: PartLoader[] = [
  loadStreets,
  loadBuildings,
  loadMarketArcade,
  loadMarketSign,
  loadTrees,
  loadGreatWheel,
];
