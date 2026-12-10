# VR and dome output: step 1 survey and plan

Status: written 9 Dec 2026 on branch `vr-dome-outputs`, for Josh's approval. No application code has been written or changed. The brief is `docs/briefs/vr-dome-output-build-brief.md`. Surveyed at commit `4b10506` on `main`.

Where the brief and the repo disagree, this plan follows the repo and lists the difference in section 11.

Change since the brief: on 9 Dec Josh asked for playback in v1, because motion is one of the best ways to communicate this data. The brief left time controls out. Playback is now in scope for all three outputs and is described in section 9.

## 1. Summary of the recommendation

Build one small three.js viewer in a new `src/globe/` folder, loaded only on the new routes. It reads quakes through the existing `src/quakes/quakesService.js`, so it uses the same USGS feed and the same magnitude colors as `/quakes` and `/inmotion`. Three generic routes serve it: `/:subsite/vr`, `/:subsite/dome` and `/:subsite/lab`. Nothing on `/quakes`, `/inmotion` or any other page changes until the final "View in VR" link in step 7.

## 2. Routing

The site is one client-side React Router app (`src/main.jsx`), not a multi-page build. Every unknown path already falls through to `index.html` by the catch-all rewrite at the end of `vercel.json`, so `/quakes/vr` and `/quakes/dome` reach the app today without any hosting change.

Proposed wiring:

- Three routes in `src/main.jsx`, placed beside the existing `/:subsite/stories` routes and above the `/*` catch-all: `/:subsite/vr`, `/:subsite/dome`, `/:subsite/lab`. All three lazy-load one chunk, the way `SpillsReport` and `StoryPage` do, so three.js never loads on other pages.
- Each route is a thin page that reads `:subsite`, looks the layer up by id, and passes `{ layer, output }` to the viewer. A subsite with no registered layer shows a plain "no VR view for this subsite yet" page.
- `src/components/AccountAvatar.jsx` is drawn on every page from `main.jsx`. It already skips story pages by a path test. The same test gets the three new paths, so nothing floats over the dome image or the headset page.
- Each page sets `noindex, nofollow` at mount, the pattern `/josh` and the report pages use.

`docs/MAP_TOOL_CONVENTIONS.md` section 7 lists five places to touch for a new tool. Until step 7 only two apply (the component and the route). The `vercel.json` rewrite, the `scripts/generate-route-html.js` entry and the `scripts/generate-sitemap.js` entry all exist to make a page findable, and these pages are meant to be unlisted. At step 7 the route html entries (title and share card) are added for `/quakes/vr` and `/quakes/dome`; the lab page stays out for good.

## 3. What renders the globe today

Both `/quakes` and `/inmotion` render with Mapbox GL JS (`mapbox-gl` 3.24).

- `/quakes` (`src/quakes/QuakesApp.jsx`) is a flat Mercator Mapbox map, not a globe. Quakes are one Mapbox circle layer.
- `/inmotion` (`src/systems/SystemsApp.jsx`) is a Mapbox map with `projection: 'globe'`, with the animated layers drawn on separate 2D and WebGL canvases laid over it and positioned by Mapbox's projection.
- `/live` (`src/live/LiveGlobe.jsx`) is also a Mapbox globe.

There is no three.js, deck.gl, Cesium or MapLibre anywhere in the repo, and no WebXR code.

## 4. Renderer decision

Recommendation: the brief's second path. A separate, small three.js scene (sphere, Earth texture, points) that reuses the data service but none of the map code.

Reasons:

- Mapbox GL JS owns its own canvas, camera and render loop. It has no WebXR session support, no stereo or head-tracked cameras, and no way to render to a cubemap for a fisheye. Its current documentation describes globe as a map projection with atmosphere styling and nothing more, and notes that globe still does not support custom layers, which rules out drawing a three.js scene inside it.
- three.js has first-class WebXR (`renderer.xr`), controller rays and grips, and `CubeCamera`, which is the standard base for a domemaster fisheye.
- Meeting the brief's main structural rule (scene and camera independent of the output mode) requires owning the camera. Mapbox does not allow that.

