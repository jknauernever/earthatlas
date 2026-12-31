# EarthAtlas national datasets

National datasets are built once, kept current, and shared by every subsite. A subsite is a *consumer* of a national
dataset, never its owner: /spills was the first (2026-11), and anything else that needs protected areas, critical
habitat, pipeline accidents or spill reports reads the same data.

## Where things live

| What | Where |
|---|---|
| Raw downloads (large) | offload drive `/Volumes/Josh WD 4TB/earthatlas-offload/data/national/<dataset>/raw/` (repo: `data/national/<dataset>/raw`, a link) |
| Raw downloads (small) and caches a weekly job needs | laptop `data/national/<dataset>/raw/` and `…/work/` (gitignored) |
| Builds, before upload | `data/national/<dataset>/build/<version>/` + `dataset.json` (the catalog entry) |
| Fetch / build scripts | `scripts/national/<dataset>/` |
| Published files | Vercel Blob `national/<dataset>/<version>/…` (never overwritten; 3 newest versions kept) |
| Catalog | Blob `national/catalog.json` — every dataset's current version, files, source, license, coverage, cadence |
| App side | `src/lib/national/catalog.js` (`loadCatalog`, `nationalDataset`, `nationalFile`, `nationalTilesUrl`) |
| Map tiles | `api/national-tiles?d=<dataset>&v=<version>&z&x&y` (PMTiles; local build in dev, Blob in prod) |

Publish a version: `node --env-file=.env.local scripts/national/publish.mjs <dataset> <version>`.

Formats: **PMTiles** for maps; **GeoParquet** (offload drive) for analysis; **small JSON** (per state or per year) for
cards and lookups. Every dataset keeps its source's own field names in the raw files and adds plain-language labels
in the app.

## Datasets

