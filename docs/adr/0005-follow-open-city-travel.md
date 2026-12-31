# 0005. Follow the Open City Travel guidelines, with our own copy of the city list

**Status:** Accepted, 2026-12-31

## Context

Matt asked for Open Seattle to be a city that uses the [Open City Travel guidelines](https://github.com/mjspeck/open-city-travel/blob/main/TRAVEL.md) for travel between cities. The guidelines set the `#at=` link, the `from` field and a shared list of cities that have joined.

## Decision

The game reads and writes the shared link format. It keeps its own copy of `cities.json` in `city/cities.json` and builds it into the page. `npm run cities` refreshes the copy, refuses a list `version` it does not know, and leaves out a city whose site does not answer. Text and links for another city come only from that copy, never from the address. Seattle has no airport or station on its map, so travel is a menu of flights.

## Alternatives

- **Load the list while the page runs.** A new city would appear without a release, but the page would load from another site, which the guidelines forbid.
- **Check city sites during every build.** A build would then fail or change when another project's site is down.

## Consequences

The page loads nothing from other sites. A new or removed city appears only after someone runs `npm run cities` and merges the result.
