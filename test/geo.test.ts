import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAt, parseAt } from "../src/geo.ts";

test("reads latitude, longitude and heading", () => {
  assert.deepEqual(parseAt("#at=47.6097,-122.3425,90"), {
    lat: 47.6097,
    lon: -122.3425,
    heading: 90,
  });
});

test("a link without a heading faces north", () => {
  for (const rest of ["", "&from=charlottesville", "&drone=120,-90"]) {
    assert.equal(parseAt(`#at=47.6097,-122.3425${rest}`)?.heading, 0, rest);
  }
});

test("ignores fields that other cities add", () => {
  assert.equal(
    parseAt("#at=47.6097,-122.3425,90&from=charlottesville")?.heading,
    90,
  );
});

test("wraps the heading to 0-359 when reading and writing", () => {
  for (const [given, wrapped] of [
    [360, 0],
    [-90, 270],
    [-360, 0],
    [725, 5],
    [359.6, 0],
  ] as const) {
    assert.equal(parseAt(`#at=47.6,-122.3,${given}`)?.heading, wrapped);
    assert.equal(
      formatAt({ lat: 47.6, lon: -122.3, heading: given }),
      `#at=47.600000,-122.300000,${wrapped}`,
    );
  }
});

test("gives null for bad input", () => {
  for (const hash of [
    "",
    "#",
    "#at=",
    "#at=47.6",
    "#at=47.6,-122.3,",
    "#at=47.6,-122.3,90,5",
    "#at=47.6,-122.3,east",
    "#at=90.1,-122.3,90",
    "#at=47.6,-180.1,90",
    "#at=0x2f,-122.3,90",
    "#place=pike",
  ]) {
    assert.equal(parseAt(hash), null, hash);
  }
});

test("a written link reads back as the same view", () => {
  const view = { lat: 47.609722, lon: -122.342501, heading: 271 };
  assert.deepEqual(parseAt(formatAt(view)), view);
});
