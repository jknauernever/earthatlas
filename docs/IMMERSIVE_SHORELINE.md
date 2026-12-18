# Immersive Shoreline View

360° photos taken from the water along the shore, shown Street View style with the page's shoreline data drawn into
the picture. Viewer: `src/shoreline/waterView/`. On `/friends-staging` only (the `staging` prop of `ShorelineApp`) until
Josh says otherwise.

## Source

- **Who:** EarthViews Conservation Society for the Washington Department of Ecology. Public by law: Washington
  [SB 5104 (2023)](https://app.leg.wa.gov/billsummary?billnumber=5104&year=2023) requires the on-the-water imagery to be
  available to the public and re-surveyed every two years. Credit both and link the source.
- **Photo lists:** one ArcGIS layer per tour, `SCENES_Puget_Sound_<number>` on
  `services8.arcgis.com/TxQysjQOALZc2Dyf` (position and time per photo; yaw, pitch and roll are always 0).
  346 tours and about 420,000 photos on 2026-12-18, from 2023 to 2026.
- **Images:** krpano cube tiles on a public S3 bucket, `cdn.fishviews.com/tours/<tour>/panos/<photo>.tiles/…`.
  No CORS headers, so the viewer shows them as `<img>` on a CSS 3D cube.

## Pipeline (all in GitHub Actions; nothing depends on a Mac)

| Step | Script | What it does |
|---|---|---|
| Catalog | `scripts/shoreline/earthviews-catalog.mjs` | Lists every tour: name, dates, extent, photo count, images present |
| Plan | `scripts/shoreline/earthviews-tours.mjs --plan` | Splits tours into jobs of about 50,000 photos; `--new` keeps only tours not yet published or changed |
| Prepare | `scripts/shoreline/earthviews-orient.mjs` | Per photo: camera tilt (from the sea horizon) and compass heading (from where the sun sits) |
| Publish | `scripts/shoreline/earthviews-publish.mjs` | Per-tour gates, then tour files, tracks and the manifest to Blob `shoreline/immersive/v2/` |

Workflow: `.github/workflows/shoreline-immersive-tours.yml`. It runs every Monday for new or changed tours and publishes
them; an unattended run refuses to prepare more than 60,000 photos. By hand it can prepare `all`, `sjc`, `rest`, or
named tours, and `from_run` publishes the results an earlier run kept. Every run keeps its results as artifacts for 90
days, including `raw.json` (what was measured in each picture), so the sun choice can be reworked without fetching the
images again. Uploads use one-file tokens from `api/cron/shoreline-immersive-upload-token.js` (`CRON_SECRET`).

The older single-tour workflow, `shoreline-immersive-bake.yml`, wrote `shoreline/immersive/index.json`; the site falls
back to that file only while no manifest is published.

## What the site reads

- `manifest.json`: the published tours (number, name, year, dates, extent, photo count, share with a measured heading)
  and `held`, the tours a gate refused. A tour added here shows on the site with no code change.
- `overview.json`: each tour's track as simplified lines, for the map layer.
- `tours/<tour>.json`: one tour's photos. Loaded only for tours near the map view or the open photo.

A photo's id on the site is its tour's number × 100,000 + its number within the tour (`?wv=101414578` is tour 1014,
photo 14578). A bare number under 100,000 means tour 1014, the first one published.

## Heading quality

Each photo carries `q`: 0 sun and its own horizon, 1 sun with a borrowed tilt, 2 taken from its two neighbors, 3 none
(the viewer uses the direction of travel), 4 its images did not load, 5 the direction of travel plus the camera's
mount angle, filled in at publish time from the measured photos near it (`scripts/shoreline/earthviews-fill.mjs`). A white patch counts as the sun only when it sits
within 5° of the sun's true height for that time and place (1.5° with a horizon fit) and no second patch also fits.
Overcast days, winter, and a sun under 10° give few measured headings. `report.json` has the counts per day and stretch.
