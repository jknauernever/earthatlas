# Seafloor depth (bathymetry) worldwide: a sourced catalog (2026-11-30)

**The question behind this doc.** Josh asked how to get the highest possible
resolution seafloor depth data with global coverage for EarthAtlas map layers
(`/ships`, `/shiptraffic`, `/spillrisk`).

**The short answer.** No open grid finer than 15 arc-seconds (about 450 m)
covers the whole ocean. GEBCO 2026 is that grid, and it is public domain.
Finer depth exists only as national and regional products, each with its own
edge, vertical datum and license:

| where | finest open product confirmed | cell size |
|---|---|---|
| whole ocean | GEBCO 2026 | 15 arc-second (~450 m) |
| US coast, Salish Sea | USGS CoNED (two mosaics) | 1 m |
| US coast, most states and islands | NOAA CUDEM | 1/9 arc-second (~3 m) |
| US navigable waters | NOAA BlueTopo | 2–16 m (mostly 4 m) |
| Canada | CHS NONNA-10 | ~10 m (0.0001°) |
| Europe | EMODnet DTM 2024 | 1/16 arc-minute (~115 m) |
| Australia | AusBathyTopo regional grids | 30 m (national grid 250 m) |
| Japan | JODC J-EGG500 | 500 m |
| New Zealand | nothing finer than the global/Australian grids confirmed | see §8 |
| tropical reefs, shallow water | Allen Coral Atlas depth (satellite) | 10 m |

**How this was checked.** Everything below was read on 2026-11-30 from the
publisher's own page, catalog record, bucket listing or file header. Nothing
is from memory. No data files were downloaded: only listings, catalog JSON,
`gdalinfo` / `ogrinfo` headers over `/vsicurl/`, one 3 MB index shapefile
(NONNA-10 cell index) and one licence PDF. Four single-pixel reads were made
on the Puget Sound CoNED mosaic to settle whether it holds data in the San
Juans (§3.4). Catalog records for Canada, EMODnet and Geoscience Australia
were read through each catalog's search API by record ID; the record links
given here are the matching human-readable pages. Anything not confirmed is in §10. Sizes are from bucket
listings or the publisher's download links.

---

## 1. Google Earth Engine (checked first)

