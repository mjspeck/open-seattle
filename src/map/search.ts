// Finds places, streets and corners by name. Corners come from where the named streets meet in
// `streets.json`; places from the city profile.
import { CITY } from "../city.ts";
import type { Point } from "../world/stairs.ts";
import type { StreetData } from "../world/streets.ts";
import type { Target } from "./go.ts";
import { streetName } from "./names.ts";

/** A search result: `x, z` is where it is, for the pin, and the rest is how to arrive. */
export interface Result extends Target {
  label: string;
  kind: "Place" | "Street" | "Corner";
}

/** Short forms people type, and the word each stands for. */
const SHORT: Record<string, string> = {
  al: "alley",
  aly: "alley",
  av: "avenue",
  ave: "avenue",
  pl: "place",
  st: "street",
  wy: "way",
};
const NUMBERS: Record<string, string> = {
  first: "1st",
  second: "2nd",
  third: "3rd",
  fourth: "4th",
  fifth: "5th",
};
/** The words that say what kind of street it is, which people leave out. */
const KINDS = new Set(["alley", "avenue", "place", "street", "way"]);
/** Metres apart that two centre lines may stop and still meet. */
const TOUCH = 1.5;
/** Metres between two meetings of the same two streets for each to count. */
const APART = 30;
const MOST = 8;

/** A name as words, its short forms written out, so that typing either finds it. */
function named(text: string): string[] {
  return words(text).map((word) => SHORT[word] ?? word);
}

/** Words in lower case, without punctuation or "the". "&", "@" and "/" mean "and". */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[&@/]/g, " and ")
    .replace(/['’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((word) => word && word !== "the")
    .map((word) => NUMBERS[word] ?? word);
}

/**
 * How well typed words name something: 0 for the whole name, 1 for all of it but the kind of
 * street, 2 for how it starts, 3 for words further in, or null. Each typed word must start a word
 * of the name, in order, or be its short form.
 */
function score(typed: readonly string[], name: readonly string[]) {
  const whole = typed.map((word) => SHORT[word] ?? word);
  let at = 0;
  let first = -1;
  for (const [i, word] of typed.entries()) {
    while (
      at < name.length &&
      !name[at]?.startsWith(word) &&
      name[at] !== whole[i]
    ) {
      at++;
    }
    if (at === name.length) return null;
    if (first < 0) first = at;
    at++;
  }
  const same = (n: readonly string[]): boolean =>
    n.length === whole.length && n.every((word, i) => word === whole[i]);
  if (same(name)) return 0;
  if (same(name.filter((word) => !KINDS.has(word)))) return 1;
  return first === 0 ? 2 : 3;
}

interface Entry extends Result {
  /** Each way to say it, as words. */
  names: string[][];
}

interface Street extends Entry {
  lines: Point[][];
}

/** The nearest spot of a segment to a point. */
function nearest([x, z]: Point, [ax, az]: Point, [bx, bz]: Point): Point {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.min(
    Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0),
    1,
  );
  return [ax + dx * t, az + dz * t];
}

