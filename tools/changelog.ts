// Rebuilds CHANGELOG.md from places and regions in city/seattle.json across first-parent history.
// `npm run changelog` writes the file. `npm run changelog -- --check` exits 1 if it would change.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Catalog = { landmarks: string[]; regions: string[] };

export type Section = {
  heading: string;
  from: string;
  landmarks: string[];
  regions: string[];
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const CITY_PATH = "city/seattle.json";

export function repoRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..");
}

export function pullRequestNumber(subject: string): number | undefined {
  const merge = /Merge pull request #(\d+)/i.exec(subject);
  if (merge?.[1]) return Number(merge[1]);
  const paren = /\(#(\d+)\)/.exec(subject);
  if (paren?.[1]) return Number(paren[1]);
}

export function parseGithubRemote(
  url: string,
): { owner: string; repo: string } | undefined {
  const trimmed = url.trim().replace(/\.git$/, "");
  const match = /(?:github\.com[:/])([^/]+)\/([^/]+)$/.exec(trimmed);
  if (!match?.[1] || !match[2]) return;
  return { owner: match[1], repo: match[2] };
}

export function formatUtcDate(unixSeconds: number): string {
  const date = new Date(unixSeconds * 1000);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function catalogFromCity(value: unknown): Catalog {
  if (!value || typeof value !== "object") {
    return { landmarks: [], regions: [] };
  }
  const record = value as { places?: unknown; regions?: unknown };
  return {
    landmarks: namesOf(record.places),
    regions: namesOf(record.regions),
  };
}

function namesOf(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const names: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const name = (item as { name?: unknown }).name;
    if (typeof name !== "string") continue;
    const trimmed = name.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    names.push(trimmed);
  }
  return names;
}

export function addedNames(previous: string[], next: string[]): string[] {
  const have = new Set(previous);
  return next
    .filter((name) => !have.has(name))
    .sort((a, b) => a.localeCompare(b));
}

export function renderChangelog(sections: Section[]): string {
  const parts = [
    "# Changelog",
    "",
    "Named landmarks and walkable regions added to the city. Newest first. Other changes live in the git history.",
  ];
  for (const section of sections) {
    if (section.landmarks.length === 0 && section.regions.length === 0)
      continue;
    parts.push("", `## ${section.heading}`, "", section.from);
    if (section.landmarks.length > 0) {
      parts.push("", "### Landmarks", "");
      for (const name of section.landmarks) parts.push(`- ${name}`);
    }
    if (section.regions.length > 0) {
      parts.push("", "### Regions", "");
      for (const name of section.regions) parts.push(`- ${name}`);
    }
  }
  parts.push("");
  return parts.join("\n");
}

export function githubSite(root: string): { owner: string; repo: string } {
  for (const remote of ["upstream", "origin"]) {
    try {
      const parsed = parseGithubRemote(git(root, "remote", "get-url", remote));
      if (parsed) return parsed;
    } catch {
      // try the next remote
    }
  }
  return { owner: "mjspeck", repo: "open-seattle" };
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function catalogAt(root: string, rev: string): Catalog {
  try {
    return catalogFromCity(
      JSON.parse(git(root, "show", `${rev}:${CITY_PATH}`)),
    );
  } catch {
    return { landmarks: [], regions: [] };
  }
}

function catalogOnDisk(root: string): Catalog {
  const path = join(root, CITY_PATH);
  if (!existsSync(path)) return { landmarks: [], regions: [] };
  return catalogFromCity(JSON.parse(readFileSync(path, "utf8")));
}

function fromLine(
  site: { owner: string; repo: string },
  subject: string,
  sha: string,
): string {
  const number = pullRequestNumber(subject);
  const base = `https://github.com/${site.owner}/${site.repo}`;
  if (number !== undefined) {
    return `From [pull request #${number}](${base}/pull/${number}).`;
  }
  const short = sha.slice(0, 7);
  return `From commit [${short}](${base}/commit/${sha}).`;
}

export function generateChangelog(root: string): string {
  const site = githubSite(root);
  const shas = git(root, "rev-list", "--first-parent", "--reverse", "HEAD")
    .split("\n")
    .filter(Boolean);
  const sections: Section[] = [];
  let previous: Catalog = { landmarks: [], regions: [] };
  for (const sha of shas) {
    const subject = git(root, "log", "-1", "--format=%s", sha);
    const unix = Number(git(root, "log", "-1", "--format=%at", sha));
    const catalog = catalogAt(root, sha);
    const landmarks = addedNames(previous.landmarks, catalog.landmarks);
    const regions = addedNames(previous.regions, catalog.regions);
    if (landmarks.length > 0 || regions.length > 0) {
      sections.push({
        heading: formatUtcDate(unix),
        from: fromLine(site, subject, sha),
        landmarks,
        regions,
      });
    }
    previous = catalog;
  }
  const disk = catalogOnDisk(root);
  const head = shas.length > 0 ? catalogAt(root, "HEAD") : previous;
  const unreleased: Section = {
    heading: "Unreleased",
    from: "Not yet on main.",
    landmarks: addedNames(head.landmarks, disk.landmarks),
    regions: addedNames(head.regions, disk.regions),
  };
  const newestFirst = [...sections].reverse();
  if (unreleased.landmarks.length > 0 || unreleased.regions.length > 0) {
    newestFirst.unshift(unreleased);
  }
  return renderChangelog(newestFirst);
}

export function writeChangelog(root: string): string {
  const text = generateChangelog(root);
  writeFileSync(join(root, "CHANGELOG.md"), text);
  return text;
}

export function changelogMatches(root: string): boolean {
  const path = join(root, "CHANGELOG.md");
  if (!existsSync(path)) return false;
  return readFileSync(path, "utf8") === generateChangelog(root);
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === thisFile) {
  const root = repoRoot();
  const check = process.argv.includes("--check");
  if (check) {
    if (!changelogMatches(root)) {
      console.error("CHANGELOG.md is stale. Run npm run changelog.");
      process.exit(1);
    }
  } else {
    writeChangelog(root);
  }
}
