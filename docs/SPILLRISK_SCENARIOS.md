# Oil spill scenarios: prebaked version (2026-11-05)

Replaces the click-anywhere run service (`docs/SPILLRISK_PHASE2_PLAN.md`, parked). Josh asked for 10 fixed points along
the tanker routes, prebaked, with an hour-by-hour player and the habitats, species and protected areas each spill reaches.

## What is baked

- **Points** (`scripts/spillrisk/points.json`, approved by Josh 2026-11-05, v3). Each point sits on the busiest cell
  (0.02°) of its stretch of route in 2025 large-tanker AIS traffic. The traffic is MarineCadastre.gov data from the
  /ships archive (salish-v6 points), counting tankers 150 m and longer moving faster than 4 knots.
  - Four San Juan Islands points: Haro Strait, Boundary Pass, south of Lopez Island, Rosario Strait.
  - Three town points: Port Angeles, Guemes Channel (Anacortes), and off Lummi Island (the nearest tanker lane to Bellingham).
  - Three spread out: Strait of Juan de Fuca west entrance, Burrard Inlet entrance, Admiralty Inlet.
  - Map: `docs/spillrisk-points-proposal.png`.
- **Weather windows.** These are real past 72-hour periods, chosen from NOAA NDBC buoy 46088 (New Dungeness) 2025 hourly wind
  (`data/spillrisk/wind/46088h2025.txt`):
  - `winter-storm`, 2025-12-17 08z: the windiest 72 h of the 2025 winter months, mean 8.7 m/s, vector-mean from 230°.
  - `summer`, 2025-08-03 07z: the 72 h whose mean equals the summer (Jun–Aug) median, 5.1 m/s, from 224°.
  - Water temperature for each run is the buoy's mean WTMP over the window: 9.6 °C (winter) and 11.6 °C (summer).
- **Forcing.** SSCOFS nowcasts from the NOAA OFS archive on AWS (`noaa-nos-ofs-pds`, Nov 2024 onward). Each cycle tCCz
  holds n000–n005, which are valid times CC−6 h to CC−1 h. The window is stitched hour by hour and read by HTTP byte range,
  so only the surface layer is fetched: about 15 MB per hour, 73 hours, about 6 minutes per window
  (`fetch_sscofs.py archive`). The source time values are float32, so they are snapped to the whole hour.
- **Runs** (`bake_scenarios.py`). 10 PyGNOME 1.1.23 members per scenario, 1,000 particles each, 15-minute steps, a 1-hour
  release, 72 h. The oil is ADIOS AD00020 Alaska North Slope. Weathering covers evaporation, natural dispersion and
  emulsification. The land is the OSM v6 coastline.
  - Member 0 is unperturbed. Members 1–9 use wind ×N(1, 0.2), +N(0°, 15°) and current ×U(0.85, 1.15), with fixed
    RNG 42. These perturbations are our choice, not a published scheme.
- **Volume** (per point, `points.json` "volume" → `VOLUMES` in `bake_scenarios.py`; Josh 2026-11-06):
  - Odd-numbered points (1, 3, 5, 7, 9): **2,500 bbl**, the federal "maximum most probable discharge" for a tanker
    carrying 25,000 bbl or more (33 CFR 155.1020).
  - Even-numbered points (2, 4, 6, 8, 10): **257,000 bbl**, the Exxon Valdez spill (Exxon Valdez Oil Spill Trustee
    Council), which was also Alaska North Slope crude.
  - PyGNOME's particle movement does not depend on volume: a test at Rosario (winter, run 1) gave identical positions at
    2,500 and 258,000 bbl at every hour. Volume changes the mass balance (e.g. hour 6: 22% evaporated at 258,000 bbl vs
    35% at 2,500) and the barrels involved. The page shows barrels for that reason.
  - Earlier runs are kept: `data/spillrisk/scenarios-2500bbl-even/` (even points at 2,500 bbl) and
    `data/spillrisk/scenarios-test1000bbl/` (first test bake). A rerun re-runs only members whose stored volume differs.
