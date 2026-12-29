# Record a clip: the video tool on every map site

A visitor presses the camera button, and gets a 1080p MP4 of exactly what they saw and did on the map: pans, zooms,
clicks, popups and pins, with the credits burned into the picture and an end card whose QR code opens the same view.

**Rule (Josh, 2026-11-28): every EarthAtlas subsite and every customer or partner site has this tool.** A new map
page is not finished until it is wired (see "Adding it to a page").

First built for /inmotion (2026-08-23), made sitewide on 2026-11-28.

## What the visitor gets

- **Button:** the camera icon in the top-right column, under Share.
- **Options:** 6, 15 or 30 seconds, and a camera mode:
  - **Live** (default on most pages): the visitor pans, zooms and clicks while it records.
  - **Hold:** the camera stays put (default on /live and /live-local, whose globe turns on its own).
  - **Drift:** a slow pan east (default on /inmotion).
- **Result:** a preview window with Download, and Share on devices that can share files. MP4 (H.264, 30 frames a
  second, about 5 Mbps) in Chrome, Edge and Safari; Firefox saves WebM.
- **End card (2.4 s):** the EarthAtlas wordmark, the page's name, a QR code, the page's address, and the credits.
- **QR code:** the page's full address at the moment the take ENDS, so it opens the view in the last frame. Every
  site keeps its map position, zoom, layers and time settings in the address (conventions §1). An open popup comes
  back only on pages that already keep it in the address.

## Whole screen or Map only (Josh, 2026-12-28)

Both tabs have a **Show** choice, remembered on every site (`localStorage` `ea-clip-show`; Whole screen is the default):

- **Whole screen:** everything on the visitor's screen: the map, side panels, search, time bar, buttons, popups. The
  whole map area is fitted into the frame, never cropped. Credits, "Powered by EarthAtlas" and a photo's QR code sit in
  a strip BELOW the picture so they cover nothing. A photo takes the screen's own shape, up to 3200 px wide; a video
  is 1920×1080, or 1080×1920 when recorded on a tall screen (a phone).
- **Map only:** the map, its data and its pins, cropped to the frame as before. Popups are left out.
- **Never recorded:** this tool, and the account button and menu (they show a name and email). Mark anything else
  that must stay out with `data-ea-clip-skip`.
- **No page wiring.** `findWindows()` in `clipDomLayer.js` finds whatever sits over the map, five times a second, so
  windows opened mid-take are recorded. A panel that is slow to paint is repainted less often.