Cost: one new dependency, `three`, in a lazy chunk. This is the brief's "one justified exception" to adding a second globe library. No other new dependency is planned. Text is drawn to canvas textures (no text library), and controllers are drawn as simple rays and shapes (no controller models fetched from an outside CDN).

Not recommended: rebuilding `/inmotion` on three.js so the site has one globe. That is the /inmotion lab brief's territory and is far larger than this project.

## 5. How /quakes gets its data

There is no EarthAtlas API or database behind `/quakes`. The browser fetches the public USGS GeoJSON summary feeds directly, through `src/quakes/quakesService.js`.

- Feed: `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/{all|1.0|2.5|4.5}_month.geojson`. `/quakes` defaults to `all_month` (every recorded quake for about 30 days, roughly ten thousand events).
- Shape after `fetchQuakes()`: a flat list, newest first, of `{ id, mag, depth (km), place, time (epoch ms), lat, lng, url, sig, tsunami, felt }`.
- Time window: `/quakes` defaults to Month (30 days), with Today, 24 h, 48 h and Week presets on the shared time bar. It does not default to 7 days.
- Refresh: once per page load. `/quakes` never polls.
- Colors: `MAG_RAMP` and `magColor()` in `quakesService.js`, yellow (M-1) through red (M3 to M6) to indigo (M8). The same stops are typed into the Mapbox paint expression in `QuakesApp.jsx`.
- Size: Mapbox circle radius interpolated linearly on magnitude 1 to 9. Opacity steps down with age (6 h, 24 h, 72 h).
- Units: search radius in miles; depth is shown in km.

`/inmotion` already reuses this service for its own quakes layer: `fetchQuakes('2.5')`, filtered to M3.0+, 30 days.

## 6. Layer contract mapping and registry

### Mapping USGS to the contract

The viewer calls `fetchQuakes('2.5')` unchanged and a quakes layer module turns each event into a contract feature. Nothing in `quakesService.js` changes.

| Contract field | From | Note |
|---|---|---|
| `id` | `id` | USGS event id |
| geometry | `lng`, `lat`, `depth` | depth kept in km in the data |
| `time` | `time` | converted from epoch ms to ISO 8601 |
| `value` | `mag` | |
| `label` | `mag` + `place` | "M5.8, 12 km SW of Ferndale, CA" |
| `details` | `depth`, `time`, `felt`, `tsunami` | Depth, local time, "Felt by N people" and a tsunami flag when present |
| `source_url` | `url` | the USGS event page |

Descriptor for quakes: `id: 'quakes'`, `title: 'Earthquakes'`, `unit: 'M'`, `value_range: [2.5, 8]`, color ramp imported from `MAG_RAMP` (not copied), credit "USGS Earthquake Hazards Program" with the feed link, `refresh_seconds: 300`, `max_features: 2000`, default window 7 days, and a `playback` block (`span_days: 30`, `seconds_at_1x: 30`, `trail_hours: 48`) that tells the viewer how to play the layer through time. One extra descriptor field is proposed beyond the brief: `significant_value` (4.5 for quakes), which the dome's "next significant item" control needs and which keeps that rule out of the viewer.

Data proposed: load the past 30 days at M2.5+ (roughly 1,500 to 2,000 quakes, an estimate to confirm in step 2; this is exactly what `fetchQuakes('2.5')` returns). At rest the globe shows the past 7 days, the brief's default, a few hundred quakes. Playback runs through the full 30. If a busy month goes over `max_features`, the smallest quakes are left out first. This is a subset of what `/quakes` shows by default (30 days, all magnitudes, about ten thousand), which is several times over the headset budget. See section 11.

### Validation (step 2)

A JSON Schema for the descriptor and for a feature, checked with `ajv`, which is already a dev dependency and already used by `scripts/stories/validate.mjs`. Run as `npm run test:globe` (`node --test`, the same form as `test:ships`), with a small saved sample of the USGS feed as the fixture so the test needs no network.

### Registry

