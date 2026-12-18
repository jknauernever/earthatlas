# Immersive Shoreline View in VR: options paper

Researched 2026-12-18. Research and options only: no code was changed, nothing was run on a headset, in the visionOS Simulator or in the Chrome emulator. Anything marked **(estimate)** or **(unverified)** is exactly that.

Code read: `src/shoreline/waterView/` (main checkout), the globe viewer in `src/globe/` on `origin/main` and on branch `claude/vr-hand-input-8028e3` (worktree `.claude/worktrees/vr-hand-input-8028e3`, 8 commits not on `origin/main`), `docs/STREET_VIEW_INTERACTION_SPEC.md`, `docs/MAP_TOOL_CONVENTIONS.md`, `docs/VR_DOME_TESTING.md`, `docs/briefs/vr-hand-input-survey.md`.

## Recommendation

- **Show each photo as an ordinary WebGL cube inside the WebXR session the globe viewer already knows how to start.** This is the only way that works on both Meta Quest Browser and Vision Pro Safari. WebXR cube and equirect layers are sharper but Safari does not have them, so they are a later Quest-only extra, not the base.
- **Fix the CORS blocker with a small relay endpoint first** (pattern: `api/aerial-tiles.js`), returning one stitched image per cube face, cached at the CDN. No bulk job, and we pay only for photos people open. Move to **our own copy on Vercel Blob** only when Josh asks for it; the law allows the copy.
- **Redraw the data overlay as real 3D geometry in meters around the camera.** The visibility rules in `earthviews.js` are already independent of where you look, so they carry over unchanged.
- **Build it as a small separate viewer first** that imports the globe viewer's input, card and meter modules as they are. Fold it into the globe viewer as a fourth stage (globe → inside → curved map screen → on the water) once it has been judged on a headset.
- **Three steps, smallest first** (details in section 7):
  1. One leveled photo in the headset, look around only. Proves sharpness, levelness, load time.
  2. Moving between photos and the 3D overlay with cards. Proves registration, depth comfort, hands and pinch.
  3. A stage of the globe viewer, with parcels, mini-map, and the imagery copy if wanted.

Biggest blocker: **CORS.** EarthViews' bucket sends no `Access-Control-Allow-Origin` header (checked again today, section 3), and no headset path can show a non-CORS image inside an immersive session.

## 1. What exists today

Immersive Shoreline View (`/friends-staging` only, `?wv=<sceneid>`):

