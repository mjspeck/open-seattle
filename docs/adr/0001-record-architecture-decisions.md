# Record architecture decisions in `docs/adr/`

**Status:** Accepted, 30 December 2026

## Context

People and AI agents work on this project. They need to know why a design was chosen before they change it.

## Decision

We write one short record for each choice between designs that a later reader would question. Each file is named `NNNN-kebab-title.md`, has a title that states the decision, a status line with a date, and the sections Context, Decision, Alternatives and Consequences. [README.md](README.md) lists them. We do not rewrite an accepted decision: a new record supersedes it.

## Alternatives

- **Keep reasons in issues and pull requests.** They are hard to find later, and they do not travel with a copy of the repository.
- **Keep them all in the plan.** The plan changes as the work goes on, so old reasons would be lost.

## Consequences

The reasons stay next to the code. Each such change costs about a page of writing.