The repo has one registry-like file, `src/systems/layerDefs.js`. It is /inmotion's own: about 1,800 lines, 23 entries including `quakes`, each mixing data loading with Mapbox-era rendering options, popups, AI explainer text and icons, and it imports the Climate TRACE, storms and fungi modules. It is not a general layer registry, and importing it into the headset viewer would pull all of that into the VR bundle.

Proposal: a small descriptor folder, `src/globe/layers/` (`index.js` listing layers by id, `quakes.js`), using the same ids as `layerDefs.js` and importing the shared facts (ramp, feed, source link) from the same service modules that `layerDefs.js` imports. The two cannot drift on data or colors because neither owns them. This is technically a second list of layers, which the brief says to avoid, so it needs Josh's yes. The alternative, splitting `layerDefs.js` so both can share it, means editing /inmotion, which this brief puts out of scope.

## 7. Hosts and branding

One Vercel deployment serves every host. `src/lib/brand.js` picks a partner brand by hostname (`explore.sanjuans.org` and `sanjuans.earthatlas.org` are the Friends brand), and only the upper-left chip (`SiteBrand`), the "Powered by" footer and the Mapbox token change. `middleware.js` retitles link previews for bots on partner hosts.

Consequences for this project:

- The new routes will exist on explore.sanjuans.org the moment they exist on earthatlas.org. There is no per-host route list. Nothing on that host is touched or broken, and nothing links to the new routes, so in practice they are invisible there. Blocking them on partner hosts would take an explicit host check; this plan does not add one in v1 and leaves the "offer them there" decision open as the brief says.
- Screen mode uses the standard `SiteBrand` chip, so it would show the Friends brand on the Friends host with no extra work. Headset and dome modes show a one-line text credit only.
- The viewer does not use Mapbox, so partner token billing does not apply.

## 8. What from /quakes is dropped in v1

Kept: live USGS quakes, magnitude size and color with the same meaning, per-quake details (magnitude, depth, place, time, USGS link), legend, time window label, source credit, and playback through the past 30 days (added 9 Dec, section 9).

Dropped, as the brief lists: location search, search radius, time filters (the Today, 24 h, 48 h, Week, Month choices and the draggable date range), magnitude filters, side panels.

Also dropped, not named in the brief:

- Basemap choice (Dark, Satellite, Light, Streets) and the photo picker. The globe has one Earth texture.
- Place labels, borders and street-level zoom. Zoom stops at roughly regional scale.
- The timeline chart, daily count chart and stats strip (count, max, average magnitude).
- Share control, per-view share cards and the clip recorder.
- Shareable URL state (camera, filters). The only URL parameters are the dome ones (`preview`, `preset`, `fov`, and globe position and size).
- "Use my location" and the zoom indicator.
- The methodology and sources panel, reduced to the one-line credit. The step 7 link back to `/quakes` covers the long version.
- Hover tooltips (the brief requires nothing depend on hover).
- Age-based fading is kept in a simpler form (newest brightest); the exact 6 h, 24 h, 72 h bands may be merged if they do not read in the headset.

## 9. Playback

What it does: press play and the past 30 days run forward in about 30 seconds at 1x, the same pace `/quakes` uses. Each quake pulses in at its moment, sized and colored by magnitude, then fades over a trailing period (48 hours to start, tuned at the first checkpoint). When playback reaches now, the globe returns to the resting 7-day view and live refresh resumes. Pace and trail come from the layer descriptor, so a later layer (fire, ships) plays through the same viewer with its own numbers.

Controls per output:

- Screen: the shared time bar from `src/components/timebar/` (`TimeBar.jsx`, `speedGroup()`), as `docs/TIME_BAR.md` requires. Play, step, a draggable timeline, Speed 1x / 2x / 4x and the Now pill. The "Show" length choices that `/quakes` puts on the bar are left off, since time filters stay out of v1.
- Headset: a small panel under the legend with a play and pause button, the date on screen and a progress line, worked with the controller ray. A controller button also toggles play. Speeds are the same 1x / 2x / 4x.
- Dome: Space plays and pauses, number keys 1, 2, 4 set speed, Home returns to now, with gamepad equivalents. The date is drawn large on the lower front of the dome. `?play=1&loop=1` starts playing and loops, for an unattended show.