- **Impacts** (`prep_impacts.py` → `data/spillrisk/impact/index.json`). Each feature is mapped to the cells it touches on the
  ~550 m scenario grid: cell centers inside the feature, plus the outline sampled every ~150 m. A feature counts as reached
  at the first hour any member has oil, floating or ashore, in one of its cells. It counts as "likely" when 7 or more of the
  10 members do. The layers:
  - Friends habitat (`public/permits-data/friends-habitat.geojson`): kelp, eelgrass edge, herring, documented and potential
    forage-fish beaches. San Juan County only. The Friends logo is shown with this group.
  - ESA critical habitat: FWS from `crithab.gpkg` (clipped with ogr2ogr) and NOAA Fisheries from `raw/nmfs/*.geojson`. U.S. only.
  - PAD-US 4.1 (`padus-nowrap.fgb`), without BOEM outer-continental-shelf blocks (Des_Tp OCS). U.S. only.
  - Not yet covered: British Columbia critical habitat and protected areas, the Friends "Priority Shorelines for Fish" layer
    (its tiers live in JS), and species-of-concern occurrences.

## Outputs

`public/spillrisk-data/` (gitignored, served by Vite locally; Blob when published):
- `scenarios.json`: points, windows, oil, volume, list of scenarios.
- `<point>--<window>.json`, where the oil goes. It holds the start time (UTC) and, per hour:
  - cells (~550 m) with floating oil and in how many runs, packed (`pack_cells`)
- its `coast`: every ~140 m square (`FINE` = 4) any run puts oil ashore in, with the hour each run first did. Cumulative.
- `<point>--<window>--<volume>.json`: oil budget as shares (floating, evaporated, dispersed, ashore, off map; middle of
  the ten runs, scaled to add up to the spill), `ashore_most` (most oil ashore at once so far: middle, lowest, highest), and
  `coast_bbl`: barrels ashore per ~550 m cell, middle/lowest/highest of the runs.

  It also holds the shore-contact range and the impact groups, each with every reached feature's first hour (sorted, so
  the page counts by hour).

## Pacific Link route (2026-12-26; live 2026-12-27)

Lovel's request: the accident sites of the Trans Mountain filing at 271,600 bbl; Josh added a full tanker (2.2 million bbl).
These points sit beside the ten, as their own set (`"set": "pacific-link"` in `points.json`, settings in `SETS`).

- **Sites** (Vol. 8A, Table 5.2.2, PDF page 9): D 48.94303, -123.21739; E 48.6850, -123.2930; G 48.25257, -123.52687;
  H 48.49401, -124.99440. Lovel (reply 2026-12-27): C at Roberts Bank, skip F (Brotchie).
  C is 49.012, -123.20, the planned Pacific Link dock as drawn on the map (our estimate; ~64 m of water). The table prints no position
  for C; its Figure 5.5.2 (PDF page 94) marks one in the shipping lanes near 49.051, -123.393, 17 km west of the port; Josh chose the port.
  The Superport's own published point (49.0194, -123.1606) is on the pier, on land in the model.
