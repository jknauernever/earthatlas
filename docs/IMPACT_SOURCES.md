# /impact — data source catalog

Compiled 2026-10-01 for the planned `/impact` tool: select parcel(s) or draw a shape, get a sourced assessment of what clearing that forest would do, each value compared against a larger context geography (drainage basin, island, county).

First test case: **Decatur Island, San Juan County, WA** — WA DNR FPA/N 2820092 "Decatur Solar" (OPALCO), 8.09 ac even-aged harvest (Unit 1 5.90 ac + Unit 2 2.19 ac) on parcel 152232005000 for conversion to ground-mount solar. County gives 48.504094, -122.803128. Decatur bbox (OSM): `-122.840,48.481,-122.783,48.525`.

Rules that apply to everything here:
- Facts only; every number on screen carries its source inline (PRIME DIRECTIVE). Items marked **unverified** must be confirmed before they are shown.
- "After harvest" values are **model projections from published methods**, labeled as such — never presented as measurements.
- Honest framing: report results whichever way they point (e.g. clearing can *raise* short-term groundwater recharge).
- Any screen or slide showing Friends of the San Juans data carries the Friends logo (`public/impact/friends-badge.png`).
- All tests below were one minimal request per source. No bulk downloads.

---

## 1. Slide → source map

| # | Slide | Primary sources | Status |
|---|---|---|---|
| 0 | Where | Mapbox satellite, SJC parcels (`/fire` PMTiles `sanjuan-wa`), FPA activity map | Have |
| 1 | What's standing | WA DNR lidar (DTM/DSM → canopy height), TreeMap 2026-1 (GEE), Meta 1 m canopy height (GEE), LEMMA GNN age (context only) | New |
| 2 | What's already gone | Hansen GFC, **USFS LCMS v2025-11** (Tree Removal class, 1985–2025), OPERA DIST | Have + LCMS new |
| 3 | Carbon | `/carbon` GEE zonal stats; TreeMap CARBON bands as cross-check | Have |
| 4 | Who lives here | WDFW PHS (public, generalized), USFWS IPaC ("may occur"), iNat/GBIF/eBird, WDFW murrelet survey (Salish Sea Explorer) | Partly have |
| 5 | Underground | SPUN | Have |
| 6 | Soil & water | NRCS SSURGO (SDA), WA DNR PFLG soils, NWI + SJC wetlands, TR-55 curve numbers, RUSLE (AH-537/703), NOAA Atlas 2 rainfall, lidar-derived basins, Disturbed WEPP | New |
| 7 | To the shoreline | Lidar basins → outlets → Ecology drift cells + feeder bluffs → Friends layers (forage fish, eelgrass, kelp, shoreforms, armor), Beamer & Fresh fish use | Have (Friends) + new (basins, drift) |
| 8 | Fire | USFS Wildfire Risk to Communities (`/fire`), cited literature on post-harvest fuels | Have |
| 9 | The rules | WA DNR FPA layers + FP Hydro/Water Type/Unstable Slopes, SJC critical areas + shoreline jurisdiction, WAC/RCW citations | New |
| + | Carbon payback / siting | Carbon released (slide 3) vs. solar generation offset; open-land alternatives | New analysis |
| + | Drought context | ForDRI (1 km, regional line only) | Optional |

---

## 2. Hydrology & terrain

