# How far inland does an oiled shore affect people and property? (research, 2026-12-27; nothing built)

Question from Josh: are oiled shores "uninhabitable"? Finding: evidence supports bands of past effects, not "uninhabitable".

| Source | What it measured | Distance |
|---|---|---|
| Hebei Spirit tanker spill, Korea 2007, ~10,900 t: burden of disease, BMJ Open 2013, PMC3780322 | Added illness by distance from the oiled coast. Male asthma 22.0% / 15.4% / 9.6% / 8.7%; female PTSD 34.6% / 7.1% / 3.1% / 3.2% | <1.1 km had ~60% of added illness; 1.1-4.2 km 22%; 4.2-23 km 6%; >23 km = reference |
| Tasman Spirit, Karachi 2003, 37,000 t, PMC1484477 | Mean symptom score (48 symptoms) weeks after | shoreline homes 14.5; 2 km 4.5; 20 km 3.8. Nothing measured between 0 and 2 km |
| Sea Empress, Wales 1996, PMC1756874 (abstract) | Headache OR 2.35, sore eyes 1.96, sore throat 1.70 | exposed coastal towns vs. unexposed; no distances |
| Prestige, Spain 2002, PMC2194772 (search summary only) | Coastal residents not worse physically | coast vs. inland towns |
| Kalamazoo dilbit, 2010, EPA on-scene coordinator report sec. 6.2.2 | Voluntary evacuation, ~61 homes, Jul 29 - Aug 18 2010; benzene triggers 200 / 60 ppb | mapped zone, no distance given; measured by us on Figure 94 (p. 155): it ended **0.51 miles** from the oiled creek and river, and 90% of it was within 0.3. Scale from three OpenStreetMap points (creek mouth, creek and A Drive North at I-69), all within 2 m |
| Kalamazoo buyout (news; 2010) | Enbridge offered to buy homes | within 200 ft of the river |
| Burrard Inlet dilbit model, Levelton for Metro Vancouver, 2015 (8,000-16,000 m3) | Benzene above the mild-effects level (PAC-1) over 7-42 km2; below it after 6 h | areas, not distances |
| BP spill and home prices, Cano-Urbina, Clapp & Willardsen 2019 (working paper Table 5) | ZIP codes on the surveyed coast -8.3%; widening the coast to 1 / 5 / 10 / 25 mi: -7.5 / -5.2 / -4.4 / -1.5% | significant 2010-2015, not clearly by 2016 |

Limits: people nearest the Korean oil also did the most cleanup work (122 days on average), illness was self-reported in a survey, there is no
before-spill health data, and the wind changed after 72 h. The price bands are cumulative (each includes the ones inside it). Different oils, sizes, coasts and housing markets.

## "On land" plan (Josh 2026-12-27; nothing built)
Count what sits within each band of shore with oil on it, per spill and hour: homes and property, park acres (Josh), infrastructure (Josh: roads, ferry landings, water systems...).
Word it "within 0.7 miles of oiled shore", never "impacted": the studies measured health and home prices, not parks or roads.

## Built 2026-12-27 (localhost)
Two columns: within 0.7 miles, and within 2.6 miles (the second includes the first; Josh 2026-12-27), of shore with oil on it. San Juan County only.
`fetch` inputs in `data/spillrisk/land/raw`, `prep_land.py` -> `land.json`; `bake_scenarios.py --land-only` redoes just these counts (about 70 s for all 28).
Say "near", never "harmed" or "uninhabitable".

## Tanker depth
A loaded VLCC draws about 21-23 m (69-75 ft), roughly 70% of its hull height. Puget Sound pilots' rule (3 ft or 10% of draft, whichever is more) makes that about 23-25 m of water.
Our seafloor layer along the middle of the Pacific Link route: 151-278 m. The danger is reefs beside the turns, not the depth of the channel.

Map: `prep_land_mask.py` + `land_bands()` write one small picture per scenario (`<id>--bands.png`, hour each ~100 m of land gets that close in half the tests); `landBands.js` colors it brownish mustard, strong then see-through (Josh picked it 2026-12-27 over reds, greens and violets: noxious, never natural). `propertyLayers.js` adds faint lots, buildings and house numbers from zoom 13 (San Juan County; tiles shared with /risks; `prep_addresses.py`). Never owner names.