| catalog | asset | what it is | cell size | license as listed | read on |
|---|---|---|---|---|---|
| official | `NOAA/NGDC/ETOPO1` | global relief, 2008 | 1 arc-minute (1,855 m) | NOAA public domain, cite NCEI | [STAC record](https://storage.googleapis.com/earthengine-stac/catalog/NOAA/NOAA_NGDC_ETOPO1.json) |
| official | `COPERNICUS/MARINE/WAV/ANFC_0_083DEG_STATIC` | wave-model static depth | 9,277 m | CC-BY-4.0 | [STAC record](https://storage.googleapis.com/earthengine-stac/catalog/COPERNICUS/COPERNICUS_MARINE_WAV_ANFC_0_083DEG_STATIC.json) |
| official | `ACA/reef_habitat/v2_0` | Allen Coral Atlas reef maps. Bands are `geomorphic`, `benthic`, `reef_mask`: **no depth band** | 5 m | CC-BY-4.0 | [STAC record](https://storage.googleapis.com/earthengine-stac/catalog/ACA/ACA_reef_habitat_v2_0.json) |
| official (sat-io) | `projects/sat-io/open-datasets/GLOBathy/GLOBathy_bathymetry` | lakes only | 30 m | CC0 (assumed, per record) | [STAC record](https://storage.googleapis.com/earthengine-stac/catalog/sat-io/projects_sat-io_open-datasets_GLOBathy_GLOBathy_bathymetry.json) |
| community | `projects/sat-io/open-datasets/gebco/gebco_grid` | **GEBCO 2023** (not 2026) | 15 arc-second | "custom" | [gee-community-catalog.org/projects/gebco](https://gee-community-catalog.org/projects/gebco/) |
| community | `projects/sat-io/open-datasets/NOAA/CoNED_TBDEM` | USGS CoNED topobathy, US coastal regions | 1, 2 or 3 m | CC0 | [gee-community-catalog.org/projects/tbdem](https://gee-community-catalog.org/projects/tbdem/) |

- The official "bathymetry" tag page lists only the Copernicus wave depth and
  GLOBathy ([tag page](https://developers.google.com/earth-engine/datasets/tags/bathymetry)).
- A keyword search of the community catalog's dataset list
  (`bathy`, `gebco`, `seafloor`, `srtm15`, `topobathy`) returned only the
  GEBCO and CoNED entries above plus land elevation sets
  ([community_datasets.json](https://raw.githubusercontent.com/samapriya/awesome-gee-community-datasets/master/community_datasets.json)).
- So Earth Engine holds nothing finer than GEBCO globally, and only CoNED at
  high resolution. CUDEM, BlueTopo, NONNA, EMODnet and AusBathyTopo were not
  found in either catalog.

---

## 2. Global base

| source | publisher | cell size | coverage | vertical datum | format | download | size | license line | read on |
|---|---|---|---|---|---|---|---|---|---|
| **GEBCO_2026 Grid** | GEBCO (IHO-IOC), served by BODC/CEDA | 15 arc-second, 43,200 × 86,400 cells | global, land and sea | "assumed … Mean Sea Level"; some shallow areas use other datums | netCDF, GeoTIFF (8 tiles of 90°×90°), Esri ASCII | direct zip, no login: [GeoTIFF](https://dap.ceda.ac.uk/bodc/gebco/global/gebco_2026/ice_surface_elevation/geotiff/gebco_2026_geotiff.zip?download=1), [netCDF](https://dap.ceda.ac.uk/bodc/gebco/global/gebco_2026/ice_surface_elevation/netcdf/GEBCO_2026.zip?download=1); also OPeNDAP at CEDA and an area picker at [download.gebco.net](https://download.gebco.net) | GeoTIFF 4 GB zip, 7.2 GB unzipped; netCDF 4 GB / 7.0 GB | "placed in the public domain and may be used free of charge" | [gridded data page](https://www.gebco.net/data-products/gridded-bathymetry-data), [GEBCO_2026 page](https://www.gebco.net/data-products-gridded-bathymetry-data/gebco2026-grid) |
| GEBCO_2026 TID grid | same | 15 arc-second | global | — | same | [GeoTIFF](https://dap.ceda.ac.uk/bodc/gebco/global/gebco_2026/type_identifier_grid/geotiff/gebco_2026_tid_geotiff.zip?download=1) | 91.7 MB zip, 3.4 GB unzipped | same | gridded data page |
| GEBCO multi-resolution grid (test) | GEBCO | 0.001° (~100 m) for 0–1,500 m depth; 0.002° (~200 m) to 3,000 m; 0.004° (~400 m) to 11,000 m. Only cells with measured data are filled | **test areas only: off Australia, around New Zealand, Hawaiian Islands** | not stated | not stated | only through [download.gebco.net](https://download.gebco.net) (app) | not stated | same GEBCO terms | [multi-res page](https://www.gebco.net/data-products/gridded-bathymetry-data/multi-res) |
| SRTM15+ V2.7 | Scripps (UCSD) | 15 arc-second | global | not stated | netCDF | direct file: [SRTM15_V2.7.nc](https://topex.ucsd.edu/pub/srtm15_plus/SRTM15_V2.7.nc) | 6.1 GB (source-ID grid 254 MB) | readme: "derived from public domain sources and these data are also in the public domain" | [directory listing](https://topex.ucsd.edu/pub/srtm15_plus/), [README_V2.7.txt](https://topex.ucsd.edu/pub/srtm15_plus/README_V2.7.txt) |
| ETOPO 2022 | NOAA NCEI | 15 arc-second (also 30 and 60) | global | geoid-height grid supplied alongside | GeoTIFF, netCDF | links on product page; grid-extract tool | not read | citation requested | [ETOPO product page](https://www.ncei.noaa.gov/products/etopo-global-relief-model) |

What these mean:

- **SRTM15+ is not a finer alternative to GEBCO.** GEBCO 2026 says it uses
  SRTM15+ V2.8 as its base "largely between latitudes of 50° South and 60°
  North". Both are 15 arc-second. The newest SRTM15+ file in the public
  directory is V2.7 (2025-04-21).
- GEBCO fills unmeasured cells with depth predicted from satellite gravity.
  The TID grid says, per cell, whether the value is measured or predicted.
- The TID codes include multibeam, singlebeam, lidar, ENC soundings and
  "predicted based on satellite-derived gravity"
  ([code table](https://gee-community-catalog.org/projects/gebco/)).

---

## 3. United States

All four NOAA/USGS products below sit in public S3 buckets with anonymous
listing. Sizes and tile counts are from those listings.

### 3.1 NOAA CUDEM 1/9 arc-second (~3 m)

- Publisher: NOAA NCEI. Named "Continuously Updated Digital Elevation Model
  (CUDEM) – 1/9 Arc-Second Resolution Bathymetric-Topographic Tiles" on the
  [NCEI coastal elevation models page](https://www.ncei.noaa.gov/products/coastal-elevation-models).
- File header (tile `wash_juandefuca/ncei19_n48x25_w123x00_2024v2.tif`):
  8,112 × 8,112 cells, pixel 0.0000308642° (1/9 arc-second), 0.25° × 0.25°
  tile, Float32, **NAD83 + NAVD88 height (EPSG:5498)**, NoData −9999.
- Bucket `noaa-nos-coastal-lidar-pds`, listing
  `https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com/?list-type=2&prefix=dem/<folder>/`.

| folder under `dem/` | tiles | size | tile corners span |
|---|---|---|---|
| `NCEI_ninth_Topobathy_2014_8483/` (mainland + Alaska) | 930 | 187.4 GB | lat 24.75–64.75, lon −165.75 to −67.0 |
| `NCEI_ninth_Topobathy_Hawaii_9428/` | 54 | 8.6 GB | lat 19.0–22.25, lon −160.25 to −155.0 |
| `NCEI_ninth_Topobathy_PuertoRico_9525/` | 26 | 4.9 GB | lat 18.0–18.75, lon −68.0 to −65.5 |
| `NCEI_ninth_Topobathy_USVI_9529/` | 9 | 1.4 GB | lat 17.75–18.75, lon −65.25 to −64.5 |
| `NCEI_ninth_Topobathy_Guam_9462/` | 4 | 0.6 GB | lat 13.25–13.75, lon 144.5–144.75 |
| `NCEI_ninth_Topobathy_CNMI_9560/` | 6 | 0.9 GB | lat 14.25–15.5, lon 145.0–145.75 |
| `NCEI_ninth_Topobathy_AmSam_9460/` | 7 | 1.1 GB | lat −14.25 to −14.0, lon −171.0 to −169.5 |
| **all 1/9 folders** | **1,036** | **204.9 GB** | |

Mainland folder by sub-area (GB): AK 3.1, AL_nwFL 11.4, CA 7.5, FL 29.2,
LA_MS 31.1, MA_NH_ME 11.0, NC 9.6, OR 5.0, TX 15.6, chesapeake_bay 18.6,
columbia_river 3.7, northeast_sandy 11.7, rima 2.6, southeast 15.3,
wash_bellingham 2.4, wash_juandefuca 1.2, wash_outercoast 3.8,
wash_pugetsound 4.5. The three Salish Sea folders total 8.1 GB.

Where it stops: the tiles are a coastal strip, not a full grid. Alaska has
only 3.1 GB of 1/9 tiles. Offshore reach of each tile was not measured.

### 3.2 NOAA CUDEM 1/3 arc-second (~10 m)

- Same publisher page and bucket. Header (tile
  `AK/ncei13_n53x75_w164x75_2025v1.tif`): 2,712 × 2,712 cells, pixel
  0.0000925926°, 0.25° tile, Float32, NAD83 + NAVD88 height, NoData −9999.

| folder under `dem/` | tiles | size |
|---|---|---|
| `NCEI_third_Topobathy_2014_8580/` (mainland + Alaska) | 373 | 8.3 GB |
| `NCEI_third_Topobathy_Hawaii_9429/` | 79 | 1.5 GB |
| `NCEI_third_Topobathy_PuertoRico_9524/` | 29 | 0.5 GB |
| `NCEI_third_Topobathy_USVI_9528/` | 15 | 0.3 GB |
| `NCEI_third_Topobathy_Guam_9463/` | 2 | under 0.1 GB |
| `NCEI_third_Topobathy_CNMI_9561/` | 4 | 0.1 GB |
| `NCEI_third_Topobathy_AmSam_9461/` | 7 | 0.1 GB |
| **all 1/3 folders** | **509** | **about 10.8 GB** |

Mainland sub-areas present: AK (3.6 GB), AL_nwFL, FL, LA_MS, MA_NH_ME, NC,
OR, TX, chesapeake_bay, northeast_sandy, southeast. **There is no Washington
or California sub-folder at 1/3 arc-second.** The 1/3 tiles reach a little
farther out than the 1/9 tiles (for example Hawaii 79 tiles against 54).

### 3.3 NOAA BlueTopo

- Publisher: NOAA Office of Coast Survey, National Bathymetric Source.
  "A compilation of the nation's best available bathymetric data."
  ([BlueTopo page](https://nauticalcharts.noaa.gov/data/bluetopo.html))
- Format: three-layer GeoTIFF (elevation, uncertainty, contributor index),
  32-bit float, with a raster attribute table naming each source and its
  license. ([specifications](https://nauticalcharts.noaa.gov/data/bluetopo_specs.html))
- Vertical datum: **NAVD88** (specifications page). "Not on a navigational
  vertical datum."
- Gaps deeper than 200 m are filled from Global Multi-Resolution Topography
  (BlueTopo page).
- Bucket `noaa-ocs-nationalbathymetry-pds`, prefix `BlueTopo/`: **8,690
  GeoTIFFs, 96.7 GB** (listing, 2026-11-30).
- Tile index: `BlueTopo/_BlueTopo_Tile_Scheme/BlueTopo_Tile_Scheme_20261130_201930.gpkg`
  (6.7 MB, read with `ogrinfo`). 12,638 tile cells in the scheme, extent
  −138.0 to −64.2, 16.8 to 59.55. Delivered tiles by cell size:
  **2 m: 20, 4 m: 7,908, 8 m: 519, 16 m: 242. Not delivered: 3,949.**
- Salish Sea: of 49 scheme cells over the San Juans box
  (−123.25, 48.4 to −122.7, 48.8), **0 are delivered**. A box over central
  Puget Sound (−122.7, 47.2 to −122.2, 47.9) also returned 0 delivered.
  The wider West Coast box (−130, 32 to −116, 49.5) has 1,341 delivered.
- Update rate: "weekly to monthly" by region (specifications page).
- License: the specifications page asks for acknowledgment ("derived from
  NOAA Office of Coast Survey BlueTopo product"). Each source row in the
  attribute table carries its own `license_name` and `license_url`. BlueTopo
  includes outside contributions, so those per-source fields are where a
  privately sourced survey would show up.

### 3.4 USGS CoNED topobathy (1 m), Salish Sea

Served from the same NOAA bucket. Headers read from each mosaic `.vrt`.

| mosaic | cell | CRS | mosaic frame | tiles | size |
|---|---|---|---|---|---|
| `dem/CoNED_Juan_de_Fuca_DEM_2021_9347/` | 1 m | NAD83(2011) / UTM 10N (EPSG:6339) | 124°58′W, 48°32′N to 123°12′W, 48°03′N | 448 | 12.9 GB |
| `dem/Puget_Sound_CoNED_DEM_2020_9112/` | 1 m | same | 123°12′W, 49°03′N to 122°01′W, 46°47′N | 1,364 | 58.2 GB |

- **The Puget Sound mosaic does hold depths in the San Juan Islands.** Four
  single-pixel reads returned real values: San Juan Channel (−123.0, 48.53)
  −16.5; Rosario Strait (−122.75, 48.55) −64.3; north of Orcas
  (−123.15, 48.70) −124.2; Strait of Georgia (−122.9, 48.9) −56.3. This
  differs from the earlier note that its text says it stops at Deception
  Pass.
- The Juan de Fuca mosaic's east edge is 123°12′W, where the Puget Sound
  mosaic's west edge begins, so the two join.
- Other CoNED folders seen in the bucket listing: California (north,
  central, southern), Chesapeake, Carolinas, Georgia, northern Gulf of
  Mexico, New England, New Jersey/Delaware. Not sized.
- The Earth Engine community copy says CoNED sets are 1, 2 or 3 m and CC0
  (§1).

### 3.5 NOAA survey BAGs (per-survey grids)

- Publisher: NOAA NCEI / National Ocean Service. BAG is "the standard NOS
  hydrographic data file for public release".
  ([NOS hydrographic survey page](https://www.ncei.noaa.gov/products/nos-hydrographic-survey))
- Vertical datum: post-1980 NOS surveys use **Mean Lower Low Water**; Great
  Lakes use IGLD 1985 (same page).
- Download: per-survey folders at
  [www.ngdc.noaa.gov/nos/](https://www.ngdc.noaa.gov/nos/) (`H12001-H14000/`
  and similar). A mosaic image service exists at
  `https://gis.ngdc.noaa.gov/arcgis/rest/services/bag_bathymetry/ImageServer`
  (EPSG:4326, service pixel 7.3e-07°).
- Cell size varies by survey and was not cataloged here. BlueTopo is NOAA's
  own compilation of these surveys, already on one datum.

---

## 4. Canada: CHS NONNA-10 and NONNA-100

- Publisher: Canadian Hydrographic Service, Fisheries and Oceans Canada.
  Record updated April 1, 2026.
  ([open.canada.ca record](https://open.canada.ca/data/en/dataset/d3881c4c-650d-4070-bf9b-1e00aabf0a1d))
- Cell size: NONNA-10 is 0.0001° south of 68°N (0.0002° for 68–80°N,
  0.0004° north of 80°N), in cells of 0.1° × 0.1°. NONNA-100 is 0.001°
  (0.002°, 0.004°), in cells of 1° × 1°.
- Coverage: record box −143 to −47, 39.05 to 85. The NONNA-10 index
  shapefile has **72,305 cells**, extent −142 to −47, 40 to 86.
- Salish Sea: **54 NONNA-10 cells** fall in the Canadian box
  (−123.6, 48.4 to −123.0, 49.0), for example `NONNA10_4830N12330W`. So
  10 m coverage exists there. Whether each cell is full or sparse was not
  read.
- Vertical datum: **Chart Datum** (locally derived low-water datum).
  Horizontal WGS84.
- Format: 32-bit GeoTIFF, ASCII XYZ, CSAR, BAG. "Packages" (NONNA-P10) are
  zips of 1° × 1° at 10 m.
- Download: the [CHS NONNA Data Portal](https://data.chs-shc.ca/). The
  record gives its address as `https://data.chs-shc.ca/login`. WCS / WMS /
  WMTS are listed at `nonna-geoserver.data.chs-shc.ca`; the WCS returned
  **HTTP 503** again today.
- License: listed as Open Government Licence – Canada, plus a separate
  **CHS NONNA Licence** ([PDF](https://api-proxy.edh-cde.dfo-mpo.gc.ca/catalogue/records/d3881c4c-650d-4070-bf9b-1e00aabf0a1d/attachments/CHS_NONNA_LICENCE-LICENCE_NONNA_DU_SHC.pdf)).
  Read, not accepted. Its terms: non-navigational use only; it takes effect
  when the user clicks "I Agree" or otherwise uses the data; any derivative
  product must carry a set notice ("…contains intellectual property of the
  Canadian Hydrographic Service…"); CHS copyright "shall not be sold,
  licensed, leased, assigned or given to a third party"; CHS can end the
  licence by public notice and copies must then be destroyed within 15 days.
  **This is a click-through for Josh to accept, not something to script.**

---

## 5. Europe: EMODnet Bathymetry

- Publisher: EMODnet Bathymetry Consortium (contact Shom, France).
  ([DTM 2024 catalog record](https://emodnet.ec.europa.eu/geonetwork/srv/eng/catalog.search#/metadata/cf51df64-56f9-4a99-b1aa-36b8d7b743a1), DOI [10.12770/cf51df64-56f9-4a99-b1aa-36b8d7b743a1](https://doi.org/10.12770/cf51df64-56f9-4a99-b1aa-36b8d7b743a1))
- Latest release: **DTM 2024**. Earlier: 2022, 2020, 2018, 2016.
- Cell size: **1/16 × 1/16 arc-minute (about 115 m)**.
- Coverage: record boxes −36 to 43, 25 to 85 (European seas, Macaronesia,
  Arctic/Barents) and −70.5 to −59.5, 11 to 19 (Caribbean). The live WCS
  coverage `emodnet__mean` is 108,960 × 75,840 cells at 0.00104167°,
  corners (11, −70.5) to (90, 43).
- Vertical datum: **Lowest Astronomical Tide (LAT)**.
- Built from 22,063 survey data sets and composite DTMs, plus satellite
  derived bathymetry from Landsat 8 and Sentinel; gaps filled with GEBCO
  2024 and IBCAO V4.
- Format and download: 59 tiles in Esri ASCII, XYZ, CSV, netCDF, GeoTIFF,
  from the [map viewer](https://emodnet.ec.europa.eu/geoviewer/). Also WMS,
  WFS, WCS, WMTS. WCS capabilities
  (`https://ows.emodnet-bathymetry.eu/wcs`) state Fees NONE, Access
  constraints NONE. Tile service: `https://tiles.emodnet-bathymetry.eu/`.
- License: record lists **Creative Commons Attribution 4.0 International**
  and "DO NOT USE FOR NAVIGATION".
- Finer than 115 m: the record names "a layer with a number of high
  resolution DTMs for coastal regions". Their cell sizes and areas were not
  read (§10).

---

## 6. Australia: Geoscience Australia / AusSeabed

All records are in the [Geoscience Australia catalog](https://ecat.ga.gov.au/geonetwork/).
All list **Creative Commons Attribution 4.0 International**.

| grid | cell | box | download | size |
|---|---|---|---|---|
| **AusBathyTopo 250m (Australia) 2026** ([record](https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/7ff1f558-8ef4-427b-9696-007b76aab2c6)) | 250 m | 92°E–172°E, 8°S–60°S | [zip](https://files.ausseabed.gov.au/survey/AusBathyTopo_Australia_2026_250m.zip) | 2.2 GB |
| AusBathyTopo 30m (Perth) 2026 ([record](https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/61a348f7-077f-476a-b8a2-b8e3feb2a304)) | 30 m | 109–115°E, 28–34°S | [zip](https://files.ausseabed.gov.au/survey/AusBathyTopo_Perth_2026_30m.zip) | 1.1 GB |
| AusBathyTopo (Great Barrier Reef) 30m ([record](https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/0f4e635c-81ec-46d0-9c99-65e5fe0b8c01)) | 30 m | 142–156°E, 10–29°S | [zip](https://files.ausseabed.gov.au/survey/Great%20Barrier%20Reef%20Bathymetry%202020%2030m.zip) | 3.5 GB |
| AusBathyTopo (Torres Strait) 30m 2023 ([record](https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/9091996a-0173-4dba-b734-1b921d1bbe2d)) | 30 m | 139–146°E, 8–13°S | [zip](https://files.ausseabed.gov.au/survey/Australian%20Bathymetry%20Topography%20(Torres%20Strait)%202023%2030m.zip) | 1.43 GB |
| AusBathyTopo (Bass Strait) 30m 2022 ([record](https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/4f1b72d2-f908-4c58-b126-46ccbddab7fe)) | 30 m | 143–150°E, 37–42°S | [zip](https://files.ausseabed.gov.au/survey/Bass%20Strait%20Bathymetry%202022%2030m.zip) | 4.5 GB |
| AusBathyTopo (Northern Australia) 30m 2018 ([record](https://ecat.ga.gov.au/geonetwork/srv/eng/catalog.search#/metadata/1010ac13-e033-489d-b9ce-ae11fd0e11ef)) | 30 m | 121–133°E, 8–18°S | [Esri ASCII zip](https://d28rz98at9flks.cloudfront.net/121620/121620_ESRI_ASCII.zip) | 4.4 GB |

- Vertical datum: the Great Barrier Reef, Torres Strait, Bass Strait and
  Northern Australia records say "where possible, an approximate MSL
  vertical datum", horizontal WGS84.
- The Great Barrier Reef grid mixes multibeam, airborne lidar and satellite
  derived bathymetry (its record).
- The national grid excludes Heard and McDonald Islands and the Australian
  Antarctic Territory (its record).
- Also in the catalog: Kerguelen Plateau and Williams Ridge at 100 m.
- Where it stops: 30 m exists only in the five boxes above. Everywhere else
  in Australian waters the finest confirmed grid is 250 m.

---

## 7. Japan: JODC J-EGG500

- Publisher: Japan Oceanographic Data Center (Japan Coast Guard,
  Hydrographic and Oceanographic Department).
  ([J-EGG500 page](https://www.jodc.go.jp/jodcweb/JDOSS/infoJEGG.html))
- Cell size: **500 m** square grid, on a Lambert conformal conic projection
  per zone (not a latitude/longitude grid). Water only, no land.
- Coverage, three zones: 34–46°N 135–148°E; 30–38°N 128–144°E;
  24–30°N 122–132°E.
- The page warns the data is smoothed and can differ from measured depth
  near coasts and seamounts.
- Download: [mesh picker](https://www.jodc.go.jp/vpage/depth500_file.html),
  behind a form that asks purpose of use and country before the download
  page appears. Not submitted.
- Nothing finer than 500 m was found open for Japan.

---

## 8. New Zealand

- **LINZ (Toitū Te Whenua)** does not publish bathymetry grids for download.
  Its page says: "The LDS does not hold bathymetric data, but instead
  provides indexes", and "All requests for data must be made by emailing"
  LINZ. ([LINZ hydrographic data page](https://www.linz.govt.nz/products-services/data/types-linz-data/hydrographic-data))
- **GEBCO multi-resolution test grid** lists "waters around New Zealand" as
  one of three test areas, at up to 0.001° (~100 m) where measured data
  exists (§2). App download only.
- **AusBathyTopo 250m 2026** reaches east to 172°E, which takes in part of
  New Zealand's waters (§6).
- NIWA's national grid could not be confirmed: every NIWA page tried
  returned 404 (§10).
- Finest confirmed without a request to an agency: GEBCO 15 arc-second
  everywhere, GEBCO multi-resolution up to ~100 m in patches.

---

## 9. Satellite-derived shallow-water depth

| product | publisher | what it is | cell size | coverage | access | license | read on |
|---|---|---|---|---|---|---|---|
| Allen Coral Atlas bathymetry | Allen Coral Atlas partnership | depth from Sentinel-2 (Landsat 8 and Planet Dove where Sentinel-2 is short), median over 12 months, "mapped in centimeters" | **10 m** | shallow tropical reefs; the reef maps span 33°S–33°N | not in the Earth Engine asset (no depth band). Download route not confirmed | not read for the depth layer (the Earth Engine reef maps are CC-BY-4.0) | [methods page](https://allencoralatlas.org/methods/) |
| ICESat-2 ATL24 | NASA / NSIDC | along-track seafloor heights from satellite laser. **Tracks, not a grid** | "Not Specified" | 88°S–88°N, coastal and nearshore | HDF5; **free NASA Earthdata login required** | not read | [ATL24 v2 page](https://nsidc.org/data/atl24/versions/2) |
| Inside EMODnet DTM 2024 | EMODnet | Landsat 8 and Sentinel depth merged into the 115 m grid | 115 m | European coasts | with the DTM | CC BY 4.0 | §5 |
| Inside AusBathyTopo GBR 30 m | Geoscience Australia | satellite depth fills lidar gaps | 30 m | Great Barrier Reef | with the grid | CC BY 4.0 | §6 |

Satellite depth only works in clear shallow water. No open, global,
gridded satellite-derived depth product was confirmed.

---

## 10. Not confirmed

Each of these was looked for and not settled. None is used in the
recommendation as fact.

1. **CHS NONNA services.** `nonna-geoserver.data.chs-shc.ca` WCS returned
   HTTP 503. Whether data can be pulled without the portal, the portal's
   sign-in requirement, total download size, and how full the 54 Salish Sea
   cells are.
2. **NONNA license fit.** Whether the CHS NONNA Licence clause on not giving
   CHS copyright to a third party allows serving derived map tiles to the
   public. The licence requires a set notice on derivative products.
3. **EMODnet high-resolution coastal DTMs.** Their cell sizes, areas and
   download route. Also the download size of the 59 DTM 2024 tiles, and
   whether `emodnet__mean` on the WCS is the 2024 release.
4. **NIWA New Zealand grid.** Cell size, extent, license and download: no
   NIWA page could be read (404 on every URL tried).
5. **JODC terms of use** for J-EGG500, and its file size. Any Japanese
   product finer than 500 m.
6. **AusSeabed survey-level data** finer than 30 m: `ausseabed.gov.au/data`
   returned HTTP 403. Vertical datum of the 2026 national 250 m grid and
   the Perth 30 m grid.
7. **Allen Coral Atlas depth layer:** download route, maximum depth
   mapped, license. Its terms page returned 404.
8. **CUDEM and CoNED license line.** No license statement was read on a
   NOAA or USGS page (the Earth Engine community page calls CoNED CC0).
   CUDEM release dates per tile beyond the year in each file name.
9. **How far offshore CUDEM reaches** in each state, and which coastal
   stretches have no tiles. Only tile-corner ranges were read.
10. **BlueTopo per-source licenses.** The attribute tables were not opened,
    so no check was made for sources with a restrictive license.
11. **NCEI survey BAGs:** cell size per survey, total size, and coverage
    beyond what BlueTopo already compiles.
12. **GEBCO multi-resolution grid:** format, size and vertical datum.
13. **SRTM15+ V2.8** (the version GEBCO 2026 cites) is not in the public
    directory listing; only V2.7 is.
14. **ICESat-2 ATL24 and ETOPO 2022:** file sizes and license lines.
15. **Regions not researched at all:** Asia outside Japan, Africa, South
    America, the Pacific islands outside US territories, the polar regional
    grids (IBCAO, IBCSO) named on GEBCO's menu.
16. From the earlier session, not re-checked today: the count of 43 CUDEM
    tiles for the US Salish Sea (the 8.1 GB figure was re-confirmed).

---

## 11. Recommendation: what to stack

Zoom figures are arithmetic, not from a publisher: a 512-pixel map tile has
about 78,271 m ÷ 2^zoom per pixel at the equator, and less toward the poles
(two thirds of that at 48°N). "Useful to" is the zoom where one map pixel is
about one data cell.

| layer in the stack | where | cell | useful to about | download |
|---|---|---|---|---|
| 1. GEBCO 2026 (with its TID grid, to mark predicted cells) | everywhere | ~450 m | z7–z8 | 4 GB |
| 2. EMODnet DTM 2024 | Europe, Caribbean box | ~115 m | z9–z10 | not confirmed |
| 2. AusBathyTopo 250 m 2026 | Australia | 250 m | z8 | 2.2 GB |
| 3. AusBathyTopo 30 m grids | five Australian boxes | 30 m | z11–z12 | ~15 GB |
| 3. CHS NONNA-100, then NONNA-10 | Canada | ~100 m, ~10 m | z10, z13 | not confirmed |
| 3. CUDEM 1/3 arc-second | US coast (no WA, no CA) | ~10 m | z13 | 10.8 GB |
| 4. BlueTopo | US navigable waters | 4 m mostly | z14 | 96.7 GB |
| 4. CUDEM 1/9 arc-second | US coast and islands | ~3 m | z14–z15 | 204.9 GB |
| 5. CoNED 1 m | US Salish Sea | 1 m | z16 | 71.1 GB |

Points to settle before any bake:

- **One vertical datum per map.** The sources disagree: GEBCO and
  AusBathyTopo are near mean sea level, CUDEM and BlueTopo are NAVD88,
  NONNA is Chart Datum, EMODnet is LAT, NOS survey BAGs are MLLW. Where two
  meet (the US–Canada line in Haro Strait is the first case) depths will
  step unless one is shifted.
- **Salish Sea first.** The whole basin is covered at 10 m or better by
  three confirmed sources: CUDEM 1/9 (8.1 GB, US side), CoNED 1 m (71.1 GB,
  US side including the San Juans) and NONNA-10 (Canadian side, 54 cells in
  the Gulf Islands box). BlueTopo adds nothing there today (0 tiles
  delivered). CUDEM alone is enough for a map layer; CoNED is only worth
  its size if 1 m detail is wanted at z16.
- **NONNA needs Josh.** It is the only source in the stack behind a
  click-through licence, and its geoserver is down.
- **Total download for the full stack, confirmed parts:** about **405 GB**
  (GEBCO 4 + Australia about 17 + CUDEM 1/3 10.8 + BlueTopo 96.7 + CUDEM
  1/9 204.9 + CoNED 71.1), plus EMODnet and NONNA, whose sizes are not
  confirmed. Without the two heaviest US layers (CUDEM 1/9 and CoNED) it is
  about 129 GB.
- **A world-first cut** that needs no sign-in or click-through anywhere:
  GEBCO 2026 + AusBathyTopo 250 m + CUDEM 1/9 for the Salish Sea only =
  about **14 GB**.
- Under the bulk-job rule, none of this is downloaded locally. A bake would
  run in GitHub Actions on one tile first, then once in full when Josh asks.
