# Scrubber-ship calls report — plan

Asked for by Lovel Pratt (Friends of the San Juans), email 2026-10-07 "Port, terminal, and refinery data wish list":
a report for the WA legislature on scrubber-equipped ships calling at WA ports, terminals and refineries,
Jan 1 2025 – Jun 30 2026. For each place: scrubber-ship calls per month, and the number of distinct scrubber ships.

Josh's decisions (2026-10-07):
- **Permanent URL**, not tied to the map: a report page that looks great on its own.
- **Live page + frozen editions.** `earthatlas.org/ships/reports/scrubbers` is always current; dated editions
  (`…/scrubbers/2026-10`) are snapshots whose numbers never change, so figures cited to the legislature stay stable.
- **Time:** headline totals for the selected period, then drill down: period → month → day where the data allows.
- **Place:** WA State → county → city/municipality → port / terminal → ships. Not limited to WA: the same report
  works for any geography we hold data for (BC terminals, US West Coast, and worldwide at port level).
- **Add WA cruise, container and ro-ro terminals** (Lovel's own example is cruise ships at Seattle).
- **Backfill NOAA Jan–Jun 2025** and **add the Columbia River + Grays Harbor** so all WA deep-draft ports are covered.

## What we already have

| Piece | State today |
|---|---|
| Scrubber ships | `lib/ships/scrubberFilter.js`: IMO GISIS scrubber notifications OR MEP Alliance lists OR an active EPA Vessel General Permit that lists scrubber effluent as a treated discharge (since 2026-12-23) (accepted links; name-only matches flagged "inferred") |
| Terminal calls, per-minute AIS | `terminal_calls` (bake `tc4`), NOAA MarineCadastre, **Jul 2025 – Jun 2026**, Salish box only (S edge 47.0°N) |
| Terminal visits, recent | GFW hourly estimates (`activityEstimates.js`), Jul 2026 → now. Good for cargo/tankers, not tugs |
| Port visits, worldwide | GFW port-visit events per ship (`port_visits`), port level only |
| Terminals | 59 (26 WA + 33 BC): oil, bulk, LNG, grain, etc. **No cruise, container or ro-ro berths** |
| Permits / SEPA | 27 WA facilities with permits (Ecology, PSCAA, SEPA) on the terminal Permits tab |

## Gaps to close, in order

1. **Terminals.** Migration widens `terminals.kind` (`cruise_terminal`, `container_terminal`, `roro_terminal`,
   `general_cargo_terminal`). Add WA berths with the existing evidence pipeline (USACE docks + OSM berths):
   Seattle Smith Cove/Pier 91 and Bell St/Pier 66, NWSA Seattle + Tacoma container terminals, Everett, Port Angeles,
   Anacortes, Bellingham, Olympia, Port Townsend; then Columbia River (Longview, Kalama, Vancouver WA) and Grays Harbor.
2. **Places.** Each terminal gets its county and city/municipality from Census TIGER boundaries (public domain),
   stored with source. Unincorporated land is labelled as such, never left blank.
3. **NOAA coverage.**
   - Jan–Jun 2025 for the Salish box: same bake as today, GitHub Actions only. Prove on one day, then the full run
     on Josh's go-ahead, with time and cost stated first.
   - A second, small box for the Columbia River + Grays Harbor coast, Jan 2025 → latest NOAA month. Runs terminal
     calls only (no new track tiles).
4. **Report numbers.** One server query: calls and distinct ships by place × month (× day for drill-down) for
   scrubber ships, plus all-ship totals so a share can be shown. Source per row: NOAA per-minute where it exists,
   GFW estimate after NOAA's latest month, always labelled.
5. **Worldwide section.** "Where else these ships call": GFW port visits for the same scrubber ships, port level.
6. **Page.** `/ships/reports/scrubbers`. Headline numbers, a monthly chart, a place table that drills
   county → city → terminal → ship list (each ship links to its card). Every number carries its source inline.
   Print and PDF friendly. Share card. Shareable URL state (period, place, granularity).
7. **Editions.** A snapshot job freezes the query results as JSON on Blob under an edition id; the edition page reads
   only that file and shows the edition date and the sources' "as of" dates.

## Caveats the page must state (plainly, once)

- "Scrubber-fitted" means a scrubber was notified to the IMO, listed by MEP Alliance, or declared to EPA by the operator on an active permit. Not being on either list
  doesn't prove a ship has none.
- A call means a ship stopped at a berth (NOAA rule: under 0.5 kn within the berth radius for 15+ minutes), not that
  it ran its scrubber there.
- Months after NOAA's latest release are GFW estimates (hourly positions), shown separately and labelled.

## Settled (Josh 2026-10-07)
- **Cruise ships count every call** (a ship at Pier 91 every week = one call per week).
- **Port-authority terminals are split from private docks** (refineries, private industrial docks): each terminal
  carries an ownership class (`port_authority` / `private`) with its source, and the report totals both separately.

## Ships in the water (Josh 2026-12-01)

Asked for by Jill Marrack (Islands Trust: scrubber-fitted ships by ship type per area "unrelated to specific ports") and Lovel Pratt
(count ships that pass through without docking; time in WA State waters by Port of Vancouver traffic, and in Canadian waters by ships
leaving WA ports). Code: `lib/ships/waterPresence.js` (rule, store, report read), `scripts/ships/bake-ais/water_presence.py`,
`scripts/ships/water-presence.mjs`, migration 045, the "Ships in the water" step of `ships-noaa-month.yml`.

- **Data:** NOAA MarineCadastre per-minute AIS, salish-v6 box. On the Blob index for 2025-01 → 2026-06. Recorded live AIS and GFW
  hourly positions are not used (later months show "No data yet").
- **Areas:** inside the Salish Sea limits (south 47.0°N, west -124.75°; east -122.05° and north 49.6°N are the AIS box). Washington
  waters = US side, British Columbia waters = Canadian side of NOAA Office of Coast Survey "U.S. Maritime Limits and Boundaries"
  boundary B0098 (legal authority: International Boundary Commission; US Government work), stored with its retrieval URL in
  `lib/ships/data/usCanadaWaterBoundary.json`. NOAA's service says the lines are not the official depiction. The Columbia River and
  the outer coast are not counted.
- **Rule (wp1):** passenger, cargo and tanker AIS types (60–89). Time = seconds between consecutive positions on the same side no more
  than 10 minutes apart, under way or stopped (< 0.5 kn); never filled across a silence, the boundary or midnight UTC. Passage = presence
  in an area; away 60 minutes or less is the same passage. Passing through = stopped under 60 minutes in total AND no terminal call or
  anchorage stay on that side during the passage (the stopped test covers berths that are not in the terminal list).
- **Proof (2026-06-15, one day):** 341 large ships, 5,192 ship-hours (US 2,523, Canada 2,669); MSC ADONIS outbound from Vancouver shows
  30 minutes in Washington waters at Turn Point and the outbound lane in the Strait of Juan de Fuca.
- **Live 2026-12-01:** migration 045 on production; all 18 months (2025-01 → 2026-06) counted by `ships-noaa-month` run 46715164528
  (`waters_only=true`): 272,934 rows. New NOAA months are counted by the same workflow's weekly run. To recount months, dispatch it
  with `months` and `waters_only=true`.
  A month goes to `op=importAisMonth` (kind `water`) in parts and counts only when the last part lands.
- **Fixed 2026-12-23:** the report's IMO guard compared a 7-digit IMO with NOAA's `IMO9519779`, so it never fired. It now reads both
  forms (calls and waters alike).

## NOAA months only, and a period that follows NOAA (Josh 2026-12-03, "for now")

- `NOAA_ONLY` in `lib/ships/scrubberReport.js`: the live report counts only the months of the terminal-calls bake that NOAA covers
  (`noaaMonths`: `months` less `recorded_months`). No recorded-live-AIS months, no GFW estimates, so the terminals NOAA's receivers
  don't reach (Howe Sound, Texada) are not in it. `false` brings all of that back; nothing was deleted.
- `op=scrubberReport` and `op=scrubberTerminal` take no `to` = through NOAA's newest month (`coverage.latest`); a `to` past it stops there.
  The page keeps `to` out of its address unless the reader picks an earlier month, so the default view grows when `ships-noaa-month`
  (Mondays, GitHub Actions) imports a new month: calls, and ships in the water (rule wp1), in the same run.
- Frozen editions are untouched.