- **Volumes:** `response` 271,600 bbl (Alberta's assumed 40,000 t *marine* response capacity, quoted on the page, PDF page 10, at 926.3 kg/m3) and `vlcc` 2,200,000 bbl
  (top of Alberta's 1.9-2.2 million bbl). The Trans Mountain filing (Vol. 8A, 5.2.3) calls the total loss of a tanker's
  cargo "not a credible event" for its risk assessment; ours is the U.S. worst case discharge (33 CFR 155.1020).
- **Settings:** Cold Lake Blend dilbit (AD02070); 25% released in hour 1 and 75% over the next 12 h (Vol. 8C, TR 8C-12,
  estimated there for 16,500 m3); 5,000 particles; 15 days, winter (from 2025-12-17) and summer (from 2025-08-03).
- **Volume does not move the particles** (checked: positions and status identical in all ten Arachne runs), so runs 2-10 are
  run once per site and season, and run 1 once per volume.
- **Limits:** the model has no limit on how much oil a shore holds: the full tanker puts about 264,000 bbl in one cell at
  hour 24, so the real spill would spread to more shore. Oil west of 126.2 W leaves the model area (matters for H).
- **Currents:** the env's netCDF4 stopped opening S3 URLs (2026-12-25), so hours are fetched with `fetch_sscofs_h5.py`,
  then assembled by `fetch_sscofs.py`.

## Oil ashore is cumulative (Josh, 2026-12-26)

- **On the map:** crimson (`shoreColors.js`) = oil has come ashore there in any run by that hour, and it never goes away. The
  shade is the barrels in its ~550 m spot (middle of the ten runs): <10, 10+, 100+, 1,000+, 10,000+, the same scale for every
  spill (Josh, 2026-12-26: replaced the barrel circles, which hid the shore). How many runs reached it is in the mouseover.
  Rust = floating oil only, the same color on the map, the icon, the bar and the charts; `OIL_STEPS` sets how solid each chance is (`shoreColors.js`).
- **Barrels per spot:** the most each run has had ashore in the cell so far, then the middle, lowest and highest of the ten.
  Never add spots together: the model floats beached oil off again (1-hour half-life) and lands it elsewhere, so the same
  barrels can count in two spots. Runs 2-10 exist at one volume; their shares are applied to the other (run 1 at both volumes
  differs by 0.5% typically, 3% at most, in two scenarios tested).
- **No single run is shown** (Josh, 2026-12-26: run 1's dots and figures removed). The panel's "most barrels ashore at once so far"
  is each run's running maximum, then middle/lowest/highest; it never falls. The budget bar is the hour's state, so its share
  ashore can fall. Borrowing runs 2-10 from the other volume moves these shares by 2 points at most (Arachne winter).
- **Tested and not used:** turning refloating off (`refloat_halflife=-1`). Arachne winter run 1, day 15: 219 cells oiled instead of
  2,165, San Juan County shoreline 24 mi instead of 218, 85% of the oil ashore instead of 43%.
- **Square size:** ashore is drawn at ~140 m because the runs still agree there (7+ runs in 51% of squares, 57% at 550 m, Arachne
  winter). Floating oil stays at ~550 m: the current model's own spacing is about 150-600 m around the islands, and smaller
  squares mostly show single particles. Miles and acres are still counted per ~550 m cell.

## What is reached, in miles and acres

`prep_shoreline.py` measures Friends' /shoreline layers per grid cell (totals match the layers' own lengths and acres);
`bake_scenarios.py` adds up the cells each run has reached by each hour and stores the middle, lowest and highest of the ten.

- In water (kelp, eelgrass edge, herring grounds): oil floating or ashore in the cell counts.
- On shore (spawning beaches, highest-priority fish shoreline, shoreline types): only oil that came ashore in the cell counts.
- The whole length or area inside a ~550 m cell counts once one particle is there, and stays counted.
- Same at both volumes. "Reached" is exposure, not damage.
- **Three regions, never added together** (surveyed differently): San Juan County (Friends), the rest of Washington, and
  southern B.C. (Josh 2026-12-26, "core B.C. set" and "core Washington set").
- **Washington layers** (`fetch_wa.py` -> `data/spillrisk/wa/raw/`, ~20 s; north of 47 N, San Juan County cut out along its
  Census boundary; no usage limits stated by either agency):
  - Beach Strategies and WDFW's smelt and sand lance beaches are drawn on the ShoreZone line, so all shoreline is measured
    along that one line (2,266 mi). Repeat surveys of a beach count once: 5,734 mi of smelt records are about 750 mi of beach.
  - Types: Beach Strategies Phase 2 (2023) for Puget Sound and the Strait; its codes were checked against Friends' types where
    both cover San Juan County. The outer coast (218 mi) has only ShoreZone types (1994-2000), so it is its own section.
  - Eelgrass: ShoreZone units marked patchy or continuous, in miles. DNR's newer eelgrass areas cover sampled sites only.
  - Kelp: DNR five most recent survey years; polygons with kelp in none of the five are left out. Outer coast, Strait and three
    aquatic reserves only.
  - Spawning: WDFW's live service (surveys through December 2025); its ArcGIS Online copy stopped in 2019.
  - Left out: priority salmon shoreline (no match found), potential spawning beaches.
- **B.C. layers** (`fetch_bc.py` -> `data/spillrisk/bc/raw/`, all Open Government Licence - British Columbia, south of 49.61 N):
  - ShoreZone shore units: each line repeats once per across-shore component, so it is counted once. Lines typed "- NONE -"
    (ID 00/00/0000/00, 395 mi) are left out: they outline unsurveyed land, San Juan Island included.
  - ShoreZone biobands: a unit counts as eelgrass shoreline when ZOS is recorded (continuous or patchy).
  - CRIMS kelp beds (undated) and herring spawn lines (mostly 1937-1986). DFO's newer herring index is points with no
    shoreline extent, and its server was down on 2026-12-26.
  - Islands Trust eelgrass 2012-2014: beds are drawn as strips ~9 m wide along a GPS line, so they are measured in miles.
  - Left out: forage-fish beaches (Gulf Islands model states no terms; egg surveys are rights-restricted).
- The Tribes and First Nations statement under the numbers is Lovel's wording: do not edit it.

## Files and publishing

Page files are in `public/spillrisk-data/v2/`: `<point>--<window>.json` (paths, impacts) and `<point>--<window>--<volume>.json`
(barrels); format in `src/spillrisk/scenarioData.js`. To go live, in this order, when Josh says so:
1. `node --env-file=.env.local scripts/spillrisk/upload.mjs 20261226` (`--check` lists the files without uploading)
2. push the code (`DATA_STAMP` is `20261227`; the new page cannot read the 20261106 files, and the old page keeps using them)

## Page

`src/spillrisk/SpillriskApp.jsx`, route `/spillrisk`, LIVE on earthatlas.org since 2026-11-07 (7003c5c). Production reads
Blob `spillrisk/<DATA_STAMP>/` (uploaded with `scripts/spillrisk/upload.mjs`); `vercel.json` rewrite, route HTML and
sitemap are wired. Response-time milestones on the time bar come from `src/spillrisk/responseTimes.js`, which uses only the primary-sourced
rows of `docs/SPILLRISK_RESPONSE_TIMES.md`. Results by scenario: `docs/spillrisk-scenarios-summary.md`.

## Wording (2026-12-26)

Everything a visitor reads, except citations and Lovel's statement, must be self-evident at a sixth-grade level. Baked files keep technical names; `src/spillrisk/plainWords.js` swaps in the plain ones when `scenarios.json` loads. House words: "best estimate" (middle of the ten runs), "could be X to Y" (lowest to highest run), "test" (a run), "oil on shore". Show the miles, acres or barrels next to a percentage wherever we have them.

Ecosystem areas are the exception: they carry Friends' names as on `/shoreline` (`NAMES` in `plainWords.js`), with the plain meaning on hover (`WHAT`).

**Regions:** San Juan County, Washington State, B.C., always in that order. Washington State includes the county: `prep_shoreline.py` adds Friends' county cells to the state layers (cut at the county line), so the sum is made run by run. Never add the county to Washington. A best estimate of zero shows "could be up to X" when any run reaches it (`couldBe` in `scenarioData.js`).

**Oil links** go to NOAA's GitHub copy of the ADIOS record; adios.orr.noaa.gov is slow and returns 504s.

**Orca habitat and protected areas** (`fetch_protected.py`, then `prep_protected.py` → `impact/protected.json`, counted by the bake like the other layers): Southern Resident killer whale critical habitat (NOAA; DFO in B.C.) in acres; shoreline within 30 m of protected land in miles (PAD-US GAP 1–3; B.C. parks, reserves, wildlife areas, national parks); PAD-US marine protected areas in acres, U.S. only. The San Juan Islands National Monument is dropped from the shoreline count because PAD-US draws it as one outline around the whole county (its parcels are in as BLM land). The San Juan County/Cypress Island Marine Biological Preserve covers most county water.

**Amounts lead, percentages come second** everywhere (Josh 2026-12-26). Acres of 100,000 or more are rounded to the thousand.

## A place you love (`src/spillrisk/placePicker.js`)
Search, or press the panel button and click the map. The card counts only shore squares inside the circle (½, 2 or 5 miles): the middle of the ten tests' first arrival, the soonest arrival, how many tests ever land there, and barrels at the single hardest-hit spot (never a sum, since oil refloats). It needs `coast.runs` from `bake_scenarios.py`: which test each arrival hour in `coast.first` belongs to. URL: `at`, `on`, `r`, `pn`.

Designs 4 and 5 (`impactDesigns/Dashboards.jsx`) are number-first dashboards on the right: Scoreboard and One big number. The Scoreboard sizes itself to the window (`.fit`, unit `--u`) and needs no scrolling in windows 620 px or taller. In design 1, orca habitat is drawn as water; the two orcas never change color, so they cannot be read as a count of oiled whales.

Floating squares only 1 of the 10 tests reached at an hour are hidden by default (Josh 2026-12-26; by the second week they were most of the floating squares). The checkbox under "Oil in the water", or `ones=1` in the URL, brings them back. Display only: miles, acres and oil on shore still count every test.

The left panel folds to an icon bar exactly as on /inmotion and /ships: `src/components/panel/DockedPanel.jsx`, the shared version for any site that still has the old panel (Josh 2026-12-26). It reports its right edge as `--nav-edge`, and the time bar and designs start there.

In windows under 1100 px wide or 700 px tall (800 for design 1), and on phones, designs 1, 4 and 5 shrink to icon, one word and number (`.mini*`, Josh 2026-12-27); a tap opens the full details, with sources and the Tribes and First Nations statement.

Small versions disclose in steps: sparse (icon, word, number) → **More** (share, bar, the Tribes and First Nations statement; the panel only grows taller) → tap a habitat for full details. The time bar is `dense`; the map credits sit on the bottom edge of the screen.

Units on the page: kelp and herring in acres; orca habitat and marine protected areas in square miles (`sqmi`; the baked files hold acres and `num()` divides by 640); shores in miles. B.C. herring is miles of shore, and the page says so.

**Tanker routes on the map:** drawn from official ship lanes since 2026-12-28; see the lanes section below. Planned terminal and dock are magenta warning signs; the dock's position is our guess. The Canada–U.S. border is faded and named so it does not read as the ships' path. The lettered spill sites have their own "Spill sites" button (`sites=0/1` in the link).
**Place picker:** a pill at the top of the map, always there. **Designs 4 and 5** have two groups, "Shoreline and water" and "On land"; the second has no numbers until Josh approves the distance bands in `docs/SPILLRISK_LAND_IMPACTS.md`.

Planned site shapes (zoom 11+): `scripts/spillrisk/build_planned_site.py` -> `src/spillrisk/plannedSite.json`, magenta, from Figures 2.2 and 2.3 of Alberta's submission. Sizes come from the drawings; positions are our estimate (dock at the edge of the bank beyond the planned Terminal 2; tank site angle assumed).

No calendar dates on the page (Josh 2026-12-27): time is hours and days since the spill. The real dates of the wind and currents are only in the spill's (i).

The page opens on Arachne Reef, Pacific Link route (Josh 2026-12-27). Links always carry `p`; an older link with a view or hour but no `p` still means Haro Strait.

The tanker route is an outlined lane (bright yellow edges, almost clear middle, edges over the oil), not a filled band: filled yellow over dark water matched the mustard land zones (Josh 2026-12-27).
The route and the docks and terminals turn on and off separately (two lights under the route buttons, two icon-bar buttons; `route=lane`, `route=docks` or `route=0` in the URL). A lit route button turns both off; spill dots show while either is on.
Bold dots mark the inland edge of both land zones (`landEdges.js`: traced from the zones' picture for the hour shown; `landMask.png` tells land from water so the shore gets no dots; amber near and pale amber far on dark maps, two browns on pale ones).
Oil on shore always leads with the best estimate; the range, test count and earliest hour follow in very small text (`.fine`, `.stats small`).

## Later version: cleanup resources (Josh 2026-12-27; nothing built)
Washington Ecology "Spills Maps": https://gis.ecology.wa.gov/portal/apps/experiencebuilder/experience/?id=591270509d254f189fb63d4c2d0af340&page=Page&views=GRPs
Marked public; open service https://gis.ecology.wa.gov/serverext/rest/services/SPPR/Spills_map_series/MapServer (layer ids; statewide counts 2026-12-27):
101 planned booms 2,149 · 105 response strategies 2,051 · 103 staging areas 274 · 102 boat launches 281 · 104 notification strategies 194 · 134 response equipment 10,214 records · 137 emergency tug call-outs 88 · 140 potential spill origins 300 · 106/141 GRP sectors/plans · 130 reported spills to water 4,929 · 126 pipelines · 132 regulated facilities. Washington only, no B.C. Never show contact names/phones.

## One card for any spot, and gallons (Josh 2026-12-27)
- `src/spillrisk/placeCard.js` replaces the property popup and the "place you love" popup. One click on the map (home, beach, island) or a search opens it; the pin drags; up close it finds the lot under the pin. No pick mode, no radius buttons: it uses the closest band with oil (`nearestOil`); a searched area keeps its own radius.
- Countdown until oil lands, then how long it has been there. Sources sit behind (i) buttons. No oil = a calm blue-gray card.
- It opens on the impacts (big numbers); "Show distances" flips it to a chart of how far inland each harm reached in past spills. Josh chose these two; the People design is gone.
- The page shows U.S. gallons (files stay in barrels, `GALLONS = 42`). Shore color steps are now 500 / 5,000 / 50,000 / 500,000 gallons. Barrels remain only in the (i) and sources, next to the gallons, because the rules and submissions use them.

Pointing at a lot shows the card in small: address, countdown, evacuation strip and one number per impact (`lotTip` in placeCard.js), in the card's red. The shared hover readout (src/lib/mapHoverTip.js) now hides on a click.

Every time on the page uses one format (`src/spillrisk/elapsed.js`): hours up to two days, then days and hours, always "after the spill." The mouseover and card say where we are in the spill first, then when oil lands.

## Shore and water tab, current map, ruler (Josh 2026-12-27)
- `scripts/spillrisk/bake_nearby.py` (about 50 s for all 28; run it again after `bake_scenarios.py`, which rewrites `scenarios.json` without its `nearby` list) writes `nearby.json`, `lots-sjc.json`, `land.json`, and per scenario `--water.json` and `--land.json`. `upload.mjs` sends every file in `scenarios.json`'s `nearby` list. Publishing needs a new data stamp.
- `nearby.js` counts any area from ~550 m squares: `tally` (water and shore), `tallyLand` (0.7 and 2.6 miles). Zoomed far in, a square on the edge of the view is in or out as a whole.
- Place card tab "Shore and water" (`NearTab.jsx`): habitat within 1 mile (2.6 if oil reaches nothing in 1), what past spills did to it with a source, and what we hold on the lot. No owner names. Josh turned down a 300 m version. Say the distance in full: "6.4 miles of shoreline within 2.6 miles of this property".
- "Current map" is the first place in the right-hand box (`impactDesigns/mapView.js`): region `map`, recounted after each move. Herring is acres in Washington and miles of shore in B.C., never added: Washington's when any is in view.
- Ruler under the layers button: `components/MeasureControl.jsx` over `lib/measureTool.js` (from /fire). The page's clicks and mouseovers wait while it is on. `ml=` in the link keeps the line.

Opening a habitat (right-hand box, or "Show on map" in the place card) lights up its shapes on the map in mint: `src/spillrisk/habitatShapes.js`, tiles from `scripts/spillrisk/build_habitat_shapes.py <version>` (30 s; run after the habitat inputs change). The script runs prep_shoreline.py's and prep_protected.py's own rules, so what lights up is what is counted. **Before publishing:** upload `national/salish-habitats/2026-12-27/tiles.pmtiles` to Blob (5.6 MB). On-land items (homes, parks, roads) do not light up yet.

Land items light up too (Josh 2026-12-27): in "On land" (designs 4 and 5), click a name. Same script and `habitatShapes.js`; homes, property values and roads are in their own tile file, `salish-land`. B.C. homes are known by neighborhood only, so they are never drawn. Filled shapes are striped, because a flat tint over open water (orca habitat) looked like water. The 9 sq mi sliver between the U.S. and Canadian orca maps is closed for drawing only; counts are unchanged.

## Both tanker routes = the official ship lanes (Lovel, 2026-12-28)
`scripts/spillrisk/build_lanes.py` → `src/spillrisk/lanes.json` (`pacific-link` and `today`). Replaces `build_routes.py` and its drawn arrows.
- **Shapes:** NOAA Office of Coast Survey, InPort 39986, from its live service (MapServer and FeatureServer hold the same 94 shapes here; corners match 33 CFR 167.1301-1332). Its zip is a 2020 copy that lacks the lanes off Victoria and in the Strait of Georgia past 48.97 N. The last lanes into Burrard Inlet come from the Canadian Hydrographic Service (Open Government Licence - Canada).
- **Directions:** 33 CFR 167, checked against Canada's bearings. NOAA joins some neighboring lanes into one shape (the west-end "Outbound" one holds an eastbound lane), so the script splits them.
- **One shared lane:** Haro Strait, Boundary Pass, Rosario Strait.
- **Dotted lines = our estimate** where there is no lane, following the Coast Guard's VTS Puget Sound User's Manual (2024): center of a precautionary area to port, except "RB"; at least 0.3 nm off Turn Point. Precautionary areas are not drawn (Turn Point's runs to the Stuart Island shore, and read as a lane).
- The border's name rides the basemap's own border line. The script prints anything close to land.

**Dotted lines against real tankers (Josh 2026-12-28).** 1,900 trips by ocean-going tankers, July–December 2025 (/ships track packs). Offsets are the middle ship's distance from our line. Close (under 0.35 km): the approach to Rosario, Rosario to Anacortes, Admiralty, Burrard Inlet, the Strait of Georgia. Turn Point: inbound within 0.1 km at first, 0.4 km at the south end; outbound ships run 0.5–0.7 km farther west, so one line hides two paths. South of Haro: 0.5 km in, up to 1 km out. Worst: 1–2.7 km south of Victoria/New Dungeness, about 2 km near Cherry Point, about 1.2 km off English Bay. Roberts Bank stretches can't be compared (no tankers go there yet). 501 of 504 Turn Point passes stayed 0.3 nautical miles off.
Then Josh had every dotted line moved to the middle of the trips (`centered()` in `build_lanes.py`, needs 8+ trips; run `build_tanker_tracks.py` first). The Roberts Bank stretches stay our guess. The offsets above are from before the move.
The same trips are a map layer, shown and hidden with the lanes by the Tanker route button (Josh 2026-12-28): `tankerTracks.js`, `tankerTracks.json`, `scripts/spillrisk/build_tanker_tracks.py`.
With Pacific Link picked, the layer shows only `tankerTracksPacificLink.json` (written by `build_lanes.py`): 507 trips that round Turn Point, shown only in the 3 km steps where the ship stayed on the route and went straight through (Josh: hide pilot stops, loops and strays), ended at 48.965 N, where it turns for the planned dock (Josh 2026-12-28).

## /paclink (Josh 2026-12-28)
The same page and code as /spillrisk, limited to the Pacific Link set: `<SpillriskApp only="pacific-link" />` in `src/main.jsx`. A fix to one is a fix to both. Its sources list is `PACLINK_SOURCES` in `spillriskSources.js`. A link naming one of today's spills opens the first Pacific Link spill instead.

## Can a Pacific Link spill reach Admiralty Inlet or Seattle? (test, 2026-12-30)
Asked by Lovel. PyGNOME, local runs only; scripts and results in `data/spillrisk/admiralty-test/` (gitignored). Map: `docs/spillrisk-admiralty-test.png`.
- **Existing December and August 2025 windows: no.** No run from a Pacific Link site passes Point No Point; at most 1.3% of particles pass Point Wilson. 528 more release point and start time combinations did no better. By buoy and shore wind (Nov 2024 - Oct 2026), December's window ranks in the 3rd percentile for pushing oil toward Seattle.
- **April 2025 window (from 2025-04-10 21z, the top-ranked): Admiralty Inlet, yes.** Release at 48.425, -123.205 (outbound lane, south end of Haro Strait) from 2025-04-11 00z, production settings, 141 h: oil passes Point Wilson in 8 of 10 runs, first after 48 h, about 73 h in most of the larger ones. Peak share inside at one time: 3% in the middle of the ten, 14% at most. Farthest south 48.04 N.
- **Seattle: not reached.** The model's surface water flows out over the Admiralty sill. Oil put in at Point No Point does reach Seattle (up to 12%, from 55 h), so the inlet is the barrier. Untested: runs past 6 days, other windows.
- The window and the start time were picked because they favor this outcome: it shows what can happen, not how likely it is.
- **The same spill run to 15 days** (from 2025-04-11 00z, 5,000 particles; `admiralty-test/15d/`, map `docs/spillrisk-admiralty-15d.png`): all 10 runs pass Point Wilson, first after 48 h, middle of the ten about 86 h. Peak share inside at one time: 5.6% in the middle, 0.1% to 14.5%. In the runs with more than a trace, 0.6% to 4.3% is still inside at day 14. Only 1 of 10 runs passes Point No Point, with 1 particle of 5,000, to 47.87 N; none reaches Edmonds or Seattle. Forcing for this window is complete on disk, so a page bake needs no new download.
- **NOAA's WebGNOME server cannot do the wide search** (checked 2026-12-30): its FAQ says it "is not designed for very large scale simulations" and sends big jobs to PyGNOME (https://gnome.orr.noaa.gov/doc/faq.html). Its built-in SSCOFS currents start about two weeks back; older periods must be uploaded (2.5 GB limit in its public config). It should fit one confirming run of a finished scenario.
- **On the page since 2026-12-30 (data stamp `20261230-1`):** site S is the May 29, 2026 spill: `pl-lime-kiln` (48.50, -123.205, about half a mile north of where the official outbound lane begins), window `may-15d` (from 2026-05-29 07z = midnight local), both volumes. It replaced the April one (`pl-haro-south`, `spring-15d`) the same day at Josh's choice; April's page files are in `data/spillrisk/backup-before-may29/april-data`. Its (i) says EarthAtlas picked the spot and the days, and that it shows what can happen, not what is likely. Water temperature comes from NOAA's 2026 monthly buoy files (`data/spillrisk/wind/46088h2026.txt`, May and June).

### Outside evidence on oil reaching Seattle (checked 2026-12-30)
- **Mueller et al. 2025, Marine Pollution Bulletin 221, 118410** (Part 2; full text read at https://repository.library.noaa.gov/view/noaa/73545): 10,000 MOHID runs (not GNOME), 7 days each, 2015–2018, Alaska North Slope crude, Bunker-C and diesel (no diluted bitumen). p. 7: surface currents across Admiralty Inlet move seaward, away from Puget Sound. p. 9: strong tidal mixing at the entrance "acts like a fluid barrier"; winds and slack-tide timing may overcome it. p. 8: ANS shoreline oiling is most likely in several areas that include Admiralty Inlet. Part 1 (118452) only builds the spill list.
- **Raincoast / Georgia Strait Alliance drift cards** (Friends was the U.S. partner), 2013 report: 1,644 cards, 458 found. Drop 9 (48.401, -123.184) is about 2 miles from our April test site (48.425, -123.205); 32 of 199 found, at Victoria, south and west Vancouver Island, the Olympic Peninsula and San Juan Island. Nearest finds to the inlet: Whidbey Island (East Point drop) and Protection Island (Second Narrows drop). None reported in Puget Sound. "Point No Point beach" in that report is the one on Vancouver Island (its Figure 10), not Kitsap. Later finds (2,200+) could not be read: the site's map server is broken.
- **PNNL**: its oil page covers a spill that started at Point Wells, inside Puget Sound. It is not evidence of oil coming in through Admiralty Inlet.
- **"NOAA's" sinking-oil report** is a 2021 draft by Tombolo Mapping Lab for the Orcas Island community foundation, hosted on NOAA's site. Our runs track surface oil only, so sinking oil is untested.

### Wide Seattle search (2026-12-30): 12 weather periods, 1,440 spills
- Screen: 6 route points x 20 starts (every 6 h) x 150 particles, 15-day forcing; periods picked from the top 4% of two years of wind for pushing oil toward Seattle. **None of the 1,440 reached Edmonds or Seattle**; 4 passed Point No Point (one particle each). Files: `data/spillrisk/seattle-search/`.
- Full tests of the two best (production settings, 10 runs, 5,000 particles, 354 h). "Peak" = most oil inside the inlet at one time.

| | April 11, 2025 | June 9, 2026 | **May 29, 2026** (on the page) |
|---|---|---|---|
| Release | 48.425, -123.205, 00z | 48.383, -123.30, 10z | 48.50, -123.205, 07z (midnight local) |
| Runs past Point Wilson | 10 of 10 | 10 of 10 | 10 of 10 |
| First arrival | 48-146 h | 57-108 h | 40-89 h |
| Peak, middle run (range) | 5.6% (0.1-14.5) | 7.4% (0.1-14.1) | **11.9% (0.1-21.2)** |
| Runs past Point No Point | 1 | 9 (up to 0.5%) | 8 (up to 0.08%) |
| Farthest south | 47.872 | 47.817 | **47.782** (one particle of 5,000, one run; Seattle's north edge is 47.734) |
- Map: `spillrisk-admiralty-may29-15d.png`. Conclusion: oil in Admiralty Inlet is supported; oil at Seattle is not.