## Land data for the rest of Washington and B.C. (checked 2026-12-27; the first options were ADDED the same day, see the end)
- Washington homes and value: state "Current Parcels" 2026 (geo.wa.gov, open data, free reuse): land value, building value, land-use code. Value fields work for Whatcom, Skagit, Island, Jefferson, Kitsap, Snohomish, King, Pierce; Clallam has 54,516 parcels there, and its own public layer also has values (Parcel_Published_Public). U.S. building data counts 49,398 residential buildings in Clallam.
- Washington parks: PAD-US, already here. Roads, water systems, fire stations: no statewide layer confirmed yet.
- B.C. homes: 2021 census blocks (4,709 in the test area, Statistics Canada Open Licence); the home counts per block come from StatCan's own file, not opened yet (its site refused the request).
- B.C. property value: BC Assessment per-property values are "Access Only". Only totals by town are open.
- B.C. parks (local, regional 1,593; provincial), ferry terminals (18): open licence. Roads: the Digital Road Atlas is "Access Only".

## Property card (2026-12-27, localhost)
Click a lot: `propertyEffects.js` lists what past spills did to homes that close to oiled shore, each with its source link, by the spot clicked: within 0.1 mile (Karachi symptoms),
0.5 miles (Kalamazoo voluntary evacuation, PDF p. 154-155), 0.7 miles (Korea asthma, PTSD; BP home prices, 1-mile column -7.5%), 2.6 miles (Korea area 2; BP 5-mile column -5.2%).
Every effect leads with its distance from the oil. Dollar figure = that percent of the county's assessed land + building value. Only lots the county lists as homes get the effects. Past spills, never a forecast for one home. Figures re-read in the papers this day.
Not shown, no study found that fits a single property: well water, crops, insurance, permanent loss of use.