### WA DNR Lidar Portal — https://lidarportal.dnr.wa.gov
- No documented API/WCS. Portal JS uses internal endpoints: `POST /query` (form `geojson=<polygon>` → intersecting datasets, file counts, bytes) and `GET /download?geojson=…&ids=…` (clipped download; **not tested — bulk**). Hillshade WMS at `/arcgis/services/lidar/wadnr_hillshade/MapServer/WmsServer`.
- Decatur coverage (live `/query`): **San Juan 2009, 2013, 2019, and Refresh23 2024**. Products: DTM, DSM, hillshades, point cloud. **No CHM** — compute DSM − DTM.
  - 2024 Refresh: DTM id 1789 (54 files, 198 MB), DSM id 1791 (217 MB), point cloud id 1794 (1.68 GB). Density/dates **unverified**.
  - 2019: Quantum Spatial, 2–21 Mar 2019, 8 pulses/m², 3 ft DEM, NVA 0.092 m @95% ([InPort 67179](https://www.fisheries.noaa.gov/inport/item/67179), [67199](https://www.fisheries.noaa.gov/inport/item/67199)).
- Licence **unverified** (no terms on portal).

### NOAA Digital Coast mirror (San Juan 2019) — cloud-native
- DEM dataset 9496: 15 COGs on S3 + STAC ([index](https://noaa-nos-coastal-lidar-pds.s3.us-east-1.amazonaws.com/dem/WA_SanJuan_DEM_2019_9496/index.html)). Decatur in `san_juan_2019_dtm_1.tif` and `_dtm_6.tif`. EPSG:2927 (WA South, US ft), NAVD88 ft. VRT provided. COG range reads untested.
- Point cloud dataset 9495 as EPT: `https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/entwine/geoid18/9495/ept.json` (EPSG:3740). Classes 1, 2, 7, 9, 17 only — **no vegetation class**; CHM = non-ground minus ground.

### USGS 3DEP
- **No 1 m DEM for Decatur** (TNM Access `total 0`). 1/3″ tiles exist (n49w123).
- ImageServer `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer` — identify at Decatur centre returned 53.55 m. Public domain.
- No San Juan project in `usgs-lidar-public` EPT; use NOAA 9495.

### NHDPlus HR / 3DHP
- `https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer` — 9 network flowlines in Decatur box; catchments from 10 m DEM (too coarse for a 9 km² island); production halted; server very slow (timeouts).
- 3DHP (`…/3DHP_all/MapServer`) is the successor; Decatur EDH coverage **unverified**.

### WA Ecology Coastal Atlas — drift cells & feeder bluffs
- `https://gis.ecology.wa.gov/serverext/rest/services/Authoritative/SEA/MapServer` (needs a browser User-Agent).
  - Layer 5 ShorelineDriftCells (`DCELL_NR, CELL_TYP, …`), layer 1 LandformsFeederBluffs (`Shoretype`: FBE, FB, FB-T, TZ, AS, MOD, NAD-*), layers 7–15 SMA shoreline jurisdiction, 6 ShorelineSlopeStability.
  - Decatur: drift cells DE-1…DE-6 (LtoR/RtoL); shoretypes TZ 27, MOD 24, AS 22, FB 19, NAD-B 6, FBE 2, NAD-LE 1 (source `SanJuan_CGS2010_2011`).
- Method: MacLennan et al. 2013, Ecology pub 14-06-016.
- Licence: free with credit to WA Ecology + link; "AS IS".

### Design-storm rainfall
- **NOAA Atlas 14 does not cover WA** (PFDS: "not within a project area").
- Use **NOAA Atlas 2 Vol 9 (1973)**: GIS grids only for 2-yr and 100-yr at 6/24 hr (`https://hdsc.nws.noaa.gov/pub/hdsc/data/westus/`, ASCII grid, inches × 100000; credit HDSC + USBR). 25-yr needs Atlas 2 interpolation (formula **unverified**).
- NOAA Atlas 15 CONUS: preliminary estimates Sept 2026, publication 2027 — swap in when released.

### USGS StreamStats
- Current API SS-Delineate v1.2.0; `delineate/features/WA` at Decatur returned **HTTP 500**. Not usable here.

### Recommended: derive basins ourselves
Bake once per island offline: lidar DTM (2024 Refresh, or 2019 COGs) → reproject to metres → breach/fill → D8/D-inf flow direction + accumulation → coastline cells as outlets → snap each outlet to the Ecology drift-cell segment and Friends shoreline segment it reaches. Gives the chain **parcel → basin → outlet → down-drift beaches → bay**.

---

## 3. Soil & forest

### NRCS Soil Data Access (SSURGO)
- `POST https://SDMDataAccess.sc.egov.usda.gov/Tabular/post.rest`, body `{"query": "<SQL>", "format": "JSON+COLUMNNAME"}`. No key. 100k-row cap; long queries time out.
- Spatial: `SDA_Get_Mukey_from_intersection_with_WktWgs84(wkt)`; `~DeclareGeometry~` / `~GetClippedMapunits~` macros for area-weighting.
- Columns: `component.hydgrp`, `muaggatt.hydgrpdcd`, `chorizon.kwfact/kffact`, `corestrictions.resdept_r`, `component.drainagecl`, `coforprod.siteindex_r/fprod_r` (filter `plantsym='PSME'`), `cointerp` (FOR-* interpretations; run `SELECT DISTINCT rulename FROM cointerp WHERE rulename LIKE 'FOR%'` first — exact names partly **unverified**), `muaggatt.forpehrtdcp` (road/trail erosion hazard).
- Decatur test (box near -122.811, 48.510), survey area WA055: Cady–Rock outcrop (D, restrictive layer 41 cm), Bazal–Mitchellbay (C/D, poorly drained), Deadmanbay–Morancreek (C/D and A/D, Douglas-fir site index 104–118).
- Gotchas: top horizon Kw/Kf null (likely organic) — use first horizon with non-null `kwfact`; dual groups (C/D) → use the undrained letter for woodland.

### WA DNR Private Forest Land Grading (PFLG) soils
- `https://gis.dnr.wa.gov/site2/rest/services/Public_Forest_Practices/WADNR_PUBLIC_FP_Soils/MapServer/0` — 1980 cooperative survey (DNR/SCS/USFS/WSU), covers San Juan.
- Point test at 48.503, -122.808: Everett gravelly sandy loam (glacial outwash, 3–8%), somewhat excessively drained; logging limit Slight, compaction Low, erosion Low, windthrow Low, burn damage High, Douglas-fir SI 100, drought potential High.
- Caveat: polygon is 12.2 km² and 1980-era. **Conflicts with SSURGO's C/D poorly drained units nearby and the FPA's hydric-soil / forested-wetland flags — resolve on the actual harvest units before showing either.**

### Forest structure & age
| Source | Access | Res / years | Notes |
|---|---|---|---|
| USFS TreeMap 2026-1 | GEE `projects/gtac-data-publish/assets/TreeMap/Product_Version/2026-1` | 30 m; 2016/2020/2022/2023 | CANOPYPCT, STANDHT, BALIVE, QMD, CARBON_L/D/DWN, FORTYPCD. No age band (join TM_ID → FIA). US Gov, no permission needed. |
| Meta/WRI canopy height | GEE `projects/sat-io/open-datasets/facebook/meta-canopy-height` | 1 m; imagery 2009–2020 | MAE 2.8 m, CC BY 4.0 |
| ETH canopy height | GEE `users/nlang/ETH_GlobalCanopyHeight_2020_10m_v1` | 10 m; 2020 | CC BY 4.0 |
| LEMMA GNN 2023.1 | Bulk GeoTIFF only (lemmadownload.forestry.oregonstate.edu) | 30 m; 1986–2021 | AGE_DOM, STRUCCOND, CANCOV… **LEMMA says not accurate enough for stand-level decisions** → island/basin context only. OGSI availability and licence **unverified**. |
| WA DNR lidar CHM (derived) | see §2 | ~1 m | Best stand-scale height evidence |

### Method parameters
| Parameter | Value | Citation |
|---|---|---|
| CN, Woods good (A/B/C/D) | 30/55/70/77 | TR-55 (1986) Table 2-2c |
| CN, Woods poor | 45/66/77/83 | TR-55 Table 2-2c |
| CN, Brush poor | 48/67/77/83 | TR-55 Table 2-2c |
| CN, Newly graded (no veg) | 77/86/91/94 | TR-55 Table 2-2a |
| C, undisturbed forest (canopy 75–100%, duff ≥2 in) | 0.0001–0.001 | AH-537 Table 11 |
| C, no canopy, 0% ground cover | 0.45 | AH-537 Table 10 |
| C, mechanically prepared site, no mulch | 0.52–0.94 | AH-537 Table 12 (Southern Pine; may need adjustment) |
| R factor, San Juan | **unverified** — read from NOAA AH-703 raster (InPort 48224; check its 48.4°N bound) or 2025 RUSLE2 surface | Renard et al. 1997 |
| Canopy interception, old-growth Douglas-fir/hemlock | 22.8% / 25.0% of gross rain (1999/2000) | Link, Unsworth & Marks 2004, *Agric. For. Meteorol.* 124:171 |
| Peak-flow detection, rain-dominated PNW | max reported line hits 10% detection at ~29% of watershed harvested; effects only for ≤6-yr floods; shrink with basin size | Grant et al. 2008, PNW-GTR-760 |
| Water yield vs. cover (counterpoint) | ~40 mm per 10% cover change (pine/eucalypt); removal ≈ never reduces yield | Bosch & Hewlett 1982 (abstract via search summary — confirm) |

Note: a 6–8 ac clearing is a small fraction of any basin; the honest flood story is local (hillslope runoff, wetland hydrology, stormwater detention adequacy), not basin-scale peak flow. Grant et al. supports saying that plainly.

### Erosion modelling tools
- **Disturbed WEPP** (FS-WEPP, RMRS Moscow; Miller et al. 2014): web form only; inputs = 2-element hillslope, soil texture, rock %, treatment (mature forest, thin/young forest, shrub, grass, fire, skid trail), climate via Rock:Clime (PRISM-adjusted; no default WA station). Outputs: runoff, erosion, sediment leaving slope, first-year return-period table. **No logging-method input** (cable vs. ground = share of slope as skid trail). → Use as cited method + small pre-run lookup on Decatur soils/slopes.
- **WEPPcloud** (U. Idaho, wepppy BSD-3): CONUS disturbed configs should cover the San Juans (untested); PRISM-adjusted climate, SSURGO, NLCD; no "clearcut" class. Josh registered an account 2026-10-01.
  - Interfaces: **(Un)Disturbed for United States** (stable; run with no burn-severity map = unburned baseline) and **(Un)Disturbed-WBT** (preview; WhiteboxTools delineation, GeoTIFF outputs, Omni contrasts).
  - **Omni Scenarios** (whole-run alternatives: undisturbed, uniform low/mod/high burn, mulch, `thinning` to 30–70% remaining cover, prescribed fire, custom SBS). **Omni Contrasts** apply a treatment only to selected hillslopes — chosen by **user-defined polygons** (hillslope included if ≥50% inside), hillslope IDs, cumulative contribution, or stream order. Compared outputs documented: runoff and sediment (peak flow / return periods via Storm Event Analyzer — **unverified**). Clearcut proxy = thinning to 30% cover, or edited land-soil lookup (young forest / skid / bare) — choice to document. Sources: usersum `usersum.source.omni`, `usersum.source.disturbed`.
  - API: `POST /profile/mint-token` issues a 90-day user JWT (scopes `rq:enqueue`, `rq:status`, `runs:read`, …) **only for roles Admin/PowerUser/Dev/Root** — a new account gets 403; ask U. Idaho (Roger Lew) for PowerUser (wepppy `docs/dev-notes/auth-token.spec.md`).
  - Cite: Lew et al. 2022, *J. Hydrol.* 608:127603, doi:10.1016/j.jhydrol.2022.127603 (WEPPcloud); Dobre et al. 2022b, *J. Hydrol.* 610:127776, doi:10.1016/j.jhydrol.2022.127776 (forest-management validation); Dobre et al. 2022a, *Data in Brief* 42:108251. DEM-resolution sensitivity: Cochrane & Flanagan 2005, *Trans. ASAE* 48(1):109 — relevant because the units are ~3 ha on a 30 m DEM.

---

## 4. Habitat & rules

### WDFW Priority Habitats and Species
- Public: `https://geodataservices.wdfw.wa.gov/arcgis/rest/services/PHSOnTheWeb/PHSOnTheWebPublic/MapServer` (0 points, 1 lines, 2 polygons). Sensitive records generalized to section/quarter-township/township (Policy 5210). Decatur: **28 polygons** (layer 2).
- Sensitive data: request form at https://wdfw.wa.gov/species-habitats/at-risk/phs/maps/data-request-sensitive; release only to landowners/agencies/tribes/universities under signed agreement — **cannot be shown publicly at finer resolution**. Licence **unverified**.

### WA Natural Heritage Program
- `https://gis.dnr.wa.gov/site2/rest/services/Natural_Heritage/Public_Element_Occurrences/MapServer/0` — exact polygons. Decatur: **2 occurrences**.
- Terms: non-commercial conservation use; **"should not be used in other web applications without specific permission"** → written WNHP permission required before display. Cite "Washington Natural Heritage Program. <year>…".

### USFWS
- Critical habitat `https://services.arcgis.com/QVENGdaPbd4LUkLV/ArcGIS/rest/services/USFWS_Critical_Habitat/FeatureServer/0` (final) and `/2` (proposed) — **0 in Decatur box**. FWS species only.

### NOAA Fisheries critical habitat
- `https://services2.arcgis.com/C8EMgrsFcRFL6LrL/arcgis/rest/services/NMFS_ESA_Critical_Habitat_gdb/FeatureServer`: layer 1 = all polygons (2023-07-24), layer 0 = all stream lines (2022-04-04), plus one layer per designation. Not generalized (the `All_critical_habitat_*_generalized` services are). Fields: SCIENAME, COMNAME, LISTENTITY, LISTSTATUS, CHSTATUS, UNIT, HABTYPE, FR (HTML link), ECFR, EFFECTDATE, INPORTURL. Supports query with distance. Decatur (5 km): Southern Resident killer whale (summer core area), Puget Sound Chinook (nearshore), green sturgeon, bocaccio, yelloweye rockfish. Used by `lib/speciesOfConcern/regulatory.js`.
- IPaC: `POST https://ipac.ecosphere.fws.gov/location/api/resources` with WKT. Small Decatur polygon returned: Marbled Murrelet (T), Bull Trout (T), Monarch (PT), Dolly Varden (PSAT); 14 migratory birds; 0 crithab. **Range-based — label "may occur", never "present".** Key may be required in future.

### San Juan County GIS — `https://gis.sanjuancountywa.gov/arcgis/rest/services`
(Not `webmaps.sjcounty.net` — that is San Juan County, NM.)
- `CAO/`: Critical_Acquifer_Recharge_Area; Fish_and_Wildlife_Habitat_Conservation_Areas; Upland_FWHCA; Shoreline_FWHCA (0–47: eagle/heron/peregrine/seabird points + buffers, eelgrass, kelp, forage fish, haulouts, shellfish, PHS, NWI); Wetlands (possible tidal/non-tidal, NWI); Geologically_Hazardous_Areas (unstable bluffs, slope bands, erodible soils, bedrock; layer 18 carries owner names).
- `Polaris/CriticalAreas` (CARA, FWHCA, wetlands, geohazards, FEMA), `Polaris/ComprehensivePlan` (3 shoreline jurisdiction, 6 SMP designation, 8 land use), `ShorelineMasterProgram/` (drift cells + feeder bluffs, Green Shores), `HCS/Water_Quality/1` (well chloride/sodium + PIN — seawater-intrusion proxy).
- Decatur box: CARA 5 features. Licence **unverified**. County code sections (SJCC 18.30.xxx, 18.35.xxx) — code site 403'd; **verify from primary text**.

### WA DNR Forest Practices
- FPA: `https://gis.dnr.wa.gov/site2/rest/services/Public_Forest_Practices/WADNR_PUBLIC_FP_FPA/MapServer` — layers 8 all harvest, 14 under review, 16 not digitized; field `PDF_LOCATION` links the full application. Units mapped only if ≳5 ac.
- Also: `WADNR_PUBLIC_FP_Hydro` (FP water courses — **4 in Decatur box**), `WADNR_PUBLIC_FP_Water_Type`, `WADNR_PUBLIC_FP_Unstable_Slopes` (landslide inventory, Westside Slope Stability Model — query returned 400, likely raster; coverage **unverified**), `WADNR_PUBLIC_FP_Soils` (PFLG, §3).
- Public search: https://fpansearch.dnr.wa.gov/publicSearch; email alerts via GovDelivery topic WADNR_14.
- Rules (verify current text before citing): RCW 76.09.050 (review clocks; county may object within 14 business days), RCW 76.09.205 (appeal to Pollution Control Hearings Board within 30 days), WAC 222-16-050 (Class IV-General = conversion; Class IV-Special = unstable slopes / state critical habitat), WAC 222-16-080 (murrelet critical habitat — small-owner exemption <500 ac with no occupied sites), RCW 90.58.150 (timber harvest on shorelines of statewide significance; applicability to Decatur **unverified**).

### Wetlands & groundwater
- NWI: `https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer/0` — **24 in Decatur box**.
- Seawater intrusion: SJC well chloride layer above; Ecology Well Report Viewer; USGS FS-057-00 (Lopez: 46% of 185 samples ≥100 mg/L chloride). No Decatur-specific groundwater data found.

### Data-sensitivity rules
- WDFW sensitive species: section-level or coarser only.
- WNHP occurrences: not displayed without written permission.
- County eagle/heron/peregrine points: show only as buffers / "within X ft" flags.
- Strip owner names/addresses/PINs from county layers and from FPA documents before display.
- IPaC: "may occur" wording only.

---

## 5. Additional tools evaluated (cost-effectiveness)

| Rank | Tool | Verdict |
|---|---|---|
| 1 | WA DNR PFLG soils (REST) | **Use** — harvest-specific soil ratings, 1 call/parcel |
| 2 | WA DNR FP Hydro / Water Type / Unstable Slopes (the layers behind FPAMT) | **Use** — official water typing, landslide inventory |
| 3 | USFS LCMS v2025-11 (GEE `projects/gtac-data-publish/assets/LCMS/Product_Version/2025-11`) | **Use** — 30 m, 1985–2025, Change band incl. Tree Removal / Fast Loss; public domain |
| 4 | Disturbed WEPP | **Method/citation** + small pre-run scenario lookup |
| 5 | WEPPcloud | **Phase 2** — request API token from U. Idaho |
| 6 | ForDRI (fordri.unl.edu, weekly 1 km GeoTIFF) | **Context only**; ask NDMC about redisplay |
| 7 | Forest Conservation Evaluation Tool (SERVIR, GPL-3) | **Method only** — matched control stands, re-implemented in GEE with LCMS |
| 8 | HiForm BMP | **Skip** — UI over NDVI change; South-focused |
| 9 | FL-WES (FAO) | **Skip** — indicator survey, no site data |
| 10 | EOS / EOSDA | **Skip** — paid, opaque pricing, unknown redisplay rights; duplicates our GEE stack |

---

## 6. Already in EarthAtlas / Salish Sea Explorer (register, don't rebuild)
- `/carbon` GEE zonal stats; `/fire` WRC risk layers, MTBS, SJC parcels PMTiles; `/forestmonitor` Hansen, OPERA DIST, RADD, canopy height; `/inmotion` SPUN fungi, BirdCast; `/explore` iNat/GBIF/eBird.
- Salish Sea Explorer (`~/Projects/salish-sea-propmapper`): Friends shoreline layers (public FeatureServer `services9.arcgis.com/AXFsXjicw0JApvnd/arcgis/rest/services/Shoreline_map_2_WFL1/FeatureServer`), Beamer & Fresh fish use, WDFW murrelet survey density, stormwater, NAIP NDVI.
- Decatur counts (corrected box): shoreforms 124, documented forage-fish spawning 3, potential spawning 87, eelgrass edge 34, bull kelp 1,304, armor 25, herring 0.

## 7. Open items
- Resolve soil conflict on the actual harvest units (SSURGO C/D + FPA hydric/forested-wetland vs. PFLG Everett outwash).
- R factor for San Juan; Atlas 2 25-yr interpolation.
- Licences: DNR lidar, LEMMA, SJC GIS, PFLG, ForDRI redisplay; WNHP permission request.
- NMFS critical habitat (salmon, Southern Residents) — not yet catalogued.
- Current county code text (critical areas, SMP) and whether a conditional use permit hearing is pending for Decatur Solar.
- Digitize FPA 2820092 Units 1/2 as the first test geometry.