How it is built: the scene holds one time cursor. Markers are sorted by time, so playing moves two positions in one list and updates marker opacity and size in buffers that already exist. Nothing is allocated per frame, which keeps it inside the headset budget.

One thing to know: the repo's shared playback clock, `usePlayback`, runs on the browser page's animation frames, and those stop while a headset is in an immersive session. Screen mode uses `usePlayback` and the shared bar directly. Headset and dome modes advance the same cursor from the viewer's own render loop, with the same rate rule and speeds. It is the same behavior from two drivers, not a second time control design.

Build order: screen playback lands in step 3, headset in step 4, dome in step 5.

## 10. Test setup

### On the Mac

- One command: `npm run dev:vr`, a new script that starts the existing Vite dev server and prints the URLs to open. The viewer needs no Mapbox token and no `.env.local`, so it works from a fresh clone.
- Test hub: `http://localhost:5173/quakes/lab`. Large buttons for screen, VR, dome fisheye, dome preview, and dome preview with the Mu 2 preset. It shows the build version (git short SHA, added as a Vite `define`; none exists today) and whether the browser reports WebXR support.
- VR without a headset: Meta's Immersive Web Emulator extension in Chrome. The current release is version 2.0, which is turned on per site from a toolbar button, so the guide will be written against 2.0. `localhost` counts as a secure origin, so "Enter VR" works there.
- Dome without a dome: `/quakes/dome?preview=1` in any browser.

### On the headset

WebXR needs HTTPS. Vercel previews are switched off for this repo (`vercel.json` deploys `main` only), so a pushed branch produces no URL. Two paths are proposed:

1. At checkpoints, the stable path: with Josh's explicit go-ahead each time, merge the branch to `main`. The routes are unlinked and `noindex`, in their own lazy chunk. Josh bookmarks `https://earthatlas.org/quakes/lab` in the Quest browser once and it always shows the latest reviewed build. This matches how the repo ships today and the brief's "v1 ships on earthatlas.org and is not linked until step 7".
2. Between checkpoints, the quick path: `npm run dev:vr:tunnel`, one command that starts the dev server and a Cloudflare quick tunnel (`cloudflared`, no account needed) and prints an HTTPS URL. The URL changes on every run, so it is for a quick look, not a bookmark. Needs `brew install cloudflared` once and a dev-only `allowedHosts` line in `vite.config.js` (Vite 5.4.21 refuses unknown hosts).

Neither needs a cable or developer mode. An optional third path, a fixed preview address such as `vr.earthatlas.org` pointed at a `vercel deploy` preview, would give a stable non-production bookmark, but needs a one-time domain setup by Josh and a check of the project's preview protection setting, which is not visible from the repo.

### Guide and checkpoint notes

The plain-language guide covers everything the brief lists in "What Claude Code must deliver for testing", item 4. Proposed file name `docs/VR_DOME_TESTING.md` (see section 11). Each checkpoint ends with a short "how to see this" note: the exact URL and three or four things to try.

## 11. Where the brief does not fit the repo

