// Refreshes our copy of the Open City Travel list: `npm run cities`. The page bundles the copy, so
// it loads nothing from other sites. A city whose site is gone is left out.
import { writeFileSync } from "node:fs";
import type { City } from "../src/travel.ts";

const LIST =
  "https://raw.githubusercontent.com/mjspeck/open-city-travel/main/cities.json";
/** The version of the list's format that this game reads. */
const VERSION = 1;

const response = await fetch(LIST);
if (!response.ok)
  throw new Error(`Could not load the list: ${response.status}`);
const list = (await response.json()) as { version: number; cities: City[] };
if (list.version !== VERSION || !Array.isArray(list.cities)) {
  throw new Error(`Unknown list version ${list.version}. Kept the old copy.`);
}

const alive = await Promise.all(
  list.cities.map(async ({ key, arrivals }) => {
    const answers = await Promise.all(
      arrivals.map(({ link }) =>
        fetch(link).then(
          (answer) => answer.ok,
          () => false,
        ),
      ),
    );
    const ok = answers.every(Boolean);
    if (!ok) console.warn(`Left out ${key}: its site did not answer.`);
    return ok;
  }),
);
list.cities = list.cities.filter((_, i) => alive[i]);
writeFileSync(
  new URL("../city/cities.json", import.meta.url),
  `${JSON.stringify(list, null, 2)}\n`,
);
console.log(`Saved ${list.cities.length} cities.`);
