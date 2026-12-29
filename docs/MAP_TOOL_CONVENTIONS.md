# EarthAtlas map-tool conventions

**Read this before building or changing any map tool on earthatlas.org**
(`/forestmonitor`, `/fire`, `/quakes`, and every future one). These are the
shared conventions that make the suite feel like one product. Each new map tool
must satisfy all of them — they are requirements, not suggestions.

Reference implementations: `src/fire/FireApp.jsx`, `src/forestmonitor/ForestMonitor.jsx`,
`src/quakes/QuakesApp.jsx`, `src/carbon/CarbonApp.jsx` (the last also demonstrates
polygon **drawing** via `@mapbox/mapbox-gl-draw` and a server-side carbon
calculation proxied through `api/carbon.js` → the GEE tile server).

---

## 1. Shareable URL state (required)

Every map tool round-trips its **full view** into the query string via
`history.replaceState`, so a copied link reproduces exactly what the user sees,
and reading the URL on mount restores that state. No exceptions — if a control
changes what's on screen, it belongs in the URL.

Pattern (see any of the three tools):

- Module-scope `readUrlState()` (parse `URLSearchParams` → typed object) and
  `writeUrlQuery(qs)` (`replaceState`, and bail if unchanged).
- Hydrate component state from `readUrlState()` in the initializers
  (`useState(() => …)`), once, on mount.
- A single `useEffect` that rebuilds the query string from all view state and
  calls `writeUrlQuery` — depends on every piece of shareable state.
- **Omit params at their default** to keep links clean (e.g. don't write
  `bm=satellite`, the default basemap).
- Track the **map camera** (`lat`/`lng`/`z`) on `moveend` into a `mapView`
  state and include it. On cold load, initialize the map at the hydrated camera
  and **suppress the first auto-`flyTo`** (a `suppressFlyRef`) so you don't
  override the shared view.

Use short, stable param names (`bm`, `z`, `lat`, `lng`, plus per-tool keys).
`replaceState` — never `pushState` — so panning doesn't spam browser history.

## 2. Default basemap = Satellite (required)

`DEFAULT_BASEMAP_ID = 'satellite'` (`mapbox://styles/mapbox/satellite-streets-v12`).
Offer a basemap picker (Satellite / Dark / Light / Streets, + others as needed),
but satellite is the default everywhere.

**Globe carve-out:** planet-scale tools whose subject is inherently global
(`/inmotion`, code in src/systems) may use `projection: 'globe'` with the `/live`-style fog/atmosphere
(`setFog` in `style.load` — see `src/systems/SystemsApp.jsx`). Mercator badly
distorts polar circulation at low zoom. Everything else in this doc still
applies to them — satellite default, URL state, zoom indicator, `style.load`
readiness.

## 3. Live zoom indicator (required)

Render the shared `<ZoomIndicator map={mapRef.current} />`
(`src/components/ZoomIndicator.jsx`) once the map exists:

```jsx
<div className={styles.container}>
  <div ref={containerRef} className={styles.mapWrap} />
  {mapReady && <ZoomIndicator map={mapRef.current} />}
  …
```

It self-subscribes to zoom changes and sits top-right, just below the Mapbox
`NavigationControl`. Don't reimplement it per tool — use the shared component so
every map reads identically.

## 4. Set `mapReady` from `style.load`, not `load` (gotcha)

Wire readiness in the `style.load` handler:

```js
map.on('style.load', () => { addLayers(); setMapReady(true) })
```

`style.load` fires on the initial style **and after every basemap switch**, so
it both asserts readiness and re-adds your sources/layers when the style
changes. The one-shot `'load'` event can be **missed under React StrictMode's
mount/unmount with heavier styles like satellite**, leaving `mapReady` stuck
false (no layers, no zoom badge). Always set `setMapReady(false)` in the init
effect's cleanup.

## 5. Shared building blocks (required)

- **Token:** `const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN` — never
  hardcode a token. Guard for its absence.
- **Place search:** reuse `src/components/GeoSearch.jsx` (the `/api/geo` proxy).
  Don't roll your own geocoder. On select, tools that fly the camera MUST call
  `flyToSearchResult(map, r)` from `src/lib/eaGeoSearch.js` (bbox fit when the
  result has one, else the per-type zoom preset) — never a hand-rolled
  `flyTo` with a fixed zoom. Tools that scope a view instead (e.g. /quakes
  radius) keep their own camera logic behind the same GeoSearch UI.
- **Time:** anything that moves through time (a slider, play, a date range,
  "last N hours") uses the shared time bar in `src/components/timebar/`. Read
  `docs/TIME_BAR.md` first: where it sits, what its label says, and how ranges
  work are settled. Do not build another time control.
- **Chrome:** dark-glass panels — `rgba(10,14,23,0.85)`, `1px solid
  rgba(255,255,255,0.08)`, `backdrop-filter: blur(8px)`, ~8–10px radius. Root is
  `position: fixed; inset: 0`. Top-left EarthAtlas wordmark + a tool sub-badge;
  `GeoSearch` top-right; basemap picker below it.

## 6. Share control + per-view social cards (required)