- `WaterView.jsx`: a CSS 3D cube of `<img>` tiles (levels `l2` 1024 px per face, then `l3` 1834 px once you rest on a photo), an SVG overlay redrawn on every change of view, a details card that shows the website's own popup HTML, the map showing through a window at the bottom left, a year badge.
- `earthviews.js`: tile URL pattern, the photo index loader (`fetchScenes`), local meters (`toLocal`, `offset`), nearby shapes and structures, line-of-sight rules (`shoreSegments`, `behindLand`, `visibleShapes`), distance fade (`fadeAt`), and the 2D projection (`camSpace`, `projectShapes`, `projectPoint`, `groundAt`, `groundDisc`).
- `level.js`: `levelMatrix(a, b)`, the rotation that levels a photo from its measured tilt. `track.js`: the photo track on the map and `bestScene`. `parcels.js`: waterfront parcels, read from the page's Mapbox parcel tiles.
- Each photo has a heading (from the sun, or from the boat's track when the sun could not be placed) and a tilt, in the index the `shoreline-immersive-bake` workflow publishes.
- The production index address returned 404 today (one HEAD request), so the full index does not appear to be published yet. Localhost uses a 221-photo sample.

Globe viewer (`src/globe/`, routes `/<subsite>/vr`, `/dome`, `/lab`; three.js 0.170):

- **Session**: `outputs/headset.js` → `enter()` calls `navigator.xr.requestSession('immersive-vr', { optionalFeatures: sessionFeatures() })`, takes a `local-floor` space (falls back to `local`), then `renderer.xr.setSession`. `supported()` wraps `isSessionSupported`. `outputs/screen.js` owns the renderer and hands the frame to `headset.frame(ms)` while presenting.
- **Input**: `outputs/xrInput.js` sorts every input into `controller`, `hand` (Quest, always tracked) or `pinch` (Vision Pro's transient pointer). `headset.js` keeps four input slots; a pinch is read where it closes and selects when it opens (`pinchStart`, `pinchEnd`, `pickAlong`); a controller trigger goes through `onTrigger`. `PINCH_ANGLE` (about 1.5°) is how far off a target a pinch may land.
- **Panels and cards**: canvases drawn into textures (`makePanel`). `outputs/siteCard.js` lays the website's own popup HTML out off screen, paints it into the card, and makes its tabs and buttons pressable. This is on the hand-input branch only.
- **Comfort pieces already built**: a dip to dark between stages (`FADE_OUT` 0.15 s, `FADE_IN` 0.25 s), a steady 72 frames a second request (`meter.js`), a frame-rate readout with `?fps=1`, input notes sent to the Mac (`tell`).
- **/shoreline in the headset**: `layers/shoreline.js` adds the website's own layers to a hidden Mapbox map with the website's own function; `outputs/mapScreen.js` shows that map on a large curved screen when zoomed in; a pinch on a place opens the website's own card.
- **Testing**: Meta's Immersive Web Emulator in Chrome, the visionOS Simulator, and `scripts/dev-vr-wifi.mjs` (an https relay so a headset on Wi-Fi reaches the dev server).

## 2. Ways to show the photos in a headset

| Option | Quest Browser | Vision Pro Safari | Notes |
|---|---|---|---|
| A. The page as it is, in the headset's flat browser window | Likely works **(unverified)** | Likely works **(unverified)** | Not VR: a 2D window. Needs no code and no CORS. Worth five minutes on a headset as a first look. |
| B. WebXR `immersive-vr`, the six faces as WebGL textures on a cube around the head | Yes | Yes | **Recommended base.** Same session and renderer path the globe viewer uses. Needs CORS-clean images. |
| C. WebXR cube layer (`XRWebGLBinding.createCubeLayer`) or equirect layer | Yes | No | Sharper, cheaper per frame. Quest-only extra. Still needs CORS-clean images. |
| D. A new native app | n/a | n/a | Out of scope; nothing here needs it. |

Facts behind the table:

- **WebXR Layers** is a W3C Working Draft. It defines projection, quad, cylinder, equirect and cube layers; a session must be requested with the `layers` feature to use anything but the projection layer; a cube layer is "always rendered with the view point at the center". [W3C WebXR Layers API Level 1](https://www.w3.org/TR/webxrlayers-1/)
- **Support for cube layers**, from MDN's browser-compat data: Meta Quest (Oculus) Browser from 16.1, Chrome from 147, Safari no, Firefox no. Marked experimental. [mdn/browser-compat-data: XRCubeLayer](https://github.com/mdn/browser-compat-data/blob/main/api/XRCubeLayer.json), [MDN: createCubeLayer](https://developer.mozilla.org/en-US/docs/Web/API/XRWebGLBinding/createCubeLayer)
- **Why layers look better**: Meta says the layer version "is sharper and has less distortion" because the image is sampled once, and a static skybox is uploaded once. [Meta: WebXR Layers](https://developers.meta.com/horizon/documentation/web/webxr-layers/)
- **Vision Pro**: Safari 18.0 on visionOS 2 added `immersive-vr` sessions drawn with WebGL, and the `transient-pointer` input ("a look and a pinch"). Hand tracking asks the wearer for permission at session start. The post does not mention layers. [WebKit: Safari 18.0](https://webkit.org/blog/15865/webkit-features-in-safari-18-0/)
- The globe viewer already asks for `layers` as an optional feature, and three.js 0.170 draws through a projection layer when it is granted (`WebXRManager.js`). three.js 0.170 has no helper for cube or equirect layers; `renderer.xr.getBinding()` gives the binding to make one by hand.

What this means:

- **Option B is the base on both headsets.** Draw it as six textured squares (the same arrangement as today's CSS cube, face order `f r b l u d`), not as a GPU cube map: no face-flip conventions to get wrong, and each face can sharpen on its own.
- **Option C is a later extra for Quest**, worth trying only if the photo looks soft in option B.
- **Sharpness** (my arithmetic): a cube face covers 90°, so `l3` (1834 px) gives about 16 pixels a degree at the middle of a face and 32 at its edge; `l2` (1024 px) gives about 9 to 18. The globe viewer's own figure for a Quest-class display is about 20 pixels a degree (`HEADSET_PX_PER_RAD` in `headset.js`). So `l3` is about what a Quest can show and `l2` will look soft. A Vision Pro display is finer than a Quest's, so `l3` will look softer there **(unverified, no device figure checked today)**. EarthViews publishes nothing sharper than `l3` in this tile set (per `earthviews.js`).
- **Memory** (my arithmetic): one `l3` cube is about 81 MB of texture uncompressed (6 × 1834² × 4 bytes); `l2` about 25 MB. Hold one `l3` cube at a time and neighbors at `l2`.

Reuse the globe viewer's session, or a separate small viewer?

- **Separate small viewer first (recommended for steps 1 and 2).** `headset.js` is one 1,100-line closure built around the globe, and the hand-input branch has 8 commits not yet on `origin/main`. A small viewer that imports `xrInput.js`, `siteCard.js` and `meter.js` unchanged can be judged on its own and touches none of that.
- **Then a stage of the globe viewer (step 3).** One session: globe → curved map screen → pinch a photo dot on the map → dip to dark → on the water. This is where the panels, the layer switches, the hidden Mapbox map (needed for parcels and the mini-map) and the Friends logo on the panel come for free.

## 3. The CORS blocker

- A page may only use an image as a WebGL texture with CORS approval from the image's server. [MDN: Using textures in WebGL](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/Tutorial/Using_textures_in_WebGL) This applies to options B and C alike: a layer's picture is drawn with WebGL too.
- Checked today with two HEAD requests carrying an `Origin` header (one `l2` tile, one `l3` tile, scene 14528): both returned 200 with **no** `Access-Control-Allow-Origin` and no `Cache-Control`.
- Our Blob store does send `access-control-allow-origin: *` (seen on today's HEAD request to the index address).

Tile counts (from the level sizes in `earthviews.js`; `l1` is one 512 px tile per face, used by the index bake):

| Level | Face size | Tiles per photo | Tiles for 18,530 photos |
|---|---|---|---|
| `l1` | 512 px | 6 | 111,180 |
| `l2` | 1024 px | 24 | 444,720 |
| `l3` | 1834 px | 96 | 1,778,880 |
| All | | 126 | 2,334,780 |

Sizes:

- `l1`: 46 KB a tile on average, **measured** over the 1,326 tiles already cached on this Mac (221 photos). About 0.28 MB a photo, about 5 GB for all photos.
- `l2`: one tile was 22 KB (today's HEAD request). **Estimate**: 0.5 to 1.1 MB a photo, 10 to 20 GB for all photos.
- `l3`: one tile was 49 KB (today's HEAD request). **Estimate**: 1.9 to 3.8 MB a photo, 36 to 70 GB for all photos.
- All three levels: **estimate** 50 to 95 GB. The ranges are wide because they rest on one tile each for `l2` and `l3`; ten more HEAD requests would tighten them.

| Option | What it takes | Cost | Risk |
|---|---|---|---|
| **1. Relay endpoint** (recommended first) | One new file under `api/`, like `api/aerial-tiles.js`: fixed tour, checked scene id, face and level; fetches the tiles for one face, stitches them (sharp), returns one image with CORS and a long CDN cache. 6 requests a photo instead of up to 96. | Pay per photo opened. A first view of a photo at `l3` moves about 2 to 4 MB **(estimate)**; repeat views come from the CDN cache. 1,000 first views ≈ 3 GB ≈ well under $1 at Vercel's example rates. | Every first view still pulls from EarthViews' bucket. Function time for stitching 16 tiles a face is unmeasured. |
| **2. Our own copy on Vercel Blob** | A bake (GitHub Actions, like `shoreline-immersive-bake`) that fetches tiles, stitches each face and uploads through a one-file upload token. | Storage: `l2` + `l3` ≈ 46 to 90 GB ≈ $1 to $2 a month at $0.023 a GB **(estimate)**. Uploads: 222,360 face files ≈ $1.10 once at $5 per million. Reads: $0.05 a GB plus $0.06 a GB on a cache miss. | **A bulk job**: about 2.2 million tile fetches from EarthViews' bucket, about 20 times the index bake. Runs once, in GitHub Actions, only when Josh asks; proven first on 1 or 2 photos. |
| **3. EarthViews turns on CORS for the bucket** | Nothing on our side; the viewer reads the bucket directly. | None. | Not ours to decide or schedule. The bucket also sends no cache header, so repeat views would re-check with the bucket. |

Prices are from Vercel's own example on [Vercel Blob Pricing and Limits](https://vercel.com/docs/vercel-blob/usage-and-pricing) (storage $0.023 a GB, data transfer $0.05 a GB, Fast Origin Transfer $0.06 a GB, advanced operations $5 per million, all for region iad1; Vercel prices by region). They are not our account's bill.

Notes:

- Either way, serve **one stitched image per face**, not 96 tiles: fewer requests, fewer files, one texture upload per face.
- A copy could also be stored in a GPU-ready format (KTX2), which would cut texture memory and decode pauses. Not needed for steps 1 and 2 **(estimate; untested)**.
- The relay and the copy are not exclusive: the relay proves the viewer; the copy is the durable form.

## 4. Mono photos, depth and comfort

Plainly:

- These are **mono** 360° photos: one picture, shown to both eyes. Nothing in the photo has depth. The whole scene reads as painted on a very large sphere far away.
- For the far shore this costs little: past roughly 20 to 30 m, two eyes see almost the same picture anyway (at 20 m the difference between the eyes is about 0.2°, at 100 m about 0.04°, my arithmetic for eyes 63 mm apart).
- Near things look wrong: the boat's own deck and rails, a dock 10 m away. They look flat and far, so they also look too big.
- Leaning or stepping does nothing: the photo must stay centered on the head. That is normal for 360° photos and is comfortable as long as the horizon is level and steady.
- The straight-down view shows the boat and the camera mount.

The overlay as 3D geometry (new work; replaces `projectShapes` and the SVG):

- Put the viewer at the origin of a world in meters: +x east, +y up, −z north. The water is the plane `camH` (2.5 m today) **below the head**, not the room's floor.
- The photo: six squares rotated by `levelMatrix(tilt)` first, then by the photo's heading, so north in the photo is north in the world. This is the same order as today's CSS transform.
- Lines (geology, armoring, fish, forage fish, eelgrass): ribbons at `toLocal()` meters, lifted by the same `LIFT` heights (0, 0.5, 1, 1.5 m).
- Areas (kelp, herring): flat see-through polygons on the water.
- Structure pins: a 5 m pole with the map's own pin (`pinDataUri`) as a sign that faces the viewer.
- Parcel address tags and shape labels: signs on poles, sized to stay readable at a distance, as the SVG tags do today.
- Distance fade: `fadeAt(d, far)` as each piece's opacity. The fog mask is not needed.
- Because each piece sits at its real distance, the two eyes see it from slightly different angles: **the overlay gets true depth even over a mono photo.**
- The geometry is built **once per photo**, not on every head movement. `visibleShapes`, `behindLand`, `shoreSegments`, the backside rule and `fadeAt` do not depend on where you look. Today's SVG is recomputed on every look change; in VR the headset just redraws.
- Keep the overlay centered on the head along with the photo. Otherwise leaning makes near pins slide against the picture.

The one real risk, to judge on a headset:

- A pin 12 m away has real depth; the dock it stands on, in the photo, has none and reads as far away. The pin may seem to float in front of its dock.
- Three things to try, in order: (a) true distances as they are; (b) nothing drawn nearer than about 30 m in depth while keeping its direction and apparent size; (c) draw the lower half of the photo onto a flat water plane 2.5 m below the head, which gives the water itself the right depth (the sea is flat and the camera height is known), at the price of smearing anything that stands up out of the water near the boat. (c) is an idea, untested.

## 5. Interaction in VR, mapped from today's viewer

| Today (`WaterView.jsx`) | In the headset | Reuses |
|---|---|---|
| Drag to look around | Turn your head. Nothing else turns the view smoothly. | |
| Turn buttons, left and right arrow keys | Snap turn, 30° a step, on the right thumbstick. Bare hands and Vision Pro: turn your body or chair; add two snap-turn buttons on the panel for people who cannot. | `press()` pattern in `headset.js` |
| Ground chevrons to the next and previous photo | Two chevrons lying on the water toward the neighbors. Point and pull the trigger, or look and pinch. | `pickAlong`, `PINCH_ANGLE` |
| Click open water to go to the nearest photo; hover ring under the cursor | Discs on the water at the real positions of nearby photos in this stretch, always shown. Vision Pro reports where you look only at the moment of the pinch, so there is no hover to follow: targets must be visible beforehand. On Quest, the ray can also carry the ring. | Today's `jumpAt` rule (nearest photo to the spot, within 250 m), with a ray meeting the water plane in place of `groundAt` |
| Up and down arrow keys step the way the view faces | Left thumbstick forward and back steps the way the head faces. One step per push. | Today's `stepFacing` rule |
| The glide: the old photo grows and fades | **A dip to dark**, about 0.15 s out and 0.25 s in. No glide, no zoom: moving pictures that fill the view cause motion sickness. Load the new faces while dark. | `FADE_OUT`, `FADE_IN` and the `fade` mesh in `headset.js` |
| Click a line, area, pin or label to open its card | Point and trigger, or look and pinch, on the piece; the nearest piece within a small angle wins; the card opens on a panel at arm's length to one side. | `siteCard.js` takes exactly what `cardHtml(pickedHit)` returns |
| Click a parcel tag for the property report | Same; the report is HTML with a `mount`, which `siteCard.js` already handles (tabs pressable). | `siteCard.js`, `parcelReport` |
| Zoom (wheel, pinch, + and −) | **Dropped in VR.** Narrowing the view around the head is uncomfortable. If magnifying is wanted later, a hand-held window showing a magnified patch. | |
| Map window at bottom left, with track and view cone | A small map panel, low and to one side (or on the left wrist where a controller or tracked hand exists; Vision Pro pinches have no lasting hand position, so floating there). Redrawn when you move to a new photo, not every frame. | Step 2: the track and Friends' shoreline lines drawn on a canvas panel. Step 3: the hidden Mapbox map's picture, as `mapScreen.js` does |
| Year badge ("Photo taken 2024, Sep 24") | On the info panel, and repeated for a moment after each move. | `makePanel` pattern |
| Header: credit link, photo count, close | Info panel: "Imagery: EarthViews Conservation Society and Washington Department of Ecology", scene number, photo N of M, Leave VR. Friends' logo on the panel as the globe viewer already does. | `state.logo` in `headset.js` |
| Layer checkboxes, "Data to 300 m" | Switches on a panel, pinched or triggered. | `drawLayers` pattern |
| `?wv=<sceneid>` in the address | Unchanged. Enter VR from the Immersive Shoreline View's header starts on the same photo; leaving VR writes the photo you ended on back to the address (`docs/MAP_TOOL_CONVENTIONS.md`, section 1). | `onScene` |

Comfort rules:

- **The horizon is level and stays level.** Every photo is leveled with `levelMatrix` before display. This matters far more in a headset than on a screen: a tilted horizon fights the wearer's balance. The boat's tilt is about 4 to 5° (`earthviews.js`).
- Photos whose tilt was borrowed from neighbors (`q` 1) may be a little off; a small jump in the horizon between two photos will be felt. To judge on a headset.
- Never rotate the world smoothly. Snap turns only.
- Never move or scale the picture while it is visible. Dip to dark for every move.
- The photo and overlay follow the head's position; only head rotation changes the view.
- Hold 72 frames a second (`preferSteadyRate`). Decode images off the main thread and upload textures during the dark dip, never mid-view.
- Photos with heading from the track (`q` 3; 30 to 40° off on turns per `earthviews.js`) put the overlay in the wrong place. That is an accuracy problem, not a comfort one, but in VR it is more obvious. `bestScene` already prefers sun-headed photos.
- No floor ring: the room's floor is not the water. The wearer stands 2.5 m above the sea whatever their own height. How that feels seated and standing is a headset question.

## 6. Reused and new

From `src/shoreline/waterView/`, used as they are:

- `fetchScenes`, `loadScenes`, `byStretch`: the photo index, stretches, headings, tilts.
- `toLocal`, `offset`: meters around a photo. These become the 3D coordinates directly.
- `nearbyShapes`, `nearbyStructures`, `WV_LAYERS`, the `LIFT` heights: what to draw and in which colors.
- `shoreSegments`, `behindLand`, `visibleShapes`, `fadeAt`: what is in sight and how strongly.
- `levelMatrix` (`level.js`): the leveling rotation, already a plain 3×3 matrix.
- `bestScene` (`track.js`): which photo to open for a spot.
- `tileUrl`, `EV`: source addresses and the credit.

From `WaterView.jsx`, rules to lift into shared functions so both viewers follow one rule (a later edit to that file, not done here):

- `jumpAt`, `stepFacing`, `canStep`, the first-look rule, the anchor rule (data gathered around an anchor photo, moved every 200 m).
- `seaward`, `onLand`, `backside`, `faces`, `hidden`: the parcel and backside visibility rules.
- Label and tag spacing (today in screen pixels; in VR the same idea in angles, all the way around).

Not reused: `camSpace`, `screen`, `clipLine`, `clipRing`, `projectShapes`, `projectPoint`, `groundAt`, `groundDisc` (the 2D projection; the headset's cameras do this), the CSS cube, the glide, the SVG.

From the globe viewer, used as they are:

- `xrInput.js`: `inputKind`, `sessionFeatures`, `watchInputs`, `tell`, `PINCH_ANGLE`, `PINCH_DEAD`.
- `siteCard.js`: the website's own popup on a VR panel (hand-input branch).
- `meter.js`: frame-rate readout and the 72 fps request.
- The session entry in `headset.js` (`enter`, `supported`) and the dip to dark, as patterns to copy in the small viewer and to use directly in step 3.
- `scripts/dev-vr-wifi.mjs`, the emulator and Simulator notes in `docs/VR_DOME_TESTING.md`.
- `makePanel`, `roundRect`, `wrapText` are private to `headset.js` today; step 3 uses them in place, steps 1 and 2 need them exported or copied.

New (nothing existing fits):

- The relay endpoint (and later the copy bake).
- The photo cube: six textured squares, leveled and turned to north, with `l2` then `l3`.
- The 3D overlay builder: ribbons, flat areas, poles and signs from the shapes `visibleShapes` returns.
- Pano-stage controls: photo discs on the water, snap turn, step by thumbstick.
- Parcels without the page's map: `parcels.js` reads parcel shapes from the Mapbox source `sl-parcels` (tiles from zoom 12). The small viewer has no map. In step 3 the globe viewer's hidden map has that source. Until then, parcel tags are left out.
- The small map panel.

## 7. Recommended path

**Step 0. Look at today's page in each headset's browser window.** No code.
- Proves: the tiles, the index and pointer input behave in Quest Browser and Vision Pro Safari as a flat page.

**Step 1. One leveled photo in the headset.**
- Build: the relay endpoint; a small viewer that enters VR from a button in the Immersive Shoreline View's header, shows the current photo as a leveled, north-aligned cube, and has one panel (year, credit, Leave VR). Head look only. No overlay, no movement.
- Test on 1 or 2 photos: one with its own measured tilt (`q` 0), one with borrowed tilt (`q` 1).
- Proves: CORS is solved end to end; whether `l3` is sharp enough and `l2` acceptable while loading; whether leveling holds up in a headset; load time and frame rate while faces arrive; that the session starts on Quest and in the visionOS Simulator.
- Size: small. One API file, one viewer module, one button.

**Step 2. Move, and see the data.**
- Build: photo discs and chevrons on the water, trigger, pinch and thumbstick stepping with the dip to dark, snap turn; the 3D overlay for lines, areas and structure pins; picking a piece to open the website's card through `siteCard.js`; layer switches; the simple map panel.
- Test on one short stretch (the localhost sample is 221 photos in 4 stretches).
- Proves: whether the overlay sits on the photo in stereo; whether near pins in front of a flat photo are comfortable (section 4, a/b/c); whether stepping by dark dip feels right and how fast it can go; that everything works with bare hands on Quest and with look-and-pinch on Vision Pro; whether heading errors on track-headed photos are tolerable.
- Depends on the hand-input branch (`siteCard.js`, four input slots) being on the branch this is built from.

**Step 3. Make it a stage of the globe viewer.**
- Build: a fourth stage in `headset.js`, entered by pinching a photo dot on the curved map screen at `/shoreline/vr` (the track from `track.js` added to the hidden map); parcel tags and property reports from the hidden map's parcel tiles; the map panel from the hidden map's picture.
- Optional, each only if step 1 or 2 shows the need: our own stitched copy on Blob (one bulk run in GitHub Actions, when Josh asks); a Quest-only cube layer for sharpness.
- Proves: one continuous session from the whole Earth down to standing on the water.

Decisions for Josh:

- Relay first, copy later (recommended), or go straight to the copy.
- Whether VR stays on `/friends-staging` with the rest of the Immersive Shoreline View until that goes public.
- Whether zoom is dropped in VR (recommended) or replaced by a hand-held magnifier later.

## 8. Open questions that need a real headset

- Is `l3` sharp enough on a Quest? How soft is it on a Vision Pro?
- Does a leveled mono photo feel steady? Is a 1° leftover tilt noticeable? Is the horizon jump between photos with measured and borrowed tilt felt?
- Standing 2.5 m above the water with the room's floor somewhere else: comfortable seated and standing?
- Near overlay pieces over a flat photo: true depth, pushed back, or the water-plane idea?
- How long does a photo take to appear over headset Wi-Fi, and does texture upload drop frames?
- How fast can someone step along the shore before the dark dips become tiring?
- Vision Pro look-and-pinch on small far targets (a pin 200 m away): is the 1.5° allowance enough?
- Does Quest Browser give bare hands without the `hand-tracking` request? (Already open in `docs/briefs/vr-hand-input-survey.md`.)
- How the straight-down view of the boat reads, and whether it needs covering with the info panel or a plain disc.

## 9. Not verified

- Nothing was run on a Quest, a Vision Pro, the visionOS Simulator or the Chrome emulator for this paper.
- Safari's lack of WebXR layers rests on MDN's compat data (Safari: no) and on WebKit's Safari 18.0 post not mentioning layers. No Apple page was found that states it outright, and later Safari releases were not checked one by one.
- Quest Browser's cube-layer support rests on MDN's compat data (from 16.1) and Meta's documentation linking a cube-layer sample. Meta's page gives no version numbers.
- Whether Meta's emulator imitates layers was not checked.
- `l2` and `l3` sizes rest on one tile each; storage and bandwidth figures built on them are estimates.
- Vercel prices are the example figures on Vercel's pricing page for one region, not this account's rates or plan allowances.
- Headset display sharpness: the Quest figure is the globe viewer's own constant; no manufacturer figure was checked for either headset.
- Relay stitching time per face is unmeasured.
- That today's flat page works in the headset browsers (step 0) is expected, not seen.

## Sources

- [W3C: WebXR Layers API Level 1 (Working Draft)](https://www.w3.org/TR/webxrlayers-1/)
- [MDN: XRWebGLBinding.createCubeLayer()](https://developer.mozilla.org/en-US/docs/Web/API/XRWebGLBinding/createCubeLayer)
- [mdn/browser-compat-data: api/XRCubeLayer.json](https://github.com/mdn/browser-compat-data/blob/main/api/XRCubeLayer.json)
- [Meta Horizon developer docs: WebXR Layers](https://developers.meta.com/horizon/documentation/web/webxr-layers/)
- [WebKit: WebKit features in Safari 18.0](https://webkit.org/blog/15865/webkit-features-in-safari-18-0/)
- [MDN: Using textures in WebGL (cross-domain textures)](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/Tutorial/Using_textures_in_WebGL)
- [Vercel: Vercel Blob Pricing and Limits](https://vercel.com/docs/vercel-blob/usage-and-pricing)
- [Vercel: CDN pricing and usage](https://vercel.com/docs/manage-cdn-usage)
- [Washington SB 5104 (2023)](https://app.leg.wa.gov/billsummary?billnumber=5104&year=2023): the survey law cited in `earthviews.js`
- Imagery: EarthViews Conservation Society and Washington Department of Ecology
