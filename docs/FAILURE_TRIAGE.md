# Failure triage: known patterns

`.github/workflows/failure-triage.yml` reads this file before judging a failed data workflow. Add a line whenever a new
kind of failure turns up, with how it was settled. Verdicts:

- **transient**: the next attempt will very likely pass with no change (network blip, read lag, one-off 5xx). Triage
  re-runs the failed jobs once. If the re-run fails too, Josh is told.
- **upstream_outage**: a service we fetch from says it is down or in maintenance. Bakes retry on their own schedule;
  Josh is told only if the alert is still open after 48 hours.
- **needs_josh**: anything that will fail again until a person acts: a code bug, a missing/expired/revoked secret,
  a quota or billing limit, a source that changed format or moved, a permissions error, a job that keeps timing out.
  When unsure, choose this.

## Seen before

| Pattern in the log | Verdict | Notes |
|---|---|---|
| `URLError` / `getaddrinfo` / `Temporary failure in name resolution` / `ECONNRESET` / `fetch failed` on one call | transient | Runner network blips (2026-11-01 rain bakes). Retries exist in `_rain_common.py`, permits, overlap bakes. |
| `TimeoutError: The read operation timed out` posting to `clouds-ingest` (mrms / gsmap / gmgsi) | transient | Several runs in a row 2026-11-10 18:50–19:20, then recovered with no change. `publish()` in `_rain_common.py` now retries it; a failure after those retries that clears within the hour is still transient. |
| Blob `verify … total X vs Y`, or a pointer/index read back at the old version right after an upload | transient | Vercel Blob read-after-write lag on overwritten files (ct-voyages 2026-10-29, aisstream-month 2026-11-04). Fixed with re-read loops; a recurrence after those fixes is still transient. |
| Conclusion `startup_failure` with no log, workflow file unchanged, earlier runs fine | transient | GitHub Actions hiccup (gmgsi-bake 2026-11-11). GitHub can't re-run these; the next scheduled run is the retry. A workflow-file change since the last success makes it needs_josh (YAML error). |
| HTTP 520–524 / 502 / 503 from Cloudflare in front of GFW, SkyTruth, NOAA etc. once | transient | |
| GFW `404` with "temporarily unavailable because of infrastructure constraints" | upstream_outage | NOT an outage that clears by retrying: GFW switched off `group-by=VESSEL_ID`/`MMSI` with `spatial-aggregation=false` on purpose on 2026-11-03 (their notice and API release notes; no restore date). Since 2026-11-09 the tracks bake asks GFW first (`probe.py --gate` in the plan job) and skips its fetch while paused, so this failure should only appear if the pause starts or returns mid-run. Say in `summary` that GFW has the feature switched off and that the bake resumes by itself when GFW restores it; tracked in the open issue "Data source paused: GFW per-vessel positions". The job's `PROBE` lines (scripts/ships/bake-gfw/probe.py) show what GFW serves at that moment: trust their verdict line. |
| SkyTruth Cerulean maintenance / HTML page instead of JSON | upstream_outage | Announced windows by email (e.g. 2026-11-06 20:00 UTC). |
| gsmap `GSMaP FTP failed (ConnectionResetError …)` with `JAXA status: UPSTREAM OUTAGE` or `their site is unreachable too` | upstream_outage | JAXA EORC outage 2026-11-18 (their "Sorry Page" covered web and FTP; the GSMaP Real-Time Office emailed it as planned facility maintenance, restore date to follow). Only `their site is up and shows no outage notice` with a failing FTP is needs_josh (login/host change). |
| Copernicus / CMEMS / LiveOcean / GSMaP FTP "service unavailable", empty listing for the newest file | upstream_outage | LiveOcean failed several runs 2026-10-14/15 then recovered on its own. |
| `BlobError` about client `put` options (`addRandomSuffix`, `allowOverwrite`, `cacheControlMaxAge`) | needs_josh | Code bug (soc-critical-habitat 2026-11-03, fixed d845dd5). |
| `401` / `403` / `invalid token` / `CRON_SECRET missing` / expired credentials | needs_josh | A secret needs rotating or setting. |
| Python `ImportError`, JS `SyntaxError`/`TypeError`/`ReferenceError`, a `KeyError` on source data | needs_josh | Code or source-format change. |
| ships-fcc-weekly `GATE REFUSED the FCC file` (HTTP 409 from `ships-fcc-lookup`) | needs_josh | The FCC file has under 90% of the lookup table's rows; nothing was changed. Either FCC posted a short file (wait for next week's, then re-run) or the reader broke on a format change (`lib/ships/fccLookup.js`). Never transient: a re-run reads the same file. |
| ships-mv-weekly `could not run: Navigation timeout` / `no document could be read` | transient | Metro Vancouver's site search or site was slow or down for that run (2026-10-30 on the Mac job, fine four hours later). needs_josh if every document answers 403 on several runs: the runner's address is being refused, and the check has to run somewhere else. |
| floods-bake `HTTP 5xx`, `NOAA returned only N of M gauges`, or `N of M gauges could not be read` | transient | NOAA's gauge service sometimes answers empty or short for a while (seen 2026-12-28). The bake keeps the last good file and runs again within the hour. |
| floods-bake `GATE REFUSED: only N gauges / warning areas, down from M` | transient | One of the sources answered short. needs_josh if it repeats 3+ runs in a row: the source changed. `the new list has lost N rivers` is always needs_josh (code bug). |
| floods-bake `every gauge failed` in the flood maps step | upstream_outage | NOAA's flood map library or USGS's river outlines are down. River levels were already published in that run. |
| wet-ground-bake `HTTPError 5xx`, `URLError`, `ConnectionResetError` | transient | NOAA's cloud bucket dropped the connection after 4 tries. Finished frames are kept and the next run (3 hours) picks up the rest. |
| Same workflow failing the same way 3+ runs in a row | needs_josh | Even if each one looks transient. Exception: every one of them is the same upstream outage message (or PROBE says so) → still upstream_outage; the 48 h rule escalates it once. |

