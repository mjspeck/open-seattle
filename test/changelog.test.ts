import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CITY } from "../src/city.ts";
import {
  addedNames,
  catalogFromCity,
  changelogMatches,
  generateChangelog,
  parseGithubRemote,
  pullRequestNumber,
  renderChangelog,
  writeChangelog,
} from "../tools/changelog.ts";

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function cityFile(places: string[], regions: string[]): string {
  return `${JSON.stringify(
    {
      name: "Test",
      places: places.map((name) => ({ name })),
      regions: regions.map((name) => ({ name })),
    },
    null,
    2,
  )}\n`;
}

function tempRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "os-changelog-"));
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.name", "Test");
  git(root, "config", "user.email", "test@example.com");
  git(
    root,
    "remote",
    "add",
    "origin",
    "git@github.com:mjspeck/open-seattle.git",
  );
  mkdirSync(join(root, "city"));
  return root;
}

function commitCity(
  root: string,
  message: string,
  places: string[],
  regions: string[],
): void {
  writeFileSync(join(root, "city/seattle.json"), cityFile(places, regions));
  git(root, "add", "city/seattle.json");
  git(root, "commit", "-q", "-m", message);
}

test("pull request numbers come from merge subjects and from (#N)", () => {
  assert.equal(
    pullRequestNumber("Merge pull request #12 from mjspeck/wheel"),
    12,
  );
  assert.equal(pullRequestNumber("feat(world): add the wheel (#46)"), 46);
  assert.equal(pullRequestNumber("feat(world): add the wheel"), undefined);
});

test("GitHub remotes parse owner and repo", () => {
  assert.deepEqual(
    parseGithubRemote("git@github.com:mjspeck/open-seattle.git"),
    { owner: "mjspeck", repo: "open-seattle" },
  );
  assert.deepEqual(
    parseGithubRemote("https://github.com/gregmiller00/open-dc.git"),
    { owner: "gregmiller00", repo: "open-dc" },
  );
});

test("added names are the new ones, sorted", () => {
  assert.deepEqual(addedNames(["B"], ["A", "B", "C"]), ["A", "C"]);
});

test("a parent with no names and a child that adds two landmarks and one region", () => {
  const root = tempRepo();
  commitCity(root, "chore(repo): empty city", [], []);
  commitCity(
    root,
    "Merge pull request #12 from mjspeck/market",
    ["Market sign", "Great Wheel"],
    ["Pike Place Market and the waterfront"],
  );
  const text = generateChangelog(root);
  assert.match(text, /## \d+ \w+ \d{4}/);
  assert.match(
    text,
    /From \[pull request #12\]\(https:\/\/github.com\/mjspeck\/open-seattle\/pull\/12\)/,
  );
  assert.match(text, /### Landmarks\n\n- Great Wheel\n- Market sign/);
  assert.match(text, /### Regions\n\n- Pike Place Market and the waterfront/);
  assert.equal((text.match(/^## /gm) ?? []).length, 1);
});

test("a later commit that adds nothing does not start a section", () => {
  const root = tempRepo();
  commitCity(
    root,
    "Merge pull request #1 from mjspeck/start",
    ["Market sign"],
    [],
  );
  writeFileSync(join(root, "note.txt"), "no catalog change\n");
  git(root, "add", "note.txt");
  git(root, "commit", "-q", "-m", "fix(movement): stop sliding");
  const text = generateChangelog(root);
  assert.equal((text.match(/^## /gm) ?? []).length, 1);
  assert.doesNotMatch(text, /stop sliding/);
});

test("--check fails when the file is stale and passes when it matches", () => {
  const root = tempRepo();
  commitCity(
    root,
    "Merge pull request #2 from mjspeck/sign",
    ["Market sign"],
    [],
  );
  assert.equal(changelogMatches(root), false);
  writeChangelog(root);
  assert.equal(changelogMatches(root), true);
  writeFileSync(join(root, "CHANGELOG.md"), "# Changelog\n\nstale\n");
  assert.equal(changelogMatches(root), false);
});

test("the city lists a named first region", () => {
  assert.ok(Array.isArray(CITY.regions));
  assert.ok(CITY.regions.every((region) => region.name.trim().length > 0));
  assert.ok(
    CITY.regions.some(
      (region) => region.name === "Pike Place Market and the waterfront",
    ),
  );
});

test("catalogFromCity ignores objects without names", () => {
  assert.deepEqual(
    catalogFromCity({ places: [{ x: 1 }, { name: "  Wheel  " }] }),
    { landmarks: ["Wheel"], regions: [] },
  );
});

test("renderChangelog omits empty sections", () => {
  const text = renderChangelog([
    {
      heading: "Unreleased",
      from: "Not yet on main.",
      landmarks: [],
      regions: [],
    },
    {
      heading: "1 January 2026",
      from: "From commit abc.",
      landmarks: ["Wheel"],
      regions: [],
    },
  ]);
  assert.doesNotMatch(text, /Unreleased/);
  assert.match(text, /### Landmarks/);
  assert.doesNotMatch(text, /### Regions/);
});