Every map tool renders the shared `<ShareControl />`
(`src/components/ShareControl.jsx` — the standard box-with-arrow-up icon) in
its top-right control column. It shares the current URL (native share sheet,
else clipboard + toast) — the URL-state convention (§1) makes that URL the
complete share.

**Social cards for copy/pasted URLs:** a plain paste into
Facebook/LinkedIn/X must unfurl with an image of the actual view. The
machinery (`src/lib/shareCard.js`):

- On every settled view change, call `scheduleViewCard(capture)` (debounced,
  deduped) right after the URL-persist effect writes the query string. The
  snapshot uploads to `/api/share-card` keyed by **SHA-1(pathname + search)**
  of the canonical URL.
- `middleware.js` computes the same hash when a crawler fetches any tool URL
  with params and serves the stored snapshot as `og:image`. No snapshot or no
  params → the tool's static SEO html (add new tools to the middleware
  `TOOLS` table + `matcher`).
- `capture` returns a 1920×1080 JPEG blob of the view. Plain Mapbox tools use
  the generic `captureMapImage(map)` from the same lib; tools with overlay
  canvases provide their own compositor (see `captureStill` in
  `src/systems/clipRecorder.js`).

Never fake the card image — it must be real pixels a user actually saw
(no-synthetic-data rule applies to previews too).

## 6b. Record a clip (required on every map tool page)

**Every subsite and every customer or partner site has the video tool (Josh, 2026-11-28).** Full write-up, page
list, branding rules and known gaps: `docs/CLIP_RECORDER.md`.

A video of exactly what the user sees and does: the map, its popups and pins, pans, zooms and clicks, with the
credits burned into the picture and an end card whose QR code opens the same view.

- Standard map page: one component, under the Share button.
  `<MapClip mapRef={mapRef} label="Quakes" photos={photos} sources={() => ['Earthquakes: U.S. Geological Survey']} when={() => timeText} />`
  (`src/components/clip/MapClip.jsx`). `sources` are short "What: Who" credits for the layers that are ON;
  the time is read from the shared time bar when the page has one (`when` overrides it); A partner's logo is not passed per page: on a partner's host
  (`src/lib/brand.js`, e.g. explore.sanjuans.org) its white `logo.dark` is burned into the top-left corner of every
  clip, and "Powered by EarthAtlas" stays top-right. The one exception: a page that is a partner's tool on every
  address passes `brand` (/shoreline → Friends).
- The basemap picker moves one slot down: add the global class `ea-below-clip` (index.css) to its class. Column order is
  share (110) → clip (154) → basemap (198); phones 62 → 106 → 150.
- Popups and `mapboxgl.Marker` pins are HTML, so `src/lib/clipDomLayer.js` redraws them (boxes, text, images, inline
  SVG). Not drawn: side panels and legends, CSS gradients, `::before`/`::after` content, form fields. A cross-origin
  image appears only if its server allows it (CORS).
- A page with its own canvases over the map (/inmotion) uses `ClipStudio` directly and passes them as `getOverlays`.
- Engine: `src/lib/clipRecorder.js`. The only Mapbox-specific code is `mapboxBasemapSource()`.

## 6c. One credit line on the map (required)

Every map page renders `<ImageryLine photos={photos} mapRef={mapRef} />` (`src/components/basemap`). It is the map's
only credit line (Josh, 2026-11-30): small type, one row, on the very bottom edge of the window (Josh, 2026-12-28).

- Text: `Photos: <photos on screen> · © Mapbox © OpenStreetMap [© Maxar] · Improve this map`, each part a link.
- Mapbox's own gray credit box is hidden while the line is on the map. So a source's `attribution` string is no
  longer shown anywhere: **credit data layers in the left panel** (beside the layer and in the sources list), not
  on the map.
- Sentinel-2 photos read "EOxCloudless <year>". EOX's license gives a longer sentence; the short form is Josh's
  decision (2026-11-30). The full sentence shows on hover and in every site's "How this is sourced" list, which
  `SourcesFooter` adds on its own ("Base map and photos").
- It never floats above a time bar or panel. Anything a page keeps along the bottom starts 16 px up, so the line fits
  under it.
- Photo mode of the clip tool hides the line; the photo's own credits take its place.
- Photos and videos use the same short photo credit (`photoCreditText`).

## 7. Route wiring — the 5 places (required)

It's a client-side React Router SPA (not a multi-page Vite build). To add a
tool at `/<tool>`, touch exactly five places:

1. `src/<tool>/<Tool>.jsx` (+ `.module.css`) — self-contained component.
2. `src/main.jsx` — import + `<Route path="/<tool>" element={<Tool />} />`.
3. `vercel.json` — `{ "source": "/<tool>", "destination": "/<tool>.html" }`,
   above the SPA catch-all rewrite.
4. `scripts/generate-route-html.js` — a `ROUTES` entry (SEO-patches
   `dist/index.html` → `<tool>.html` so crawlers get real title/OG tags).
5. `scripts/generate-sitemap.js` — `addUrl('/<tool>')`.

## Deploy

Commit straight to `main`; `git push origin main` → Vercel git integration
auto-builds production. (All feature commits go direct to main.)

---

_When you add or change a convention here, update this file in the same change
so it stays the single source of truth._