## Live AIS recorder

`.github/workflows/recorder-triage.yml` reads this section. It is not a GitHub workflow that failed but a service that
stopped: the Fly.io app `earthatlas-aisstream` (one machine, 256 MB, volume `aisdata` mounted at `/data`), running
`scripts/ships/aisstream/recorder.mjs`. It holds a live connection to Open Waters AIS, polls Washington State
Ferries, writes hourly files to the volume, builds a day file after midnight UTC, and uploads a live snapshot to Blob
every 60 seconds.

(aisstream.io, the first feed and the source of the name, shut down on 2026-12-30.)

There are two, running the same code, called "main" and "backup" in messages to Josh: the **primary** (`earthatlas-aisstream`, region sjc) and the **standby**
(`earthatlas-aisstream-b`, region lax, `RECORDER_ROLE=standby`). Both record everything. Each writes a heartbeat to Blob
every minute (`ships/live/recorder-a.json`, `recorder-b.json`). The standby keeps its day files in its own folder
(`…/aisstream-b`; the daily build merges the two) and publishes the site's snapshot only while the primary's heartbeat
is more than 3 minutes old. "Down" means a recorder's heartbeat is 10+ minutes old. One down with the other recording
loses nothing; both down loses every minute. The same code and feeds run on both, so comparing their logs separates a
machine problem (one fails) from a code or upstream problem (both fail the same way).

Who does what when it stops:

- `api/cron/aisstream-guard.js` (Vercel cron, every 5 minutes) restarts the machine at 10 minutes and every 15 after,
  sends the phone alerts, and starts the triage at 20 minutes (60 while the other recorder is covering).
- The recorder restarts itself after an hour with no AIS data; that alone sends no alert. A silent feed gets its own issue
  from `data-watchdog.yml` ("Live ship feed is silent").
- The recorder itself deletes old days that are already on Blob when its disk passes 85%, and no write to the disk can
  crash it (since 2026-11-29).
- Triage may ask for one thing, `action: restart` (start a stopped machine, restart a running one). Everything else is
  written as the next step for Josh: growing the volume (`fly volumes extend <id> -s <GB> -a earthatlas-aisstream`, then
  a restart), a redeploy (`cd scripts/ships/aisstream && fly deploy --remote-only --ha=false`), setting a secret, a code fix.

| Evidence in recorder.json | Cause | Action | Notes |
|---|---|---|---|
| Log `ENOSPC: no space left on device`; machine events are `exit_code=1` a few seconds after each start | disk_full | none | 2026-11-25: the 1 GB volume filled, every start died in `closeHour`, Fly gave up after a day and left the machine `stopped`. Lost 3.5 days. Fix was growing the volume to 3 GB. A restart cannot help until space is freed. |
| Log `Malformed JSON in file … .ndjson.gz` from `compact.py`, recorder otherwise running | not an outage | none | A half-written last line after a crash (2026-11-29). `compact.py` skips such lines now; the live snapshot is unaffected. |
| Machine `stopped`, last event `exit` with `requested_stop=true` or no crash loop before it | machine_stopped | restart | Stopped by a person, a deploy or a host move and never started again. |
| Events show `oom_killed=true` | out_of_memory | restart once; none if it repeats | `compact.py` / `daypack.py` ran out of memory on full days in 2026-10 (fixed by working in MMSI groups). Repeats mean a code or size change is needed. |
| Machine `started`, log shows the process alive but `live publish failed` with 401/403 or `upload token` errors | uploads_failing | none | `CRON_SECRET` on Fly no longer matches Vercel, or the upload endpoint changed. Recording to the volume continues, so no data is lost yet. |
| Machine `started`, sources reconnecting in a loop, snapshot still being published | upstream_down | none | Open Waters outage. The snapshot stays fresh, so this normally never reaches triage. |
| Exit code 1 at start with a JS `SyntaxError` / `ReferenceError` / missing module right after a new image | bad_deploy | none | Next step: redeploy the previous good commit. |
| Nothing readable (`fly.errors` has 401/403) | unknown | none | The Fly token in Vercel (`FLY_API_TOKEN` primary, `FLY_API_TOKEN_B` standby) is missing, revoked or expired. Say so. |
| Both recorders failing the same way at the same time | as the log says | none | Shared cause: the code (a deploy went to both), a feed, `CRON_SECRET`, or the upload endpoint. A restart of one will not help. |

## Ignore

- `Node.js 20 is deprecated` warnings: not the cause of any failure.