## Washington State and B.C. rows (2026-12-27, localhost)
`fetch_land_wa.py` (state parcels in 0.1-degree boxes near oiled shore, 289,367 rows), `fetch_land_bc.py areas|homes|roads|places`, then `prep_land_more.py wa|bc` -> `land-wa.json`, `land-bc.json`; `bake_scenarios.py --land-only`.
Washington includes the county (its rows are the county's own items plus the rest of the state): never add tabs. Homes there = parcels; B.C. = dwellings (apartments counted), so do not compare them.
B.C. homes: 2021 census by dissemination area, spread along local roads. No B.C. property value (not open). Statewide roads, water systems and fire stations not added.
StatCan's website refuses scripts (403); its census API (api.statcan.gc.ca, DF_DA, characteristic 4) works in batches of 100, slowly.

Clickable lots outside San Juan County: `src/spillrisk/waLots.js` reads the state parcel service live, zoom 15+, same card as the county's. No building outlines there. /spillrisk has no Content-Security-Policy; if one is added, allow services.arcgis.com.

## More Washington services (tested, then ALL ADDED 2026-12-27). Counts are for a box around the U.S. Salish Sea and the Strait, 47.6-49.01 N, San Juan County included
- Water systems: Dept. of Health `Drinking_Water_Systems/FeatureServer/0`, 4,756 points, updated daily, locations approximate (from sources and service areas). Has people served. NEVER show the contact names, phones or emails it carries.
- Roads: Census TIGERweb Transportation layers 2, 6, 8 (26 + 640 + 57,905 lines). WSDOT's local road layer covers public roads only.
- Fire and EMS stations: USGS National Structures layer 16, 238 in Washington.
- Ferry terminals: WSDOT `Shared/FerryRoutes/MapServer/0`, 23, public and private, "planning use only".
- Commercial shellfish growing areas: Dept. of Health `Commercial_Shellfish_Growing_Areas/FeatureServer/0`, 239 areas with class and acres.

Added: `fetch_land_wa_more.py` -> `prep_land_more.py wa` (roads, water, fire, ferry) and `prep_protected.py` (shellfish: Approved + Conditional only, 176,829 acres north of 47 N, 3,086 in San Juan County).
Recount only some layers: `bake_scenarios.py --layers id,id --workers 5` (about 2.5 minutes for six). B.C. has no shellfish row yet.

## B.C. lots and building outlines (2026-12-27)
- **B.C. lots:** read live from the province's ParcelMap BC through `/api/bc-lots` (its server has no CORS), zoom 15+. No address, value or "is there a home" in the open data, so the card says so. Public land gets no home effects. Strata buildings are drawn once with their unit count.
- **Building outlines:** Microsoft Global ML Building Footprints (ODbL, February 2026), `scripts/spillrisk/build_buildings.py`: 27 files, 144 MB in; 544,172 buildings within 2.65 miles of a shore any test oiled, outside San Juan County; 27 MB of tiles as national dataset `salish-buildings/2026-02-03`, zoom 13-15. ODbL: a published copy must stay under ODbL with credit. Published with `scripts/national/publish.mjs salish-buildings 2026-02-03`.
- **Trap:** a raster overlay added before the photo hook runs was mistaken for the satellite photo on the light, dark and outdoors styles (`photoSlot` in `src/lib/localAerials.js`), so photos covered the map. Fixed there.
- **Property mouseover** lists the same effects as the click card, one line each with the spill studied (`effectsPreview` in `propertyEffects.js`, same list as the card). Links are only in the card: a mouseover cannot be clicked.

Card wording (Josh 2026-12-27): only what could happen, how close, one short line, then the source. Left off the card on purpose, keep in mind if asked: the Michigan evacuation was voluntary (about 61 homes, Jul 29 to Aug 18 2010), its distance is our measurement, and the South Korea residents living closest also did the most cleanup. "Other toxic fumes": EPA report p. 151, benzene was the most toxic of the VOCs released.

## Official guidance on distances (read 2026-12-27; county study + DOT guide added to the click card's evacuation and home price rows, county lines on San Juan County lots only)
- **San Juan County, Oil Spill Risk Consequences Assessment** (Earth Economics; https://www.sjcmrc.org/media/fukkvpda/spill-conseq-assmnt-and-ertv-cost-eval-w-factsheet-sjc-final.pdf). 4-million-gallon dilbit spill at Turn Point. PDF p. 22: evacuation of beachfront residents if vapors foul the air (no distance). PDF pp. 34-35: counts parcels within 500 m (0.31 mi) inland of oiled shore, value down 4-10% for 3-30 months; other parcels on oiled islands down 1.75-3.5%. PDF p. 43: health.
- **DOT Emergency Response Guidebook, Guide 128, crude oil** (https://m.cameochemicals.noaa.gov/erg_guides/en/Guide_128.pdf; 2020 copy; same distances in the 2024 edition, quoted at https://cameochemicals.noaa.gov/chemical/11018, which the card links). Large spill: consider evacuating at least 1,000 ft downwind. Tank/rail car/tank truck on FIRE: isolate, and consider evacuating, 1/2 mile all directions. Transport incidents, first phase only.
- **Same guide, UN3494 toxic sour crude**: large spill, protect 0.5 mi downwind at night, 0.3 by day (https://cameochemicals.noaa.gov/unna/3494). We have NOT shown Pacific Link's oil is in this class.
- **WAC 173-182-535**: spill plans must say how evacuation zones are set. **NWACP Section 9418** (https://nrt.org/sites/175/files/Section%209418.pdf): air monitoring sets the zones. Neither gives a distance.
- **EPA/Enbridge 2010 decision tree**: recommend evacuation at 200 ppb benzene (https://archive.epa.gov/region5/enbridgespill/data/web/pdf/enbridge_evacuation_tree_201008.pdf).
- **NOAA Bakken guide**: a modeled 50,000 bbl spill on water kept benzene above 0.5 ppm for ~16 hours. Bakken is lighter than dilbit; gives no distance.
- No agency distance found for 0.7 or 2.6 miles: those come only from the South Korea study. Ecology's GRP page has no human distances. EPA RMP's 0.1-25 miles is a tool's output limits, not a guideline.
