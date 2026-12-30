import assert from "node:assert/strict";
import { test } from "node:test";
import { CITY } from "../src/city.ts";
import { gridCorrection, toLatLon, toLocal } from "../src/projection.ts";

test("the origin of the city profile is the middle of the local frame", () => {
  const { x, z } = toLocal(CITY.origin.lat, CITY.origin.lon);
  assert.ok(Math.hypot(x, z) < 1, `${x}, ${z}`);
});

test("there and back", () => {
  const spot = toLatLon(toLocal(47.6097, -122.3425));
  assert.ok(Math.abs(spot.lat - 47.6097) < 1e-7);
  assert.ok(Math.abs(spot.lon + 122.3425) < 1e-7);
});

test("grid north turns about 1.12 degrees from true north", () => {
  const here = toLocal(CITY.origin.lat, CITY.origin.lon);
  const north = toLocal(CITY.origin.lat + 0.001, CITY.origin.lon);
  // The grid bearing of a walk due true north, clockwise from grid north.
  const bearing =
    (Math.atan2(north.x - here.x, here.z - north.z) * 180) / Math.PI;
  assert.ok(Math.abs(bearing - gridCorrection(CITY.origin.lon)) < 0.01);
  assert.ok(Math.abs(bearing - 1.12) < 0.01, `${bearing}`);
});
