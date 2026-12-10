# VR and dome output: build brief for Claude Code

Status: approved to start, 9 Dec 2026. Nothing is built yet. First test is Quakes.

## Goal

Make VR and dome views a default output of the EarthAtlas web server. Each subsite that has a suitable layer gets two extra URLs that show the same live data as the subsite, formatted for a different display:

- `/{subsite}/vr`: a visitor opens it in a headset browser (Meta Quest first), taps "Enter VR", and stands in front of a globe carrying the live data. On a laptop or phone the same URL is an ordinary 3D page.
- `/{subsite}/dome`: a fullscreen circular fisheye image for a planetarium dome, run by a presenter. The idea is "Google Earth in the dome, with live EarthAtlas data".

No app and no store listing. Everything runs in a browser.

v1 is Quakes: `/quakes/vr` and `/quakes/dome`, as a real working example. The existing `/quakes` page is not changed in v1.

The target dome is the Digitalis Digitarium Mu 2 that Friends of the San Juans uses at public events. It is kept boxed in the Friends office between shows, and Josh works remotely from that office, so dome work is developed against a simulation and checked on the real system later.

## Approach: one scene, one layer contract, three outputs

Build one generic globe viewer, not a separate build per subsite or per output.

- The scene (Earth sphere, markers, colors, sizes) and the data feed are built once.
- An output mode decides how the scene is drawn and controlled: screen (one camera), headset (two head-tracked cameras through WebXR), dome (a fisheye camera).
- Each URL is a thin page that tells the viewer which layer and which output to use. `/quakes/vr` is "layer: quakes, output: vr". Later, `/fire/vr` is the same viewer with a different layer.

Keep the scene and camera independent of the output mode. This is the main structural requirement.

WebXR requires HTTPS, which the site already has.

## What carries across in v1

Not all of `/quakes` carries over. The outputs need the basics that communicate the data.

In all three outputs:

- The globe with the same live USGS quakes that `/quakes` shows, default window the past 7 days (confirm against what `/quakes` uses).
- Markers sized and colored by magnitude, using the same color meaning as `/quakes`.
- A way to see one quake's details: magnitude, depth, place name, time, and the source.
- A legend, the time window, and a one-line source credit.
- Live refresh. New quakes animate in.
- US units (miles), matching the rest of the site.

Left out of v1: location search, search radius, time and magnitude filters, and any side panels. List anything else on `/quakes` that is dropped in the step 1 plan.

## Layer contract (v1, point data)

A layer is a GeoJSON FeatureCollection of points served by the existing API, plus a small descriptor. Proposed fields, to be reconciled with what `/quakes` already serves:

Per feature:

