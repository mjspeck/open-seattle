# Data licences

The [MIT licence](LICENSE) covers the code only. Every data file we publish is listed here with its source and terms. Raw downloads go in `raw/`, which git ignores.

| File | Source | Terms | Credit |
|---|---|---|---|
| `src/world/market-sign.ts` (place and heights of the market sign) | [USGS 3DEP point cloud](https://www.sciencebase.gov/catalog/item/619ce206d34eb622f694418b), project WA_KingCo_1_2021 | Public domain | U.S. Geological Survey |
| `public/data/ground.bin`, `ground.json` (heights) | [USGS 3DEP 1 m ground model](https://www.sciencebase.gov/catalog/item/640825e7d34e76f5f75e422f), project WA_KingCounty_2021_B21, flown 2021, tiles x54y528 and x55y528, resampled to 2 m and 8 m by `pipeline/ground.py` | Public domain | Map data courtesy of the U.S. Geological Survey |
| `public/data/ground.json` (sea level) | [NOAA station 9447130](https://tidesandcurrents.noaa.gov/datums.html?id=9447130), mean sea level of 1983 to 2001, 1.309 m NAVD88 | U.S. government work, public domain | NOAA Center for Operational Oceanographic Products and Services |