- **Real speed.** A slow computer holds a picture for the frames it missed, so a 15 second take plays as 15 seconds.
- **Not drawn exactly:** blur behind glass panels, CSS masks and filters, text in inline SVG charts (uses the
  computer's own font), password fields, video.
- **Checked 2026-12-28** (localhost, built-in browser): whole-screen photos on 18 pages; videos on /paclink at desktop
  and phone size. Not checked: Safari, Firefox, a real phone, a partner's address.

## Photo (added 2026-11-30)

The same button has a **Photo** tab: a still image instead of a video. No new button, so no page needed wiring.

- **Shapes:** Wide 1920×1080, Square 1080×1080, Tall 1080×1920 (`PHOTO_SHAPES`). The picture is the center of the
  map in that shape; while the tab is open the map shows a dashed outline of that area and dims the rest.
- **Clean screen:** while the Photo tab is open, everything that will not be in the picture is taken off the
  screen (left panel, search, time bar, Share and basemap buttons, Mapbox's zoom buttons) and comes back when the
  tab or panel closes. No page wiring: `clearMapChrome()` in `ClipStudio.jsx` fades out every element that sits
  over the map except the map, this tool, and a page's own drawn pieces (`getOverlays`, `domSelector`). Mapbox's
  logo and credit line stay. Elements that do not touch the map (the rest of an Explore page) are left alone.
  Checked on /ships, /quakes and /whales. The outline is hot pink so it reads on any basemap.
- **What it shows:** exactly one frame of a clip (map, popups, pins, "Powered by EarthAtlas", partner logo, credits
  line), plus the view's **QR code in the bottom-right corner**, because a photo has no end card.
- **Credits** wrap onto up to three lines in a photo (a clip keeps one line), so the time is not cut off in narrow shapes.
- **Result:** PNG, in a preview window with Download, Copy (pastes into a slide or document) and Share where the
  device can share files. Works in browsers that cannot record video.
- **Code:** `capturePhoto()` in `clipRecorder.js` (two passes 450 ms apart so popup images have loaded); the tab,
  outline and preview are in `ClipStudio.jsx`.
- **Checked 2026-11-30 (localhost, Josh's Chrome):** /quakes Square with a popup open; /ships Tall and Wide; a 6 s
  video on /ships still records. Not checked: phones, Safari, Firefox, Copy and Share, a partner host, /inmotion's
  overlay canvases, /live's photo thumbnails.
- **Not offered, by decision (Josh, 2026-11-30):** data download (CSV, GeoJSON) and KML / Google Earth files.

## What is in the picture

| In the video | Not in the video |
|---|---|
| The map and everything drawn in it (tracks, areas, heat, tiles) | This tool, the account button and menu |
| With Whole screen: side panels, legends, search, the time bar, popups and hover readouts | Video, frames, CSS masks and filters, password fields |
| `mapboxgl.Marker` pins, including ones Mapbox rotates (ship headings) | |
| A ring where the visitor clicks | The mouse cursor |
| /live's photo thumbnails | A photo from another site whose server refuses sharing (CORS) |
| /inmotion's own animation layers | |

## Branding burned into every clip

- **"Powered by EarthAtlas"**, top-right. Always. Never removed for a partner.
- **Credits line**, bottom-left: the data on screen as short "What: Who" credits, then the imagery credit, then the
  time the map shows (or today's date). Too long for the frame: it is cut with "…".
- **The site chip**, top-left, on every photo and video (Josh, 2026-11-30): the page's own upper-left chip,
  "EarthAtlas | SHIPS". Its tool name and color are read off the chip on screen (`SiteBrand` marks it with
  `data-site-brand`); a page without that chip gets "EarthAtlas | <label>" from the `label` it passes. On a partner's
  site the chip is the partner's logo, its site title and the tool name, as on the page. In Photo mode the
  page's chip is cleared with the rest, and the outline shows the photo's own chip, "Powered by EarthAtlas", credits
  and QR code where they will land in the chosen shape (`renderPhotoOverlay`). Link-preview share cards (`captureStill`) do not carry it.
- **Partner logo**, inside that chip (and alone, top-left, on the video end card): decided by the site's ADDRESS, not by the page or its data (Josh, 2026-11-28).
  - On a partner's host (`src/lib/brand.js`: explore.sanjuans.org and sanjuans.earthatlas.org are Friends of the San
    Juans) the partner's white logo (`logo.dark`) is on every clip, from any page.
  - On earthatlas.org there is no partner logo, even on pages that show a partner's data.
  - One exception: **/shoreline carries the Friends logo on every address**, because it is Friends' tool on every
    host (its `MapClip` gets `brand={FRIENDS_BRAND}`, the same object it gives `SiteBrand`).
  - A new partner needs no clip work: add the brand to `BRANDS` with its hosts and a white `logo.dark`.
  - Preview a partner on localhost with `?brand=friends`; clear it with `?brand=`.

## Where it is

| Page | How credits are chosen |
|---|---|
| /inmotion | layers that are on, with the replay date |
| /ships | layers that are on |
| /fire, /forestmonitor | layers that are on |
| /whalewatch | boats and whale reports, whichever is on |
| Explore species sites (/whales, /sharks, …) | the sources of the sightings on the map |
| /live, /live-local | the sources of the observations loaded |
| /quakes, /shoreline, /happywhale, /spills, /carbon, /shiptraffic, /permits, /spillrisk, /birdsong, /species-of-concern, /risks, /sanjuan-docks | one fixed line naming the page's main data publishers |

Not wired: maps inside reports, stories and species detail pages.

## Files

| File | What it is |
|---|---|
| `src/lib/clipRecorder.js` | The engine. Each frame: copy the map canvas and any overlay canvases into a 1920×1080 canvas (center crop), draw popups and pins, draw the branding, hand the frame to the encoder (WebCodecs + `mp4-muxer`; MediaRecorder where that is missing). Also `captureStill()` for share cards. The only Mapbox-specific code is `mapboxBasemapSource()` (the MapLibre hedge). |
| `src/lib/clipDomLayer.js` | Redraws HTML that sits over the map: popups, pins, click rings. It walks each popup's elements and paints boxes, borders, text, images and inline SVG where the browser laid them out. Nothing is screenshotted, so the canvas stays readable in every browser. Each popup is painted once into its own small canvas and reused until its content, size or scroll changes. |
| `src/components/clip/ClipStudio.jsx` + `.module.css` | The button, options panel, countdown, REC bar and preview window. Adds the host's partner logo. |
| `src/components/clip/MapClip.jsx` | The one-line wrapper standard pages use. |
| `src/index.css` (`.ea-below-clip`) | Moves a page's basemap picker one slot down. |
| `src/components/timebar/TimeBar.jsx` (`data-time-label`) | Marks the time bar's label so clips can stamp the time on screen. |

## Adding it to a page

Standard map page (has the Share button and basemap picker):

```jsx
import MapClip from '../components/clip/MapClip.jsx'

{mapReady && <ShareControl capture={captureShareImage} className={styles.shareCtl} />}
{mapReady && <MapClip mapRef={mapRef} label="Quakes" photos={photos}
  sources={() => [layerOn && 'Earthquakes: U.S. Geological Survey'].filter(Boolean)} />}

<BasemapMenu … className={`${styles.basemapMenu} ea-below-clip`} />
```

- `label`: the page's name, shown on the end card.
- `sources`: an array, or a function read every frame so a layer switched on mid-take is credited from then on.
  Credit the layers that are ON. Use each publisher's name as the page's own source list gives it.
- `photos`: the page's `useMapPhotos()` value, for the imagery credit.
- Time: nothing to pass on a page with the shared time bar. Otherwise `when={() => 'text'}`, or today's date is used.
- Column order, top-right: share (110 px) → clip (154) → basemap (198); phones 62 → 106 → 150. Anything a page
  keeps below the basemap picker moves down 44 px (/fire's Measure button did).

Other layouts:

- **Map inside a longer page** (Explore): `className={clipStyles.underNav}` places the button under Mapbox's zoom control.
- **The page's own HTML over the map, outside Mapbox's element** (/live's photos): pass
  `getDomRoot={() => wrapperElement}` and `domSelector=".your-class"`; those elements are drawn like pins.
- **The page's own canvases over the map** (/inmotion): use `ClipStudio` directly with `getOverlays`.

## Checked on 2026-11-28 (localhost, Josh's Chrome)

- All 16 standard pages load with the button in its slot and nothing covering it.
- Full clips recorded on /ships (popup, hover readout, pan), /live (photo thumbnails), /whales (Explore) and /fire
  (pan, then a popup; credits follow the layers that are on).
- Partner logo: /quakes with `?brand=friends` shows the Friends logo top-left and "Powered by EarthAtlas" top-right.
- /shoreline on plain localhost (no partner preview) carries the Friends logo; before the /shoreline exception was
  added, the same recording had none, which is what every other page does on an EarthAtlas address.
- Headless Chrome: /quakes and /shoreline clips, and rotated ship pins and a labeled pin drawn by the painter.

Not checked: phones, Safari, Firefox, the real explore.sanjuans.org host, scanning a QR code, and a recording on
/live-local or on the pages that were only loaded.

## Known gaps

- Credits are one fixed line on twelve pages (table above); they do not follow layer switches there.
- The credits line draws over a popup that reaches the bottom of the frame.
- The REC bar can sit over a popup near the top of the map on screen (it is never in the video).
- Hosted clips with their own page (`/clip/:id`, video on Cloudflare R2) are planned, not built: a clip is a file the
  visitor downloads or shares.