- `id`
- geometry: point (longitude, latitude; depth optional)
- `time` (ISO 8601)
- `value` (number that drives size and color; magnitude for quakes)
- `label` (one short line shown when the item is selected)
- `details` (a short list of name and value pairs for the info panel; depth for quakes)
- `source_url` (link to the original record, following the site's source-linking and attribution conventions)

Per layer (descriptor):

- `id`, `title`, `unit`, `value_range`, color ramp, one-line source credit
- `refresh_seconds`
- `max_features` (hard cap for headset performance)
- default time window

Rules:

1. The viewer contains no dataset-specific code. Everything it needs is in the descriptor and the features.
2. The outputs read from the same endpoints or queries that feed the subsite, so they can never disagree with it.
3. Layers are registered by id in the existing layer registry if the repo has one. Do not create a parallel registry.

Polygons and rasters are a later phase.

## Output: screen

What `/quakes/vr` shows in a browser that has no headset, and the base for the other two.

- Mouse, trackpad and touch rotate and zoom, smooth and fine-grained (the same requirement as the /inmotion lab brief).
- Click or tap a quake to open its details. Nothing may require hover.
- An "Enter VR" button appears only when the browser supports it.

## Output: headset (`/quakes/vr`)

- The globe floats in front of the viewer at about arm's length, roughly beach-ball to exercise-ball size, at chest height.
- Grab with a controller to spin. Two hands to scale. Thumbstick rotation as a fallback.
- Point a controller ray at a quake and pull the trigger to select it. A small panel beside the globe shows its details.
- Legend, time window and source credit on one fixed panel near the globe. Text must be readable in the headset.
- Hand tracking is optional.

Performance budget for a Quest-class headset, which has roughly phone-level graphics power: steady 72 frames per second, a few thousand points at most, an Earth texture no larger than 8K with a smaller fallback, and no per-frame allocations.

## Output: dome (`/quakes/dome`)

- Fullscreen, black background, one circular fisheye image ("domemaster") centered in the window. Default field of view 180°, settable by URL. The Mu 2 preset is a 2160-pixel circle in a 3840 x 2160 frame with a 175° field of view.
- Rendered by drawing the scene to a cubemap and resampling to an equidistant fisheye. The lens mapping is a parameter, since Digitalis has not confirmed theirs.
- The globe sits toward the front of the dome at a comfortable viewing height, not straight overhead. Position and size are settable.
- Presenter controls by keyboard and gamepad: spin, zoom, step to the next or previous significant quake, toggle slow auto-rotation. No on-screen panels, because flat panels distort on a dome.
- The selected quake gets a label drawn on the dome near the marker, large enough to read from a seat. Title, legend and source credit are drawn along the front lower part of the dome, curved to follow it.
- Dome preview: `/quakes/dome?preview=1` maps the live fisheye image onto the inside of a virtual dome, viewable on a flat screen and enterable in the headset. This is how the dome output is judged without the real dome.

Getting the image into the real Mu 2 is not part of v1. See "Real dome hookup" below.

## Renderer decision (settle in the repo survey)

The survey must report what renders the globe on `/quakes` and on `/inmotion`.

- If it is three.js based (directly or through a wrapper), the preferred path is to build the shared viewer on that component, so the site moves toward one globe.
- If it is MapLibre, deck.gl, Cesium or similar, those libraries are not expected to offer usable WebXR or fisheye output. In that case the viewer is a separate, small three.js scene (sphere, texture, points) that reuses the data endpoints but not the map code. This is the one justified exception to "do not add a second globe library". Confirm current library support before deciding.

## Test setup (part of the deliverable)

Josh tests on a MacBook Pro and is not near the dome. He has not used a VR headset before and will have access to one soon. Setting him up to see and test the results is part of this project, not an afterthought. Assume no prior VR or dome tooling knowledge.

How each output is tested:

- VR on the Mac: Meta's Immersive Web Emulator extension in Chrome. It makes a desktop browser behave like a Quest, with a simulated headset and controllers. Build and debug against this. It proves that things work, not how they feel.
- Dome on the Mac: the built-in dome preview (`/quakes/dome?preview=1`). No separate dome application is required. Desktop dome previewers such as Domeport Pro only take live input through NDI or Syphon, which is more setup than the preview mode is worth for v1.
- Headset: the same URLs opened in the Quest's built-in browser. Scale, readability, comfort and frame rate are judged only here. The dome preview is also enterable in the headset.
- Real dome: one visit to the Friends Mu 2 after v1.

What Claude Code must deliver for testing:

1. A test hub page, for example `/quakes/lab` (name to be settled in the plan, not linked from the site, not indexed). It lists every output as a large button: screen, VR, dome fisheye, dome preview, and dome preview with the Mu 2 preset. On a headset it is the one page Josh bookmarks; everything else is a tap from there. It also shows the build version and whether the browser reports WebXR support.
2. One command to run everything locally on the Mac, printed with the URLs to open.
3. An easy path to the headset that needs no cable and no developer mode: an HTTPS URL the Quest browser can open directly. Prefer a preview or staging deployment if the hosting supports one. Otherwise provide a one-command HTTPS tunnel from the Mac. WebXR will not start on a plain http address other than localhost. A USB-C path with remote debugging is optional and for Claude Code's own debugging.
4. A plain-language guide in the repo, `docs/testing-vr-dome.md`, written for a first-time headset user: installing and enabling the emulator in Chrome, moving the simulated headset and controllers, opening the test hub on the Mac, first-time Quest setup in brief, opening and bookmarking the test hub in the Quest browser, entering and leaving VR, the controller buttons the viewer uses, the dome keyboard and gamepad controls, and what to do when "Enter VR" does not appear.
5. At each checkpoint, a short "how to see this" note: the exact URL and the three or four things to try.

## Build order for v1, with a checkpoint after each step

1. Repo survey and a short written plan. Cover: routing and how `/quakes/vr` and `/quakes/dome` would be added; what renders the globe on `/quakes` and `/inmotion`; how `/quakes` fetches its data, the shape it returns, its time window, and its magnitude colors; whether a layer registry exists; how hosts and branding are shared with explore.sanjuans.org; a recommendation on the renderer decision; what from `/quakes` is dropped; and the test setup: the local run command, the test hub route, and how the headset will reach a build over HTTPS (preview deployment or tunnel). Stop for approval. No code in this step.
2. Layer contract and descriptor schema, validated, with quakes as the first entry.
3. Shared viewer in screen mode at `/quakes/vr`: globe, live quakes, legend, selection, source link, refresh. Also the test hub page, the one-command local run, and the first version of `docs/testing-vr-dome.md`. Checkpoint: Josh reviews in a desktop browser.
4. Headset mode at `/quakes/vr`. Build against the emulator. Set up the HTTPS path for the headset and finish the emulator and headset sections of the guide. Checkpoint: Josh reviews in the emulator, then on a real Quest when available.
5. Dome output at `/quakes/dome`, including the dome preview. Checkpoint: Josh reviews the fisheye image and the preview on screen, then the preview in the headset.
6. Performance pass against the headset budget.
7. Review of all three on a laptop, a phone and a headset. Only then add a "View in VR" link on `/quakes`.

Steps 1 to 3 and most of 5 need no headset.

v1 ships on earthatlas.org and is not linked from anywhere until step 7. Do not break the routes on explore.sanjuans.org; whether to offer them there is decided after v1.

## After v1 (each needs its own plan)

- A second layer added through configuration only (fire detections or ship positions), to prove the contract.
- Real dome hookup, below.
- Raster and polygon layers, filters in VR, shared sessions where several headsets see the same globe.

## Real dome hookup (after v1)

Two ways to reach the Mu 2. The answers from Digitalis decide between them.

A. Play `/quakes/dome` from a laptop into the dome projector. Depends on the projector accepting an outside HDMI source through the fisheye lens.

B. Layers inside the dome's own software. Digitalis systems run Nightshade G3, whose StratoScript `layer` command drapes image layers on Earth from a URL. EarthAtlas would publish each layer as a transparent raster service (WMS or tiles) and a script would load and periodically reload it. Near-live, no item selection.

Questions for Digitalis (Josh to send; Friends staff are not being asked to inspect the hardware):

1. Does the Mu 2 accept an outside HDMI source through its projector and fisheye lens, and is the lens mapping published (equidistant or other)?
2. Can the Mu 2 load layers from an arbitrary external URL, and in which formats (WMS, TMS, XYZ)?
3. Is the `layer` command in the Starter software package or only Professional, and which package does Friends have?
4. Is there a supported way to refresh a layer without dropping and reloading it?
5. Can the Universal Console be driven programmatically?

## Out of scope

A native headset app, multi-user sessions, authoring tools, changes to the existing `/quakes` page beyond the final link, the /inmotion lab redesign and the stories work (each has its own brief), and any purchase or integration commitment with Digitalis.

## Decisions so far

- 8 Dec: the dome is the Friends Mu 2. Testing uses the emulator plus a Quest 3S, with the headset doubling as the dome simulator.
- 9 Dec: routes follow `/{subsite}/vr` and `/{subsite}/dome`. Quakes is the first test. v1 covers all three outputs with the basics that communicate the data, not the full `/quakes` feature set.
- 9 Dec: test setup is part of the deliverable. Mac testing uses the Chrome emulator and the built-in dome preview, with no separate dome application. The headset path must be an HTTPS URL that needs no cable or developer mode.

## Still open

- Second layer after quakes: fire or ships.
- Whether explore.sanjuans.org offers the VR and dome routes.