/** Where two segments cross or touch, or null. */
function meeting(a: Point, b: Point, c: Point, d: Point): Point | null {
  const side = ([px, pz]: Point, [qx, qz]: Point, [rx, rz]: Point): number =>
    (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const toA = side(c, d, a);
  const toB = side(c, d, b);
  if (toA * toB < 0 && side(a, b, c) * side(a, b, d) < 0) {
    const t = toA / (toA - toB);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  // An end that stops on the other line, or just short of it.
  for (const [end, from, to] of [
    [a, c, d],
    [b, c, d],
    [c, a, b],
    [d, a, b],
  ] as const) {
    const [x, z] = nearest(end, from, to);
    if (Math.hypot(end[0] - x, end[1] - z) <= TOUCH) return end;
  }
  return null;
}

/** Every spot where two streets meet. */
function meetings(one: Street, other: Street): Point[] {
  const out: Point[] = [];
  for (const p of one.lines) {
    for (const q of other.lines) {
      for (let i = 1; i < p.length; i++) {
        for (let j = 1; j < q.length; j++) {
          const spot = meeting(
            p[i - 1] as Point,
            p[i] as Point,
            q[j - 1] as Point,
            q[j] as Point,
          );
          if (
            spot &&
            out.every(([x, z]) => Math.hypot(spot[0] - x, spot[1] - z) > APART)
          ) {
            out.push(spot);
          }
        }
      }
    }
  }
  return out;
}

/** The spot half way along the longest line, and a spot further on to face. */
function middle(lines: readonly Point[][]): Required<Omit<Target, "stand">> {
  const length = (line: readonly Point[]): number =>
    line.reduce((sum, [x, z], i) => {
      const [px, pz] = line[i - 1] ?? [x, z];
      return sum + Math.hypot(x - px, z - pz);
    }, 0);
  const line = lines.reduce((a, b) => (length(b) > length(a) ? b : a));
  let left = length(line) / 2;
  let i = 1;
  for (; i < line.length - 1; i++) {
    const [ax, az] = line[i - 1] as Point;
    const [bx, bz] = line[i] as Point;
    const step = Math.hypot(bx - ax, bz - az);
    if (left <= step) break;
    left -= step;
  }
  const [ax, az] = line[i - 1] as Point;
  const [bx, bz] = line[i] as Point;
  const t = Math.min(left / (Math.hypot(bx - ax, bz - az) || 1), 1);
  const x = ax + (bx - ax) * t;
  const z = az + (bz - az) * t;
  // Well beyond the segment, so that a nudge to a safe spot does not turn the visitor.
  return { x, z, toward: { x: x + (bx - ax) * 100, z: z + (bz - az) * 100 } };
}

/** Makes the search over the city's places and the baked streets. */
export function createSearch(streets: StreetData) {
  const lines = new Map<string, Point[][]>();
  for (const { name, paths } of streets.names) {
    const shown = streetName(name);
    lines.set(shown, [...(lines.get(shown) ?? []), ...paths]);
  }
  const roads: Street[] = [...lines].map(([label, paths]) => {
    return {
      ...middle(paths),
      label,
      kind: "Street",
      lines: paths,
      names: [named(label)],
    };
  });
  const places: Entry[] = CITY.places.map(
    ({ name, aliases = [], x, z, stand, toward }) => ({
      label: name,
      kind: "Place",
      x,
      z,
      stand,
      toward,
      names: [name, ...aliases].map(named),
    }),
  );

  const best = (typed: readonly string[], entry: Entry): number | null => {
    let least: number | null = null;
    for (const name of entry.names) {
      const points = score(typed, name);
      if (points !== null && (least === null || points < least)) least = points;
    }
    return least;
  };
  const matching = <T extends Entry>(typed: readonly string[], from: T[]) =>
    from.flatMap((entry) => {
      const points = best(typed, entry);
      return points === null ? [] : [{ entry, points }];
    });

  const corners = (
    first: readonly string[],
    second: readonly string[],
  ): Result[] => {
    const found: { points: number; result: Result }[] = [];
    const seen = new Set<string>();
    for (const a of matching(first, roads)) {
      for (const b of matching(second, roads)) {
        const pair = [a.entry.label, b.entry.label].sort().join("|");
        if (a.entry === b.entry || seen.has(pair)) continue;
        seen.add(pair);
        // Always the same way round, so that the spot does not depend on the order typed.
        const [one, other] =
          a.entry.label < b.entry.label
            ? [a.entry, b.entry]
            : [b.entry, a.entry];
        for (const [x, z] of meetings(one, other)) {
          const label = `${a.entry.label} & ${b.entry.label}`;
          found.push({
            points: a.points + b.points,
            result: { label, kind: "Corner", x, z },
          });
        }
      }
    }
    // One spot, one result: "Pike" must not list 1st Avenue's crossing twice.
    const kept: Result[] = [];
    for (const { result } of found.sort((a, b) => a.points - b.points)) {
      if (
        kept.every((k) => Math.hypot(k.x - result.x, k.z - result.z) > TOUCH)
      ) {
        kept.push(result);
      }
    }
    return kept;
  };

  /** The best matches, best first. */
  return (query: string): Result[] => {
    const typed = words(query);
    const and = typed.findIndex((word) => word === "and" || word === "at");
    if (and > 0 && and < typed.length - 1) {
      return corners(typed.slice(0, and), typed.slice(and + 1)).slice(0, MOST);
    }
    // "1st and", half typed, still shows 1st.
    const half = typed.filter((word, i) => i === 0 || word !== "and");
    if (half.length === 0) return [];
    return [...matching(half, places), ...matching(half, roads)]
      .sort((a, b) => a.points - b.points)
      .slice(0, MOST)
      .map(({ entry: { label, kind, x, z, stand, toward } }) => ({
        label,
        kind,
        x,
        z,
        stand,
        toward,
      }));
  };
}
