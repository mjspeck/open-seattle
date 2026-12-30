import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

function passes(message: string): boolean {
  const run = spawnSync("node_modules/.bin/commitlint", {
    input: `${message}\n`,
    encoding: "utf8",
  });
  assert.ifError(run.error);
  return run.status === 0;
}

test("accepts a listed type and scope with a long co-author line", () => {
  const trailer = `Co-authored-by: ${"a".repeat(120)} <noreply@anthropic.com>`;
  assert.ok(passes(`fix(movement): stop the bike at walls\n\n${trailer}`));
});

test("rejects a missing scope, an unlisted scope and an unlisted type", () => {
  for (const message of [
    "fix: stop the bike at walls",
    "fix(bike): stop at walls",
    "style(ui): tidy the card",
  ]) {
    assert.equal(passes(message), false, message);
  }
});

test("lets no message skip the rules by its wording", () => {
  for (const message of [
    "Merge the two walkers",
    'Revert "fix(ui): tidy the card"',
    "fixup! fix(ui): tidy the card",
    "1.2.3",
  ]) {
    assert.equal(passes(message), false, message);
  }
});
