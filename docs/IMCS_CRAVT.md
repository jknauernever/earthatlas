# IMCS Network — CRAVT and other tools (evaluated 2026-10-02)

IMCS Network = International Monitoring, Control and Surveillance Network (fisheries enforcement). Site: <https://imcsnet.org>.
Facts below come from public pages, checked 2026-10-02. Only the home, sources, browse and contacts pages and one vessel record were fetched; nothing was scraped.

## CRAVT — Combined Regional Authorised Vessels Tool
<https://cravt.imcsnet.org> — public, no login.

**What it is:** it merges the authorised-vessel registers of 8 RFMOs and RFBs into one record per vessel. Each vessel gets an `IMCS-XXXXXXXX` id.

| Register | Active vessels | Last pull |
|---|---|---|
| CCSBT | 849 | 2026-10-01 |
| FFA | 821 | 2026-10-02 |
| IATTC | 4,717 | 2026-10-02 |
| ICCAT | 13,403 | 2026-09-21 |
| IOTC | 5,300 | 2026-10-02 |
| NPFC | 1,084 | 2026-10-02 |
| SPRFMO | 2,171 | 2026-10-02 |
| WCPFC | 3,037 | 2026-10-02 |

Registers are pulled almost every day.

**Vessel page** (`/vessel/IMCS-…`, sample: ORANGE FROST, IMO 9797656):
- **Header:** flag, IMO, IRCS, type, port of registry, length, beam, depth.
- **Per active listing:** the RFMO's own vessel id, its effective period, when it was last updated, and a **link to the original RFMO record** (good for inline provenance).
  - Also: registration number, LOA, engine kW, fish-hold m³ and crew count.
  - Also: owner name, operator name and vessel master name. These are published on the RFMOs' public registers (WCPFC lists the master), so they may be shown under the site-wide rule that public source data is showable.
- **Vessel history:** every name, IRCS and flag on every register, with dates and **de-listing** markers. For example, the sample was renamed from HSIANG HAO, changed call sign HOFD→PJGI→3E9584, and moved flag between Panama and Curaçao.
- **Official registry photos** (IOTC, NPFC, SPRFMO) hosted at `/sites/default/files/vessel_photos/…`.
- **"Vessel Contacts" search:** owners, operators and masters, searchable by name or company IMO. Showable where it matches what the source registers publish; anything not published by a public source stays off the site.

**Access and terms:**
- The site says: "A CRAVT API … can be made available on request. The API will be made available for non-commercial use at no charge." Contact: connect@imcsnet.org.
- Footer: "©2026 IMCS Network. All rights reserved." No open data licence is published.
- robots.txt does not block `/vessel/`, but "all rights reserved" plus an offered API means **the API is the route; do not scrape**.

## Other IMCS tools — not useful as data sources
- **Network Map** (`/imcs-map`): a Leaflet map of EEZs (member/other `.pbf` tiles) on a Carto basemap. It is derived boundary data; we can get EEZs from Marine Regions directly.
- **Library, Reports, JAC fisheries-intelligence reports:** PDFs. The Joint Analytical Cell is IMCS, TMT, GFW, Skylight and C4ADS. Usable as cited context, not as a data feed.
- **Learning portal** (learn.imcsnet.org) and **Community** (circle.so): training and members only.

## How it compares with what /ships already has
- `lib/ships/gfw.js` already imports GFW `registryPublicAuthorizations`. That gives the register code and date range only. GFW sources the same RFMO lists (via TMT), plus the TMT IUU list.
- **What CRAVT adds:**
  - per-register vessel details (hold capacity, engine power, crew)
  - de-listing dates
  - differences between registers for the same vessel (flag, call sign or name disagreeing)
  - a deep link to each RFMO's own record
  - official photos
  - near-daily freshness
- **What CRAVT doesn't cover:** it lists fishing vessels and carriers/reefers only, not merchant shipping. It has no positions and no IUU list.
