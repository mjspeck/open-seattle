# Require a listed scope on every commit and pull request title

**Status:** Accepted, 30 December 2026

## Context

Matt asked for Conventional Commits, checked in CI, with a list of valid scopes that may grow and must always be followed.

## Decision

Every commit and pull request title is `type(scope): summary`. commitlint enforces it from `.commitlintrc.json`, the only place that lists the scopes and types. A new scope joins the list in the pull request that first needs it. commitlint's default ignores are off. CI leaves out merge commits by their parents.

## Alternatives

- **Optional scope.** Leaving the scope out would get around the list.
- **commitlint's default ignores.** They pass any message that starts like a merge or a revert, and bare version numbers, with no scope.

## Consequences

History can be read and filtered by part of the game. Messages that Git and GitHub write for a revert must be reworded. A tool that writes its own commits, such as a dependency bot, needs to be set up to follow the rule.
