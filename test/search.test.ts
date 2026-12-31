import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CITY } from "../src/city.ts";
import { createSearch, type Result } from "../src/map/search.ts";
import { toLocal } from "../src/projection.ts";
import { SIGN } from "../src/world/market-sign.ts";
import type { StreetData } from "../src/world/streets.ts";

const search = createSearch(
  JSON.parse(readFileSync("public/data/streets.json", "utf8")) as StreetData,
);

function first(query: string): Result {
  const [result] = search(query);
  assert.ok(result, `nothing for "${query}"`);
  return result;
}

test("finds the places people ask for", () => {
  assert.equal(first("Pike Place").label, "Pike Place");
  assert.ok(search("Pike Place").some((r) => r.label === "Pike Place Market"));
  assert.equal(first("great wheel").label, "Great Wheel");
  assert.equal(first("  GREAT-WHEEL!").label, "Great Wheel");
  assert.equal(first("the Market sign").label, "Market sign");
  assert.equal(first("public market center").label, "Market sign");
  assert.equal(first("hillclimb").label, "Pike Street Hillclimb");
});

test("finds streets by their short and long forms", () => {
  for (const [query, label] of [
    ["1st Ave", "1st Ave"],
    ["first avenue", "1st Ave"],
    ["pike st.", "Pike St"],
    ["Pike Street", "Pike St"],
    ["western av", "Western Ave"],
    ["post aly", "Post Alley"],
    ["POST AL", "Post Alley"],
    ["pike pl", "Pike Place"],
    ["vir", "Virginia St"],
  ] as const) {
    assert.equal(first(query).label, label, query);
  }
});

test("finds the corner of 1st and Pike however it is put", () => {
  const corner = first("1st and Pike");
  assert.equal(corner.label, "1st Ave & Pike St");
  assert.equal(corner.kind, "Corner");
  assert.equal(search("1st and Pike").length, 1);
  // Where the two City centre lines cross, just east of the Market.
  assert.ok(
    Math.hypot(corner.x - 112, corner.z + 60) < 12,
    `${corner.x}, ${corner.z}`,
  );
  for (const query of [
    "Pike St & 1st Ave",
    "first and pike",
    "1ST & PIKE",
    "1st/pike",
    "pike at 1st",
    "1st ave. and pike st.",
  ]) {
    const { x, z, kind } = first(query);
    assert.equal(kind, "Corner", query);
    assert.deepEqual([x, z], [corner.x, corner.z], query);
  }
});

test("finds no corner where streets do not meet, and nothing for nonsense", () => {
  assert.deepEqual(search("1st and 2nd"), []);
  assert.deepEqual(search("zzz"), []);
  assert.deepEqual(search("  "), []);
  assert.equal(first("1st and").label, "1st Ave");
});

test("every result is on the map", () => {
  const { minX, maxX, minZ, maxZ } = CITY.limits;
  for (const query of [
    "a",
    "p",
    "s",
    "w",
    "pike and 1st",
    "union and western",
  ]) {
    for (const { label, x, z } of search(query)) {
      assert.ok(
        x >= minX && x <= maxX && z >= minZ && z <= maxZ,
        `${label}: ${x}, ${z}`,
      );
    }
  }
});

test("the places that come from the game's own parts agree with them", () => {
  const sign = first("market sign");
  assert.deepEqual([sign.x, sign.z], [SIGN.x, SIGN.z]);
  const start = toLocal(CITY.start.lat, CITY.start.lon);
  assert.ok(
    sign.stand &&
      Math.hypot(sign.stand.x - start.x, sign.stand.z - start.z) < 0.1,
  );
});
