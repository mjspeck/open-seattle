# Open Seattle

Open Seattle will be a 3D Seattle that you can walk around in, in a web browser. We build it from public data, and it is open to everyone.

**Status: just started.** You can walk, run and jump on the ground around Pike Place Market, see the Olympics and the Cascades beyond it, and share a link to where you stand.

New landmarks and walkable regions are listed in the [changelog](CHANGELOG.md).

## How to help

- **You know a street, a stairway or a building.** Open an [issue](https://github.com/mjspeck/open-seattle/issues) and tell us what a visitor must see there, and how you know.
- **You know a data source.** Open an issue with its link and its licence.
- **You write code.** Read [CONTRIBUTING.md](CONTRIBUTING.md), then open an issue before you start something large.

The browser code and the Node tools are TypeScript. The data pipeline is Python.

The [plan](docs/PLAN.md) covers the data, the code to start from, the first area and the first steps.

## Run the page

You need [Node.js](https://nodejs.org) 26.

```sh
npm install
npm run dev
```

`npm run build` writes the site to `dist/`, which works on any web host, also in a subfolder.

## Run the checks

The Python checks need [uv](https://docs.astral.sh/uv/).

```sh
npm install
npm run typecheck
npm run lint
npm test
uv run ruff check .
uv run python -m unittest discover -s pipeline -t .
```

## Thanks

Two projects inspired this one:

- [Open Cambridge](https://github.com/burhanazeem/open-cambridge), a walkable Cambridge, Massachusetts, by Burhan Azeem and contributors.
- [Open DC](https://github.com/gregmiller00/open-dc), a walkable downtown Washington, D.C., by Greg Miller and contributors.

## Not connected to

This project has no connection to [Open Seattle](https://openseattle.org), the civic technology group, or to the City of Seattle.

## Licence

The code is under the [MIT licence](LICENSE). Data keeps the terms of its source, listed in [DATA_LICENSES.md](DATA_LICENSES.md). Notices for other people's work are in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
