# Decatur Solar: threatened and endangered species check

Run 2026-10-01 against OPALCO's project area (`../data/opalco-project-area-postBLA.geojson`) and clearing areas (`../data/decatur-clearing-areas-v3.geojson`). Raw responses are saved next to this file.

**What this shows:** which listed species the agencies say may occur here, and what has actually been recorded nearby. It cannot show that any listed species uses the site. Only a field survey can do that.

Note: an earlier IPaC pull (2026-10-01, morning session) queried a box about 5 km east of the site, in Skagit County. Don't use it.

## 1. Official lists for the footprint

**USFWS IPaC** (`ipac_project_area.json`; San Juan County; "may occur", not observed):
- Endangered: **Island marble butterfly**. Lives on open prairie and dune habitat, so it's unlikely in closed forest.
- Threatened: **Marbled murrelet**, **Bull trout** (marine foraging), **Yellow-billed cuckoo** (riparian; essentially gone from western WA).
- Proposed: **Suckley's cuckoo bumble bee** (endangered), **Monarch** (threatened).
- No USFWS critical habitat on the footprint or within 2 km (`crithab.json`). There are 17 migratory birds of concern, including Bald Eagle and Olive-sided Flycatcher.

**WDFW Priority Habitats & Species**, public layer, within about 2 km (`phs_L*.json`):
- **Townsend's big-eared bat**: state Candidate. The record is sensitive and generalized to the whole township, so its exact location is withheld.
- Pinto abalone potential habitat (state Endangered, marine).
- Surf smelt spawning beach.
- PHS wetlands: freshwater forested/shrub, emergent, and estuarine.
- Exact sensitive locations need a WDFW Sensitive PHS data request (PHSProducts@dfw.wa.gov).

**WA Natural Heritage Program**, current element occurrences within 2 km (`wnhp.json`):
- Three records, all about 2 km east, probably James Island, not on the site:
  - a Douglas-fir / oceanspray forest community (state Threatened ecosystem, S2);
  - two red fescue–camas grasslands (state Endangered ecosystem, S1).
- Data-use terms: non-commercial conservation use; cite WNHP; no use in other web apps without permission.

**San Juan County critical areas** (`sjc_*.json`): no county priority-species polygon on the project area. One county "possible non-tidal wetland" (0.27 ac, mapped non-hydric) intersects it.

## 2. Murrelet nesting habitat (lidar)

Source: NOAA Digital Coast dataset 9495 (2019 San Juan lidar point cloud, EPT), 3.8 M points. 1 m canopy height = highest return minus ground (class 2). Results are in `lidar_canopy_stats.json`.

| | Area A (~6.2 ac) | Area B (~2.3 ac) |
|---|---|---|
| Canopy cover > 5 m | 85% | 56% |
| Median canopy height | 18 m | 9 m |
| 90th percentile | 26 m | 21 m |
| Tallest tree | 36 m | 29 m |
| Tree tops ≥ 30 m | 50 | 0 |
| Tree tops ≥ 40 m | 0 | 0 |

**Reading:** this is mature second growth, not old growth. Old-growth Douglas-fir, the classic murrelet nest tree, is typically 50–70 m. On the drier San Juans, though, old trees can be shorter, and murrelets nest on big mossy limbs. Those relate to a tree's age and diameter, not its height. So lidar makes classic nesting habitat unlikely but cannot rule out individual legacy trees with platforms. A ground check of the largest trees would settle it.

The heights date from 2019; trees grow roughly 0.3–0.5 m a year.

**At sea:** the WDFW/PSEMP survey area "San Juan Islands to Northern Hood Canal" held about 985 murrelets in 2020 (range 296–1,420), down from about 2,111 in 2001. Data via Salish Sea Explorer.

## 3. Recorded nearby

**iNaturalist**, research grade, 2 km radius (`inat_*.json`). Recorded species:
- marbled murrelet (2026);
- **western toad** (2024 and 2025; a WDFW Candidate);
- orca, including Bigg's (2007–2026);
- purple martin (2021);
- humpback whale.

**Every one of these records is location-obscured** (iNaturalist shifts sensitive species at random within a cell about 20 km across). They place the species in the Decatur area, not at the site.

**GBIF**, including eBird, in a 7 × 8 km box around Decatur:
- marbled murrelet: 342 records, 1984–2026, from 17 datasets, so regular in Decatur's waters;
- pileated woodpecker: 130 records;
- purple martin: 18 records;
- western toad: 1 record;
- Townsend's big-eared bat: 0 records.

## 4. Downstream: NOAA Fisheries critical habitat at the drainage outlet

Within about 300 m of where the lidar flow path reaches salt water (48.4989, -122.8176), from NOAA's All Critical Habitat, generalized (`nmfs_ch_outlet.json`):
- **Southern Resident killer whale**, Endangered: "Haro Strait and San Juan Islands (summer core area)".
- **Puget Sound Chinook salmon**, Threatened: nearshore marine, zone N2 ("offshore to a depth of 30 m").
- **Bocaccio** (Puget Sound–Georgia Basin), Endangered: nearshore marine.

Within the wider 2 km area, also yelloweye rockfish (Threatened, deepwater) and green sturgeon (Threatened, marine).

**Reading:** if site runoff reaches the shore (Route A; the culvert check is still open), it enters designated critical habitat for three federally listed species. This is the strongest federal hook.

## What would firm this up
1. A WDFW Sensitive PHS data request for the exact bat and other sensitive records in the township.
2. A WNHP Project Area Report for the parcel.
3. A field check of the largest trees for murrelet platforms, and an amphibian check of the nine wetlands for western toad breeding.
4. The culvert and ditch check, which decides whether site runoff reaches the critical-habitat shoreline.