1. No API serves quakes. The brief describes layers as GeoJSON "served by the existing API" and outputs reading "the same endpoints or queries that feed the subsite". For quakes there is no endpoint; the browser calls USGS. The contract is therefore applied in the browser by a layer module on top of `quakesService.js`. Layers that do have an API (fire, ships) will map from their endpoints the same way. No new API route is proposed.
2. Default window. The brief says 7 days and asks to confirm against `/quakes`. `/quakes` defaults to 30 days and all magnitudes, about ten thousand events, against a headset budget of "a few thousand at most". Proposed: 30 days at M2.5+ loaded, the past 7 days shown at rest, the full 30 used for playback. The VR and dome views will show fewer quakes than the `/quakes` default view, though every quake shown is also on `/quakes`.
3. Live refresh. `/quakes` loads once and never refreshes. The new outputs refresh every 5 minutes (paused during playback), so they can show a quake that an open `/quakes` tab has not loaded yet. Adding refresh to `/quakes` would be a change to that page, which is out of scope.
4. Depth units. The brief says US units (miles), "matching the rest of the site". `/quakes` and `/inmotion` both show quake depth in km, and USGS place names arrive in km ("12 km SW of..."). Proposed: depth as miles with km in parentheses ("6 mi (10 km) deep"), place names left as USGS writes them.
5. Layer registry. Covered in section 6. The only existing registry is /inmotion's and is not reusable as is.
6. Preview deployments. The brief prefers "a preview or staging deployment if the hosting supports one". The hosting supports them but this repo has them switched off, and the repo rule is that a push to `main` is a production deploy needing Josh's go-ahead. Covered in section 10.
7. Route wiring. Three of the repo's five required places are skipped on purpose until step 7. Covered in section 2.
8. Doc names. The brief names the guide `docs/testing-vr-dome.md`. Docs in this repo are upper-case with underscores (`docs/TIME_BAR.md`), so `docs/VR_DOME_TESTING.md` is proposed. Existing briefs live under `docs/design/` (for example `docs/design/stories-split/stories-template-build-brief.md`); this brief and plan are in `docs/briefs/` as Josh asked.
9. "/quakes shows a globe". It does not; it is a flat map. Only `/inmotion` and `/live` are globes. This does not change the plan, but "the same globe as /quakes" should not be expected.
10. Reuse rule (`CLAUDE.md`, "Reuse before you build"). The shared legend, panel rows and popup sheets are DOM components, several tied to Mapbox. Screen mode reuses `SiteBrand`, the panel's legend and source components and their styles where they work without a map. The shared time bar is reused as is in screen mode. Inside the headset and on the dome nothing DOM-based can be shown, so those legends, labels and playback controls are new, drawn into the 3D scene from the same descriptor.
11. Earth texture. The repo has no Earth image; every globe today gets imagery from Mapbox or tile services. Proposed: NASA Blue Marble (public domain), committed under `public/globe/` at 2K and 4K. The headset uses 4K by default. An 8K copy for the dome and desktop is a few megabytes and is decided in the step 6 performance pass (in `public/` or on Blob, which would need Josh to upload it).
12. Lint. `npm run lint` currently fails for the whole repo (old config format), so it cannot gate this work. The contract test is the automated check.

## 12. How the three outputs are built (short form)

- Scene: one Earth sphere, one instanced mesh for all markers (a single draw call), buffers reused across refreshes so nothing is allocated per frame. New quakes are found by id on refresh and pulse in. Selection casts a ray to the sphere and picks the nearest marker.
- Screen: one perspective camera with damped orbit and fine zoom steps, tap to select.
- Headset: the same scene through `renderer.xr`; grab to spin, two hands to scale, thumbstick fallback, trigger to select; legend and details on canvas-texture panels beside the globe.
- Dome: a cube camera at the dome center, resampled to a fisheye by one full-screen shader with the lens mapping as a parameter (equidistant by default). Labels, legend and credit are meshes in the scene, curved along the lower front, so the fisheye handles them like everything else. Keyboard and gamepad controls. The Mu 2 preset is the 2160-pixel circle in 3840 x 2160 at 175 degrees.
- Dome preview: the fisheye is rendered to a texture and mapped onto the inside of a hemisphere, viewable on screen and in the headset.

Proposed layout: `src/globe/` with `GlobePage.jsx`, `LabPage.jsx`, `scene/`, `outputs/` (`screen`, `headset`, `dome`, `domePreview`) and `layers/`.

## 13. Decisions needed before step 2

1. Renderer: separate three.js viewer (section 4).
2. Data: 30 days at M2.5+ loaded, past 7 days shown at rest (section 11, item 2).
3. Depth shown as miles with km in parentheses (item 4).
4. Layer descriptors in `src/globe/layers/` instead of inside /inmotion's `layerDefs.js` (section 6).
5. Headset path: merge to `main` at checkpoints with go-ahead each time, tunnel in between (section 10).
6. Names: `/quakes/lab` for the test hub and `docs/VR_DOME_TESTING.md` for the guide.
7. Earth texture: NASA Blue Marble in `public/globe/` (item 11).
8. Playback as described in section 9, including the 30-second pace and the 48-hour trail as starting values.
