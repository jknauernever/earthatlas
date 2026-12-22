# EarthAtlas

Live at earthatlas.org. GitHub: `jknauernever/earthatlas`. Vite + React front end (`src/`), Vercel serverless functions (`api/`), shared logic (`lib/`), data bakes and imports (`scripts/`), GitHub Actions for scheduled data jobs (`.github/workflows/`). Product overview is in `README.md`; per-source notes are in `docs/` and the `*-INTEGRATION.md` / `*-NOTES.md` files at the root.

## Hard rules

- **Never push to `main` without Josh's explicit go-ahead in that conversation.** Treat a push to `main` as a production deploy. Committing locally is fine when asked.
- **Never write to production databases or Vercel Blob, and never delete anything there,** unless Josh asks for that specific write.
- **Never run a publish script with `--force`.** Publish gates (for example `scripts/permits/publish.mjs`) refuse on purpose when upstream data looks wrong. Report the refusal instead.
- **Never close `data-alert` issues.** The watchdog workflow opens them; Josh closes them.
- **Never read out, print, quote or commit `.env*` contents.** Refer to variables by name only. Copy env files with `cp`/`rsync`, never by pasting values.
- **Never overwrite an existing file without showing Josh what is there first.**
- **Ask before any sign-in or secret step.** Never invent a credential.

## Reuse before you build

EarthAtlas subsites reuse existing code and UI decisions as much as possible (Josh, 2026-11-28). Before adding a control or pattern to any subsite, find the one other subsites already use and use that. Build new only when nothing fits, and say so.

- Map tools: `docs/MAP_TOOL_CONVENTIONS.md` (URL state, basemap, search, share, route wiring).
- Anything that moves through time (slider, play, date range, "last N hours"): the shared time bar, `docs/TIME_BAR.md` and `src/components/timebar/`. Never a one-off slider.
- Left-panel rows, legends and sources: `src/components/panel/`.
- For a visual redesign, show Josh options before building.

## Bulk jobs (project form of the global "test small" rule)

Nearly every `npm run ships:*` script, everything under `scripts/bake-*`, and every workflow in `.github/workflows/` is a bulk job.

- Locally, run them on 1–2 items only (`--limit 1`, one month, one day) to prove a change, then stop.
- Full runs happen in GitHub Actions or production, once, and only when Josh asks.
- The `ships:*` scripts load `.env.local`. Check which database that points at before running anything that writes.
- Pass this rule to any subagent.

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` (runs `scripts/ensure-dev-data.js` first) |
| Build | `npm run build` (validates stories, prebuilds stats/species/sitemap, then Vite) |
| Lint | `npm run lint` (currently fails: ESLint config is in the old format) |
| Tests | `npm run test:ships`, `npm run test:whales`, `npm run test:species-of-concern` |
| Stories check | `npm run stories:check` |
| Data health | `zsh scripts/data-check.sh` (read-only) |
| Workflow lint | `actionlint` |

Run the smallest test that covers the change, not all suites.

## Data imports

**No recurring job may depend on a Mac** (Josh, 2026-11-26): no launchd jobs, no cron, no Claude desktop schedules. Recurring work runs in GitHub Actions or as a Vercel cron.

**No database credentials or Blob write token in GitHub** (the repo is public). The pattern every data workflow follows:
- The Actions runner downloads and prepares data with no secrets beyond `CRON_SECRET`.
- Files go to Blob with a one-file upload token from `api/cron/*-upload-token.js` (path allowlist).
- Database writes happen in a `CRON_SECRET`-locked endpoint under `api/cron/` (example: `ships-fcc-weekly.yml` → `api/cron/ships-fcc-lookup.js`).
- A file a person must download by hand is uploaded on a signed-in admin page (example: the IMO scrubber list on `/ships/intake`). Files that may not be republished (IMO GISIS) never go to a GitHub issue or the public Blob store.

`/spills` is baked weekly by `spills-weekly.yml` (inputs staged on Blob under `spills/bake-inputs/v1/`). Its pipeline accident data comes from `phmsa-update.yml`: PHMSA blocks scripted downloads, so a monthly issue (label `phmsa-update`) asks Josh for five public-domain zips, dropped in a comment. The Metro Vancouver check is `ships-mv-weekly.yml` (macOS runner, for the OCR): it stores files that changed in place through `api/cron/ships-mv-permits.js` and reports gone or new files to one issue (label `mv-permits`).

- Daily GFW ship-track chain: `ships-gfw-tracks-bake` → `ships-gfw-month` (one run per month of data) → `ships-gfw-index` → `ships-gfw-identities` → `ships-counts`.
- Others: weekly `ships-noaa-month`, `ct-voyages-bake`, and the `mrms` / `gsmap` / `gmgsi` / `liveocean` / `climatetrace` / `permits` bakes.
- GFW positions normally sit about 4 days behind today; stale after 6 days. `/ships` changelog numbers are stale after 2 days.
- `data-watchdog.yml` runs hourly and opens `data-alert` issues.

`data-watchdog.yml` and `failure-triage.yml` already diagnose failures, re-run blips and assign Josh only when he is needed, so there is no separate daily check to schedule.

To check health by hand, run only `zsh scripts/data-check.sh`. It prints open alerts, failed and stuck runs from the last 24 hours with their key log lines, and data freshness.

The one fix allowed without asking: re-run a still-failing run once with `gh run rerun <id> --failed --repo jknauernever/earthatlas`, and only when the log shows a transient outside problem (upstream timeout, 5xx, rate limit, network drop, upstream returned no data) and it is attempt 1. For anything else, recommend the fix and stop.

## Files that are not in git

- `.claude/` is git-ignored, so the `ship-intake` skill in `.claude/skills/` exists only on disk. Do not delete it.
- All `.env*` files except `.env.example` are git-ignored.
- Raw downloads and bake outputs (`data/*`, `scripts/*/raw`, `scripts/*/build`, `scripts/*/cache`) are git-ignored and large. Never commit them; outputs go to Blob.

## Tools on this Mac

`gh` (account `jknauernever`, HTTPS), `vercel`, `gcloud` (project `earthatlas`), `gdal`, `tippecanoe`, `osmium`, `actionlint`, Node 22. Python work uses `uv` with a per-project `.venv`, not global `pip`.

## Reporting to Josh

Short bullets, plain language, fewer words. For a data problem, say what failed, since when, the likely cause, what visitors to the site see as a result, and what was done or is recommended, with the run or issue link.
