# Contributing

Local knowledge is the most useful thing you can bring. If you know a street, tell us what is there.

**Give a source for every fact.** A public record, a dataset, or your own visit with its date all count. Mark a guess as a guess.

**Use only data and photos whose licence allows it.** Name the source and its licence. Do not copy anything from Google Maps or Street View.

**Leave out** private people and the security details of any building.

**Use the right language.** The browser code and the Node tools are TypeScript. We do not accept new `.js` source files. The data pipeline is Python.

**Keep each change small.** Before you open a pull request, run `npm run typecheck`, `npm run lint` and `npm test`. The pull request runs them again.

**Name new places and regions in `city/seattle.json`.** `places` are landmarks visitors can search for. `regions` are named walkable areas. `CHANGELOG.md` is rebuilt from those lists: run `npm run changelog`. The pull request checks that the file matches, and updates it on branches in this repository.

**Name each commit by type and scope.** Commits and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/): `type(scope): summary`. The scope is required. Two examples: `feat(terrain): show the hill and the bay` and `fix(movement): stop the bike at walls`. The types are feat, fix, docs, refactor, perf, test, build, ci, chore and revert. The pull request checks every commit and the title. Merge commits pass. Reword the messages that Git and GitHub write for a revert, for example `revert(map): drop the corner map`.

**Use a scope from the list.** The list is `scope-enum` in [.commitlintrc.json](.commitlintrc.json). Pick the part of the game you change: `terrain` is the land, water and mountains, and `world` is what stands on the land. Use `repo` for the plan, the checks, the tools and the dependencies. To add a scope, add it to the list in the pull request that first needs it.

**AI tools are welcome.** You are responsible for what you submit, so check it first. You can credit a tool on the last line of the commit message, after a blank line. This is optional. For example:

```text
fix(movement): stop the bike at walls

Co-authored-by: omp (Claude Opus 5.6, medium effort) <noreply@anthropic.com>
```

By contributing you agree that your code is under the [MIT licence](LICENSE).
