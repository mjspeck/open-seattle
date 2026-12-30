# Data licences

The [MIT licence](LICENSE) covers the code only. Every data file we publish is listed here with its source and terms. Raw downloads go in `raw/`, which git ignores.

| File | Source | Terms | Credit |
|---|---|---|---|
| `src/world/market-sign.ts` (place and heights of the market sign) | [USGS 3DEP point cloud](https://www.sciencebase.gov/catalog/item/619ce206d34eb622f694418b), project WA_KingCo_1_2021 | Public domain | U.S. Geological Survey |
| `public/data/ground.bin`, `ground.json` (heights) | [USGS 3DEP 1 m ground model](https://www.sciencebase.gov/catalog/item/640825e7d34e76f5f75e422f), project WA_KingCounty_2021_B21, flown 2021, tiles x54y528 and x55y528, resampled to 2 m and 8 m by `pipeline/ground.py` | Public domain | Map data courtesy of the U.S. Geological Survey |
| `public/data/ground.json` (sea level) | [NOAA station 9447130](https://tidesandcurrents.noaa.gov/datums.html?id=9447130), mean sea level of 1983 to 2001, 1.309 m NAVD88 | U.S. government work, public domain | NOAA Center for Operational Oceanographic Products and Services |
| `public/data/streets.json` | City of Seattle [Seattle Streets](https://data-seattlecitygis.opendata.arcgis.com/datasets/f91318f1cc43489fb0e7aca2fde22899), [Sidewalks](https://data-seattlecitygis.opendata.arcgis.com/datasets/20abc2269f6f4283a53cf31b93de718f), [Marked Crosswalks](https://data-seattlecitygis.opendata.arcgis.com/datasets/53635945962e42b9a1f4473557176861) and [Stairways](https://data-seattlecitygis.opendata.arcgis.com/datasets/5dcd34dcd042430f9b134b8e2854d149), fetched 30 December 2026 | [PDDL](https://opendatacommons.org/licenses/pddl/) (SDOT transport layers) | City of Seattle |
| `test/fixtures/stair-ground.json` | USGS 3DEP 1 m ground model, project WA_KingCounty_2021_B21 | Public domain | U.S. Geological Survey |
