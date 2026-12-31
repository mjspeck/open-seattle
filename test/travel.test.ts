import assert from "node:assert/strict";
import { test } from "node:test";
import { type City, destinations, wayBack } from "../src/travel.ts";

const city = (key: string, over: Partial<City> = {}): City => ({
  key,
  name: `Open ${key}`,
  city: key,
  region: "Region",
  country: "Country",
  description: "A city.",
  reads_at: true,
  arrivals: [{ kind: "station", link: `https://${key}.example/#at=1,2,3` }],
  ...over,
});

test("a flight goes to the airport, else to any arrival", () => {
  const [airport, other] = destinations([
    city("a", {
      arrivals: [
        { kind: "station", link: "https://a.example/#at=1,2,3" },
        { kind: "airport", link: "https://a.example/#at=4,5,6" },
      ],
    }),
    city("b"),
  ]);
  assert.equal(airport?.href, "https://a.example/#at=4,5,6&from=open-seattle");
  assert.equal(other?.href, "https://b.example/#at=1,2,3&from=open-seattle");
});

test("a city that does not read #at= gets its link as it is", () => {
  const [a] = destinations([
    city("a", {
      reads_at: false,
      arrivals: [{ kind: "other", link: "https://a.example/walk?x=1" }],
    }),
  ]);
  assert.equal(a?.href, "https://a.example/walk?x=1");
});

test("our own city is not a destination", () => {
  const keys = destinations([city("open-seattle"), city("a")]).map(
    (d) => d.key,
  );
  assert.deepEqual(keys, ["a"]);
});

test("the way back is a listed city named by from, wherever it stands", () => {
  const cities = destinations([city("a"), city("open-seattle")]);
  for (const hash of [
    "#at=47.6,-122.3,90&from=a",
    "#at=47.6,-122.3&from=a&drone=100,0",
    "#at=47.6,-122.3,90&drone=100,0&from=a",
  ]) {
    assert.equal(wayBack(hash, cities), cities[0], hash);
  }
});

test("any other value of from is ignored", () => {
  const cities = destinations([city("a"), city("open-seattle")]);
  for (const from of [
    "",
    "nowhere",
    "open-seattle",
    "A",
    "a%20",
    "https://evil.example/",
    "javascript:alert(1)",
    "%3Cimg%20src=x%20onerror=alert(1)%3E",
    "__proto__",
  ]) {
    assert.equal(
      wayBack(`#at=47.6,-122.3,90&from=${from}`, cities),
      null,
      from,
    );
  }
  assert.equal(wayBack("#at=47.6,-122.3,90&xfrom=a", cities), null);
});
