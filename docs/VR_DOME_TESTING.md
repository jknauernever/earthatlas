# Testing the VR and dome views

A plain guide to seeing the globe viewer on a Mac, in a headset and on a dome. Written for someone who has not
used a VR headset before.

Status: first version, 9 Dec 2026, written at step 3 of the build. What works today is the **screen view** and the
**test hub**. Sections marked "arrives with step 4" or "step 5" are placeholders and are filled in when those
steps are built. Plan: `docs/briefs/vr-dome-output-plan.md`.

## What exists today

| Address | What it is | State |
|---|---|---|
| `/quakes/lab` | Test hub: every output as a large button, the build version, and whether the browser has WebXR | Works |
| `/quakes/vr` | The 3D globe with live quakes. In a headset this address will also offer "Enter VR" | Screen view works; headset mode is step 4 |
| `/quakes/dome` | The circular fisheye image for a planetarium | Step 5 |
| `/quakes/dome?preview=1` | The fisheye image shown inside a virtual dome | Step 5 |

None of these is linked from the site or listed for search engines.

## On the Mac

### Start it

From the repo folder, on the `vr-dome-outputs` branch:

```bash
npm run dev:vr
```

It starts the usual dev server on port 5173, opens the test hub, and prints the addresses. If a dev server is
already running on 5173 it starts nothing and only prints the addresses. Stop it with Ctrl+C.

The viewer needs no Mapbox token and no `.env.local`. It loads no data onto the Mac: the page reads the public
USGS feed in the browser.

### Open the test hub

`http://localhost:5173/quakes/lab`

- **Screen** opens the globe.
- **Build** shows the commit the dev server started from. Restart the server after pulling new work to update it.
- **WebXR in this browser** says whether "Enter VR" could work here. In ordinary Chrome on a Mac it reads
  "no VR headset or emulator is reported". That is expected.

### The screen view

`http://localhost:5173/quakes/vr`

| To do this | Do this |
|---|---|
| Spin the globe | Drag. It moves more finely the closer you are |
| Zoom | Scroll, or pinch on a trackpad or phone |
| See one quake's details | Click or tap its circle. The card has a link to the USGS record |
| Play the past 30 days | Press play on the time bar, or the space bar |
| Change speed | 1×, 2×, 4× on the time bar |
| Step through time | The step buttons, or the left and right arrow keys (six hours; with shift, one day) |
| Go to a moment | Drag the timeline |
| Return to live | The "Go to now" pill |
| Hide or show the quakes | Click "Earthquakes" in the left panel |

What you are looking at:

- At rest: quakes from the past 7 days, magnitude 2.5 and up. Brighter circles are more recent. The page reloads
  the feed every 5 minutes, and a quake that arrives pulses.
- Playing: 30 days in about 30 seconds at 1×. Each quake appears at its moment and fades over 48 hours. At the end
  the globe returns to the past 7 days.
- The feed is capped at the 2,000 largest quakes of the 30 days (the headset budget). When the month has more, the
  panel says how many are shown.

### VR on the Mac without a headset (arrives with step 4)

Meta's Immersive Web Emulator extension for Chrome makes the browser behave like a Quest. Installing it, switching
it on for `localhost`, and moving the simulated headset and controllers are written up here when headset mode is
built. With the emulator on, the test hub's WebXR line reads "Yes".

### The dome on the Mac (arrives with step 5)

`/quakes/dome?preview=1` will show the fisheye image inside a virtual dome. Keyboard and gamepad controls are
listed here when the dome is built.

## On the headset (arrives with step 4)

The headset needs an `https` address; `localhost` on the Mac is not reachable from it. The plan has two paths:
the live site after a reviewed build is merged, and a one-command tunnel from the Mac for a quick look. First-time
Quest setup, opening and bookmarking the test hub in the Quest browser, entering and leaving VR, and the controller
buttons are written up here in step 4.

## If something looks wrong

| What you see | Likely cause | What to do |
|---|---|---|
| A dark gray ball with no continents | The Earth image is still loading | Wait a few seconds; reload if it stays |
| "Could not load earthquakes from USGS" | The USGS feed did not answer | Reload the page |
| `npm run dev:vr` says the port is in use and stops | Something else holds port 5173 | Close the other program, or use the server that is already running |
| The test hub shows an old build | The dev server was started before the latest commit | Stop it and run `npm run dev:vr` again |
| A page says "No VR view for this subsite yet" | Only quakes has a layer so far | Use `/quakes/vr` |

## For developers

- Code: `src/globe/`. The scene (`scene/GlobeScene.js`) knows nothing about cameras or the page; each output in
  `outputs/` draws it its own way.
- A layer is a descriptor plus features (`src/globe/contract/schema.js`). Add one in `src/globe/layers/`.
- Contract test: `npm run test:globe` (no network).
- In the dev server, `window.__eaGlobe` holds the scene and the screen output for checks from the console.
