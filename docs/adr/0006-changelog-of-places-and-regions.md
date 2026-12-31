# Generate a changelog from places and regions in the city profile

**Status:** Proposed, 31 December 2026

## Context

Matt asked for a changelog that highlights whenever a merge to main adds a region or a landmark, without people writing the entry by hand. Ordinary commits would bury those names.

## Decision

`places` and `regions` in `city/seattle.json` are the catalogs. `npm run changelog` rebuilds `CHANGELOG.md` from those lists across first-parent history. Pull-request CI fails when the file is stale, and on branches in this repository it rewrites the file. The live site serves the same file from `dist/CHANGELOG.md`.

## Alternatives

- **Write each entry by hand.** People forget, and the wording drifts from the names in the game.
- **List every merge.** Visitors would have to pick landmarks out of bug fixes.
- **Commit the changelog from main after the merge.** Branch rules require a pull request, so that job would need a bypass.

## Consequences

Adding a place or a region is enough; the changelog follows. Renames show as new names. Deletions are not listed. A pull request from a fork must run `npm run changelog` itself.
