# Plan

This plan covers the data, the code to start from, the first area and the first steps. We checked the sources on 29 December 2026.

- **Settled** means Matt has decided.
- **Proposal** means Matt still has to accept it.
- **Guess** and **unconfirmed** mean what they say.

## Settled

- The browser code and the Node tools are TypeScript in strict mode. We do not accept new `.js` source files.
- The data pipeline is Python. The first pipeline step brings its setup with it: `ruff` and `unittest`, as in Open DC, plus type hints.

## Proposals for Matt

1. **Code:** start from Open DC. Convert each file to TypeScript as we bring it in. [Reasons](#which-code-to-start-from)
2. **First area:** Pike Place Market and the waterfront. [Reasons](#which-area-first)

## Data

### Terms

This is our reading, not legal advice.

| Source | What the terms say | What it means here |
|---|---|---|
| [Seattle open data](https://data.seattle.gov/stories/s/Data-Policy/6ukr-wvup/) | Free to use and share. No credit required unless a dataset asks for it. Lists of individuals may not be used for a commercial purpose. No warranty. | Good to use. We credit the City anyway. |
| [Seattle transport layers](https://data.seattle.gov/Transportation/SDOT-GIS-Datasets/jyjy-n3ap) | Public domain, under the [PDDL](https://opendatacommons.org/licenses/pddl/). | Good to use. The pages of the single layers show only a warranty note, not the licence. |
| [King County GIS](https://kingcounty.gov/en/dept/kcit/data-information-services/gis-center/about/terms-conditions-copyrights) | You may copy and distribute the data. Nobody may sell it without a written agreement. | **Limits reuse.** The no-sale rule does not fit with the ODbL. Keep this data out of the repository. |
| [USGS](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map) | Public domain. USGS asks for a credit. | Good to use. |
| [Sound Transit open data](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/transit-data-terms-use) | A limited licence that can be withdrawn. You may not change the data. You must use the newest data, pass the same terms on, and keep agency names out of the name of your app. | **Limits reuse.** It is unclear whether a converted timetable counts as changed data. Ask Sound Transit before we publish one. |
| [King County Metro](https://kingcounty.gov/en/dept/metro/rider-tools/mobile-and-web-apps) | A limited licence that can be withdrawn. It allows copies and changed versions. You must show "Transit scheduling, geographic, and real-time data provided by permission of King County". | Usable with that line on screen. Take the file from Metro itself, because Sound Transit's page adds its own terms. |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). You must credit "© OpenStreetMap contributors". A database built from it stays under the ODbL. | Usable. Keep files built from it apart from the rest, and label them. |

The MIT licence covers our code only. The first data we publish brings a `DATA_LICENSES.md` with it.

### City of Seattle layers

[Seattle GeoData](https://data-seattlecitygis.opendata.arcgis.com/) publishes these. "Date" is the last edit of the data. "Downtown" counts the records in a box from about Pike Place to Pioneer Square and 5th Avenue (-122.350, 47.598 to -122.330, 47.613). The counts include retired records, so filter on the status field.

| Layer | Date | City | Downtown | What it gives |
|---|---|---|---|---|
| [Building Outlines 2023](https://data-seattlecitygis.opendata.arcgis.com/datasets/1ea2f226716e417e8a554476f4337c51) | 2025-04-23 | 222,349 | 277 | Outlines drawn from 2023 aerial photos. **No heights.** |
| [Seattle Streets](https://data-seattlecitygis.opendata.arcgis.com/datasets/f91318f1cc43489fb0e7aca2fde22899) | 2026-12-29 | 23,889 | 377 | Centre lines with name, surface, width, one-way, speed limit and slope |
| [Sidewalks](https://data-seattlecitygis.opendata.arcgis.com/datasets/20abc2269f6f4283a53cf31b93de718f) | 2026-12-29 | 46,437 | 757 | Lines, not areas, with width, material and curb type |
| [Curb Ramps](https://data-seattlecitygis.opendata.arcgis.com/datasets/cf8dd00e1ffa41afb3c6b71a9a978330) | 2026-12-29 | 46,849 | 1,207 | Points with width and direction |
| [Curb Space Categories](https://data-seattlecitygis.opendata.arcgis.com/datasets/4a2fe0abbaa0468b90f841be631c798b) | 2026-12-29 | 40,511 | 6,821 | Parking, loading and bus zones along the curb |
| [Curb and Gutter](https://data-seattlecitygis.opendata.arcgis.com/datasets/eebbc3c225f0419a87dc64cadb2bbc08) | 2024-09-12 | 33,887 | 76 | Curbs that carry drainage. Almost none downtown |
| [Marked Crosswalks](https://data-seattlecitygis.opendata.arcgis.com/datasets/53635945962e42b9a1f4473557176861) | 2026-12-29 | 6,706 | 495 | Points with width and marking type |
| [Street trees](https://data-seattlecitygis.opendata.arcgis.com/datasets/db783659194f47ef8fbd8e010c102809) | 2026-12-29 | 276,999 | 3,489 | Species, trunk size and condition |
| [Tree crowns 2021](https://data-seattlecitygis.opendata.arcgis.com/datasets/15cdc032e4f44957be61cfd07e815d6b) | 2023-06-09 | 968,013 | 3,244 | Crown height and radius from LiDAR, by the University of Vermont |
| [Street Signs](https://data-seattlecitygis.opendata.arcgis.com/datasets/f4ba1c9fd5ac43edadf6565835269b51) | 2026-12-29 | 210,771 | 8,034 | Text, direction, size and support |
| [Traffic Signals](https://data-seattlecitygis.opendata.arcgis.com/datasets/81c053c144b448049a062f4ac54b49b7) | 2026-12-29 | 1,260 | 134 | Signal type and equipment by intersection |
| [Bike Facilities](https://data-seattlecitygis.opendata.arcgis.com/datasets/bf36bd11b499489d8cc1d491b72eb712) | 2026-12-29 | see note | see note | Trails work. The layer "Existing Bike Facilities" returned **no records** on the day we checked |
| [Stairways](https://data-seattlecitygis.opendata.arcgis.com/datasets/5dcd34dcd042430f9b134b8e2854d149) | 2026-12-29 | 640 | 20 | Lines with length, width, number of steps, landings and rail type |
| [Bridges](https://data-seattlecitygis.opendata.arcgis.com/datasets/9db5967e01224efcafbfbb64b06ff68f) | 2026-12-29 | 429 | 53 | Lines with name and type, no deck shape |
| [Shoreline](https://data-seattlecitygis.opendata.arcgis.com/datasets/68321b62ca244950a0a0c1dfbd132562) | 2026-06-09 | 404 | 2 | The line of mean high water |
| [Bathymetry](https://data-seattlecitygis.opendata.arcgis.com/datasets/ed866d88111c4f87857bddc9c9f88851) | 2022-09-28 | 18,674 | 1,404 | Depth contours |
| [Aerial photo 2025](https://www.arcgis.com/home/item.html?id=ac182976a2f94d0d91cdae4eae7b5d0e) | spring and summer 2025 | whole city | whole area | 3 inch photo by EagleView, as a map service. Whether we may publish data traced from it is **unconfirmed** |

Three gaps matter:

- **No street or sidewalk areas.** Washington publishes them as shapes. Our search of Seattle GeoData found only lines with widths. We must build the shapes and correct them against the aerial photo.
- **No building heights.** We must measure them from LiDAR.
- **No free layer of all street lamps.** We found a City Light [LED conversion layer](https://www.arcgis.com/home/item.html?id=dd8a0a128e514723b53808d6b9a67910) marked "All rights reserved". Do not use it without permission.

### Ground and heights

| Source | Date | What it gives | Terms |
|---|---|---|---|
| [USGS 3DEP](https://www.usgs.gov/3d-elevation-program/about-3dep-products-services), project WA_KingCounty_2021_B21 | flown April to September 2021 | [1 m ground model](https://www.sciencebase.gov/catalog/item/640825e7d34e76f5f75e422f) and the [point cloud](https://www.sciencebase.gov/catalog/item/619ce206d34eb622f694418b). Four point cloud tiles of 32 to 106 MB cover Pike Place | Public domain |
| [Washington DNR lidar portal](https://lidarportal.dnr.wa.gov/) | 2003, 2005, 2016 and 2021 | Ground and surface models, ready to use. The surface model includes roofs. The 2021 surface file for Pike Place is 871 MB | **Unconfirmed.** State [planning documents](https://dnr.wa.gov/sites/default/files/2025-03/ger_wa_lidar_plan_2023.pdf) call the state's lidar data public domain. We found no licence for the King County files, and did not download any |
| [Seattle terrain service](https://www.arcgis.com/home/item.html?id=22e5ee6369504cf5b970979c00f2c698) | flown 2015 and 2016 | Ground heights as map tiles | Seattle open data |

Use USGS 3DEP first. It is the newest survey we found for Seattle, and its terms are clear.

**The waterfront has changed since the survey.** The [Ocean Pavilion opened in August 2024](https://www.seattleaquarium.org/press-release/seattle-aquariums-new-ocean-pavilion-opens-august-29/), the [Overlook Walk in October 2024](https://waterfrontparkseattle.org/blog/event/overlook-walk-opening/), and [Waterfront Park was completed in September 2025](https://www.thefactsnewspaper.com/post/city-community-and-civic-leaders-celebrate-the-completion-of-waterfront-park). The 2021 heights and the 2023 outlines do not show them as built. The 2025 aerial photo is the first source here that can.

### King County

The [King County GIS open data site](https://gis-kingcounty.opendata.arcgis.com/) has addresses, parcels, bus stops and contours. We found no building outlines with heights there. The no-sale rule applies. Use it to check facts, not as a source of published data. Never fetch the parcel layers that hold owner names.

### Timetables

| Source | Dates in the file | What it gives | Terms |
|---|---|---|---|
| [Sound Transit](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/otd-downloads) (GTFS) | 22 Dec 2026 to 26 Mar 2027 | Link 1 Line and 2 Line, Sounder, regional buses, track shapes. **No station levels or walkways** | Sound Transit, see above |
| [King County Metro](https://metro.kingcounty.gov/GTFS/google_transit.zip) (GTFS) | 17 Dec 2026 to 26 Mar 2027 | Buses, streetcar, water taxi, Link | Metro, see above |
| [Washington State Ferries](https://business.wsdot.wa.gov/Transit/csv_files/wsf/google_transit.zip) (GTFS) | [26 Dec 2026 to 14 Feb 2027](https://mobilitydatabase.org/feeds/gtfs/mdb-283) | Sailings and route shapes, with Seattle to Bainbridge Island and Bremerton | **Unconfirmed.** The file has no terms. The [state's feed list](http://data.wsdot.wa.gov/gtfs/list.html) tells users to ask each agency |
| [Seattle Center Monorail](https://github.com/Seattle-Monorail-Services/gtfs) (GTFS) | 17 Dec 2026 to 27 May 2027 | Trips between Seattle Center and Westlake, with the track shape | **Unconfirmed.** The repository has no licence |

Sound Transit's page links to feeds from all four agencies. Its terms name the ferries, and apply to data taken through its portal. The ferry [schedule API](https://wsdot.wa.gov/ferries/api/schedule/documentation/) needs a free access code. The file does not.

### OpenStreetMap

Use it for shop names, building parts, footpaths, steps, piers, monorail track and Link track. We did not measure how complete it is in Seattle. It is the only source here under share-alike terms.

## What is different about Seattle

We read Open DC's code and documents to answer this. Its map is one rectangle of 29 by 21 tiles of 256 m, 7.4 by 5.4 km. The limits are written once in `pipeline/config.py` and again in `src/core/frame.js`. A text search found 39 files that use the limits, and 25 that seem to hold Washington coordinates or its map projection.

| Seattle | What Open DC does | What we need |
|---|---|---|
| **A larger city.** The City's terrain service covers about 16 by 27 km. | Loads tiles near the player. Loads the terrain and the simple far buildings for the whole map at once. | One set of limits, in one file that both languages read. Load terrain and far buildings in parts. |
| **A tilted grid.** | Treats map north as true north. In Washington the difference is 0.02 degrees. | In the State Plane projection (EPSG:32148) the difference at Pike Place is 1.1 degrees. Correct for it when we read and write headings. |
| **Steep hills.** The City lists Lower Pike Street at 17% and Virginia Street at 16%. | Has real terrain from LiDAR and does not assume flat ground. Near the player it uses 1 m heights and builds walls where the ground jumps. Farther away it uses a smoothed 4 m grid. Bikes slow down on hills. | Reuse this. New: buildings with doors on different levels. Test cars, buses and walkers on 17%. |
| **Water and tides.** Between mean lower low and mean higher high water there are [3.46 m](https://tidesandcurrents.noaa.gov/datums.html?id=9447130). | Gives each body of water one fixed level. | Start the same way. Add tides later. Piers and the seawall need their own shapes. |
| **Ferries.** | Runs trains and buses on one clock, and lets players ride them. Its boats, a water taxi among them, are scenery. | Reuse the clock and the ride system. New: ships, docks, ramps, and a far view of the bay. |
| **Monorail.** | Runs trains on tracks, mostly built for Metro. | Reuse the train movement. New: the raised beam, the columns and two stations. |
| **Bridges that open.** The City lists [seven for vehicles](https://www.seattle.gov/transportation/projects-and-programs/programs/bridges-stairs-and-other-structures/bridges). | Handles a road above a road, with fixed decks. | New: moving decks, stopped traffic and barriers. None is in the three areas below, so this can wait. |
| **Link stations.** | Has underground stations, and WMATA publishes their levels and walkways. | The Link file has no levels or walkways. We need measured plans or visits. **Guess:** this is the slowest part of the transit work. |
| **Stairs.** 640 records in the City layer. | Cuts stair areas into steps when the terrain climbs. | Seattle gives lines with a width and a step count. Build the areas from those, then reuse the method. |

## Which code to start from

"Files" counts `.ts` and `.tsx` against `.js` and `.mjs` on 29 December 2026.

| Start | Language and files | What it gives | What it costs |
|---|---|---|---|
| [Open DC](https://github.com/gregmiller00/open-dc) (MIT) | JavaScript, 0 against 332. Python pipeline | A walkable downtown with LiDAR terrain, decks above roads, stations, timed trains and buses, and rides | Dense code: about a third of the lines in its core and modules are longer than 200 characters. Washington's limits, coordinates and data fields must come out. Every file needs types |
| [Open Cambridge](https://github.com/burhanazeem/open-cambridge) (MIT), or [OpenMedford](https://github.com/natea/OpenMedford) (MIT) with [city profiles](https://github.com/burhanazeem/open-cambridge/issues/253) | JavaScript, 0 against 1,376 and 874. Python pipeline | Careful records of where each fact comes from. Profiles hold a city's origin, sources and dates in one file | Large, with many Cambridge studies we do not need. Works in feet. The profile guide says the Walk still accepts Cambridge only |
| [Open Town](https://github.com/goldcaddy77/open-town) (MIT) | TypeScript for new parts, 154 against 1,014. The drawing code from Open Cambridge is still JavaScript | Made for any town. Strict separation of code and data. Marks each value as measured, recorded or estimated | First published on 27 December 2026. Needs a PostGIS database. Aimed at streets of houses. Its architecture document describes no transit |
| [Annamo](https://github.com/theletterf/annamo) (MIT) | JavaScript, 1 against 613. Python tools | An engine that already runs Barcelona and Rome, with metro, trams, buses and a guide for new cities | Its own look and game style. Takes no pull requests from forks. TypeScript is a trial there. Some photos are CC BY-SA, and its voice recordings may not be reused |
| New code | TypeScript from the first line | Full freedom | We would solve terrain, streaming, walking and transit again |

### Proposal: Open DC, converted file by file

**Main reason:** Seattle's hard parts are hills, stacked streets, stations and timed rides. Open DC already has working code for them.

How it works:

- Copy no JavaScript into this repository. Bring in one file at a time, rewrite it in readable TypeScript, add types and test it.
- Bring in only what the next step needs. Leave out Washington's landmarks, data and signs.
- Take two ideas from the others: one profile file per city, from OpenMedford, and no city facts in shared code, from Annamo.
- Keep the copyright and licence notice of every project we copy code from, in a `THIRD_PARTY_NOTICES.txt`. Name the source file and commit in the commit message. The same rule applies to Open Cambridge.

What must change for Seattle: the origin, the projection and the map limits, heading correction, the download scripts, streets and sidewalks built from lines, building heights from LiDAR, piers, and every data field name.

**What would change this proposal:** if the first two files take far longer to convert than to write new, write new code and use Open DC as a reference.

## Which area first

We used three boxes of 0.5 to 0.7 square kilometres. Heights come from an even grid of 81 points in USGS 3DEP. Counts come from the City layers and include retired records.

| | Pike Place Market and waterfront | Seattle Center | Pioneer Square |
|---|---|---|---|
| Box | -122.3465, 47.6045 to -122.3365, 47.6120 | -122.3570, 47.6180 to -122.3460, 47.6255 | -122.3375, 47.5975 to -122.3285, 47.6045 |
| Size | 0.77 by 0.82 km | 0.84 by 0.82 km | 0.69 by 0.77 km |
| Recognisable (our view) | Market sign, piers, Great Wheel | Space Needle, monorail, Climate Pledge Arena | Smith Tower, brick fronts, King Street Station |
| Building outlines | 96 | 205 | 100 |
| Street trees | 1,315 | 2,177 | 975 |
| Stairway records | 16 | 0 | 4 |
| Ground height | 0 to 50 m | 19 to 47 m | 0 to 56 m, but flat in the west |
| Steepest street in the City layer | 17% | 15% | 17% |
| Data problem | The waterfront was rebuilt after the survey. The Market has many levels | Few streets, and large single buildings that each need a model | Areaways and old fronts need local knowledge |

### Proposal: Pike Place Market and the waterfront

**Main reason:** it puts hills, stairs and water in one small walk that people know at once. If the method works here, it can work in the rest of Seattle.

Start with the blocks between Pike Street, Virginia Street, 1st Avenue and Western Avenue. Add the waterfront next, because its new parts need the 2025 photo or measurements on site. Pioneer Square is the safer choice if Matt wants an easier start.

## Travel between cities

Open Seattle follows the [Open City Travel guidelines](https://github.com/mjspeck/open-city-travel/blob/main/TRAVEL.md).

Every link to a spot uses latitude, longitude and compass direction:

`#at=47.6097,-122.3425,90`

Latitude and longitude come first, in degrees. The heading is in degrees, with 0 north and 90 east, and may be left out for north. More fields may follow after `&`, such as `&from=charlottesville`. `src/geo.ts` reads and writes this form.

**Arriving.** A spot where nobody can stand, such as inside a building or in the bay, puts the visitor nearby on a safe spot, facing the heading. A spot outside the map opens the normal start and says so. If `from` names a city on our list, the start screen and the Travel panel link back to it. We record nothing about where visitors come from.

**Leaving.** Seattle has no airport or station on its map yet, so the Travel button opens a menu of flights. There are no trains. Each city's link goes to its airport if it has one, or else to any arrival place.

**The list.** `city/cities.json` is our own copy of the list, built into the page, so the page loads nothing from other sites. `npm run cities` refreshes it. It keeps the old copy if it does not know the list's version, and leaves out a city whose site does not answer.

## First steps

1. **Ground.** Add the Python setup and the city profile. Turn USGS 3DEP into terrain for the first blocks. *You see:* the bare slope from 1st Avenue to Western Avenue in the browser.
2. **Walk and share.** Add walking and `#at=` links with heading correction. *You see:* a link that opens on Pike Place and faces the right way.
3. **Blocks.** Add the building outlines with heights from the point cloud. *You see:* plain blocks at the right height, with their feet on the hill.
4. **Streets and stairs.** Build streets, sidewalks and stairs from the City's lines. Correct them against the 2025 photo. *You see:* a walk down the stairs to Western Avenue without a gap.
5. **One real place.** Model the Market sign and its corner from measurements and our own photos. *You see:* the first picture that anyone from Seattle recognises.

## Checks and deploy

Every pull request runs the TypeScript typecheck, lint and tests, and checks its commits and title. Open DC also checks Python, builds the page and deploys it. Each of those jobs arrives with the first thing it can check.

| Job | Arrives with | What it does |
|---|---|---|
| Python lint and tests | [#2](https://github.com/mjspeck/open-seattle/issues/2), the first pipeline step | `ruff check` and `python -m unittest` |
| Build and size check | [#2](https://github.com/mjspeck/open-seattle/issues/2), the first page | Build the page into `dist/`, and fail at 950 MB or more (GitHub Pages allows 1 GB) |
| Deploy to GitHub Pages | [#15](https://github.com/mjspeck/open-seattle/issues/15) | A `pages.yml` that runs CI on `main`, then deploys the build. It does nothing until Matt turns Pages on |

## Still to confirm

- Whether Sound Transit's "no changes" rule allows a converted timetable.
- The terms of the ferry file, the monorail file, the DNR lidar files for King County and the 2025 aerial photo.
- Whether the single City layers outside transport, such as Building Outlines 2023, are under the PDDL too. The City's general terms allow use and sharing.
- Why the City's layer of existing bike lanes is empty.
- How complete OpenStreetMap is around the Market.
- How well Open DC's walkers and cars cope with a 17% street. We read the code but did not run it.