| id | What | Source | License | Updates | Getting it |
|---|---|---|---|---|---|
| `padus` | Protected Areas Database of the U.S. 4.1, Combined layer: fee land, easements, designations, marine areas, proclamation boundaries (656,986 records) | USGS GAP, doi:10.5066/P96WBCHS | Public domain | USGS releases ~yearly | USGS's national files need a ScienceBase sign-in (DOI or login.gov); we use the identical GeoParquet copy on Source Cooperative (`data.source.coop/cboettig/padus/padus-4-1/combined.parquet`). State files (`PADUS4_1_State_<ST>_GDB_KMZ.zip`) download by script from `sciencebase.gov/catalog/file/get/6759abcfd34edfeb8710a004?name=…` |
| `crithab` | ESA critical habitat, final designations, both agencies: polygons and stream lines, with species, listed population, federal status and a profile link | U.S. Fish & Wildlife Service ECOS (`ecos.fws.gov/docs/crithab/crithab_all/crithab_all_shapefiles.zip`, one zip per species) + NOAA Fisheries (`maps.fisheries.noaa.gov/server/rest/services/All_NMFS_Critical_Habitat/MapServer`, one layer per species) + Fisheries and Oceans Canada SARA critical habitat for the two resident killer whale populations (`egisp.dfo-mpo.gc.ca/…/dfo_sara_critical_habitat/MapServer/0`, `fetch_dfo.py`; `fed` empty, `sara` E/T; clipped at the U.S. zones, so Canadian habitat north of 50°N is left out) | Public domain; DFO part Open Government Licence – Canada | As designations change | FWS files spell fields many ways (SCINAME, Sci_Name, SCINAM, SNAME…; file name is the fallback); skip PROPOSED/EXCLUDED; NMFS: skip `All_*` compilations and `Proposed_*` layers |
| `esa-species` | Federally listed species (2,385 entities): status, listing date, ECOS profile link | FWS ECOS species export (`ecos.fws.gov/ecp/pullreports/catalog/species/report/species/export`) | Public domain | Continuous | One request |
| `phmsa` | Pipeline accidents: hazardous liquids (F 7000-1, 2010–) and gathering/gravity lines (F 7000-2, 2021–); gas distribution, transmission & gathering, and LNG incidents (F 7100.1/.2/.3) | PHMSA | Public domain | Batch re-export of all files (last 2026-10-15); operators file within 30 days | phmsa.dot.gov blocks scripted downloads: a person downloads the zips and drops them on the monthly issue `phmsa-update.yml` opens, which builds and publishes them. The two liquid forms (and the three gas forms) number reports separately — ids carry a prefix (G, D, T, L) |
| `nrc` | National Response Center incident reports, every call (FOIA files CY<yy>.xlsx), plus Census geocoding of street addresses | U.S. Coast Guard NRC | Public domain | Current year re-exported every few days | Scriptable; download with If-Modified-Since |
| `census` | 2024 Gazetteer places; 2022 state boundaries (TIGER) | U.S. Census Bureau | Public domain | Yearly | Scriptable |
| `deep-inland` | Where a point is land more than 2 km from any sea, river, lake or marsh of ~1 km² or more, or any navigable waterway (0.0025° grid, ~250 m; US, its territories and neighboring Canada/Mexico). Answers "can a boat really be here?" — first consumer: the /ships US track bake (trailered boats, drifting GPS) | EarthAtlas, built in Google Earth Engine from JRC Global Surface Water v1.4 (`max_extent`) + Hansen Global Forest Change v1.13 (`datamask`) + ESA WorldCover v200 (wetland, mangroves), plus the USACE Navigable Waterway Network (2 km either side) | Copernicus open license, CC BY 4.0, public domain: credit the sources | When the water sources update | `scripts/national/deep-inland/build.py` (Earth Engine, 120 m tiles → bit grid). Readers: `inland.py` (Python, numpy) and `lib/national/deepInland.js` (Node) |
| `rivers` | Rivers and streams with names, on any map through `src/components/basemap/useRivers.js`: NHDPlus V2 at zooms 3-10, USGS 3DHP (every creek) from 11. Alaska is 3DHP at every zoom; Hawaii, Puerto Rico and the Pacific islands are NHDPlus V2 at every zoom (not in 3DHP's yearly files) | USGS 3DHP; NHDPlus V2 (USGS and EPA) | Public domain | 3DHP files are yearly: rebuild when a new one appears | By hand, about 35 minutes, 81 GB unpacked: `scripts/national/rivers/fetch.sh`, then `order.py` (3DHP's files leave stream order empty; it is worked out from the network and matched USGS's own values on 99% of 16,929 Virginia lines), then `build.py`, then `scripts/national/publish.mjs` |
| `salish-buildings` | Building outlines within 2.65 miles of shores oil could reach (/spillrisk): Washington outside San Juan County, and British Columbia; 544,172 outlines | Microsoft Global ML Building Footprints, February 2026 | ODbL: credit Microsoft, and any published copy stays under ODbL | By hand | `scripts/spillrisk/build_buildings.py` (27 small files, 144 MB) |
| `salish-habitats` | Shapes of the nine habitats, parks, water systems, fire stations and ferry docks /spillrisk counts, one tile layer each; `scripts/spillrisk/build_habitat_shapes.py` | Friends of the San Juans, Washington DNR, WDFW, Washington Department of Health, NOAA, USGS, B.C. government, Fisheries and Oceans Canada | per source | When an input changes | Built from `data/spillrisk/*/raw` |
| `salish-land` | Homes, property values (dots) and roads /spillrisk counts, Washington only; `scripts/spillrisk/build_habitat_shapes.py` | San Juan County, Washington State parcels, U.S. Census TIGER | per source | When an input changes | Built from `data/spillrisk/*/raw` |

## Rules

- Keep raw inputs exactly as downloaded, per version; derive everything else.
- Never publish people's names from agency forms (preparers, contacts).
- Every value a subsite shows links to its source (the catalog entry carries `source.url`).
- Big inputs stay on the offload drive; anything a weekly job needs must be on the laptop (or cached there).
- Test small (one state), then run once for real; state time and cost first for anything over ~5 minutes or ~100 calls.
