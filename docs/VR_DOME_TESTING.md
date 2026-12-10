# Testing the VR and dome views

A plain guide to seeing the globe viewer on a Mac, in a headset and on a dome. Written for someone who has not
used a VR headset before.

Status: 9 Dec 2026, step 4 of the build. What works today is the **screen view**, the **test hub** and
**headset mode in the Chrome emulator**. Headset mode has not been on a real headset yet. Sections marked
"step 5" or "not set up yet" are placeholders. Plan: `docs/briefs/vr-dome-output-plan.md`.

## What exists today

| Address | What it is | State |
|---|---|---|
| `/quakes/lab` | Test hub: every output as a large button, the build version, and whether the browser has WebXR | Works |
| `/quakes/vr` | The 3D globe with live quakes. With a headset or the emulator it also shows "Enter VR" | Works on screen and in the emulator |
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
- The feed is capped at the 3,000 largest quakes of the 30 days (the headset budget). When the month has more, the
  panel says how many are shown.

### VR on the Mac without a headset: the Chrome emulator

Meta's Immersive Web Emulator makes Chrome behave like a Quest headset. It shows that things work. It cannot
show how they feel: size, comfort, text sharpness and frame rate are judged only in a real headset.

Set up, once:

1. Install "Immersive Web Emulator" (Meta Platforms) from the Chrome Web Store, and pin it to the toolbar.
2. Open `http://localhost:5173/quakes/vr`.
3. Click the **IWE** toolbar button to switch the emulator on for this site. The page reloads. It stays on for
   `localhost` until you switch it off.

When it is on, the test hub's "WebXR in this browser" line reads "Yes" and the globe page shows a red
**Enter VR** button, top right.

Press **Enter VR**. The page becomes the headset's view:

- The globe floats in front of you, about 60 cm across.
- A panel on the left has the legend, the time on show, Play, the speeds, Now and **Leave VR**.
- Select a quake and its details appear on a panel on the right.
- Two white lines are the controllers' pointing rays.

The emulator adds its own controls over the page: a toolbar along the top, and a box for each controller,
**Controller [L]** and **Controller [R]**.

| To do this | In the emulator |
|---|---|
| Move a controller | Type in its **Pos** boxes and press Return (X is left and right, Y is up and down, Z is toward and away) |
| Aim a controller | Type in its **Rot** boxes and press Return |
| Pull the trigger | The **Trig** row in the controller's box |
| Squeeze the grip | The **Grip** row |
| Push the thumbstick | Drag the blue dot in the **Stick** circle |
| Press A or X | The **A** row (right controller) or **X** row (left controller) |

What the viewer does with them:

| Control | What it does |
|---|---|
| Trigger, ray on a circle | Selects that quake. Its details open on the right panel |
| Trigger, ray on a panel button | Presses it: Play or Pause, 1× 2× 4×, Now, Leave VR, Close |
| Grip, then move that hand | Spins the globe, as if rolling it |
| Both grips, hands apart or together | Makes the globe larger or smaller. The panels step aside |
| Thumbstick | Left and right spins the globe, up and down tilts it |
| A or X | Play / pause |

To leave: point a ray at **Leave VR** on the left panel and pull the trigger. Reloading the page also ends the
session.

Checked so far (9 Dec 2026): the Pos boxes, Trig, Grip, Stick and A rows. Not yet tried: the Rot boxes, dragging
the colored arrows drawn on each controller, and the icons in the emulator's top toolbar. A controller's ray
points straight ahead until it is rotated, so the simplest way to aim is to move the controller with Pos until
its ray crosses the globe or a button.

An easy first try: push the right **Stick** to spin the globe, then press **A** to play the month.

### The dome on the Mac (arrives with step 5)

`/quakes/dome?preview=1` will show the fisheye image inside a virtual dome. Keyboard and gamepad controls are
listed here when the dome is built.

## On the headset (not set up yet)

Nothing has been tried on a real headset yet. The controls are the same as in the emulator table above: trigger
selects and presses, grip spins and resizes, thumbstick spins, A or X plays.

The headset needs an `https` address; `localhost` on the Mac is not reachable from it. How the headset gets one
is still to be settled (the live site after a reviewed build is merged, or a tunnel from the Mac). First-time
Quest setup, opening and bookmarking the test hub in the Quest browser, and entering and leaving VR are written
up here once that path exists.

## If something looks wrong

| What you see | Likely cause | What to do |
|---|---|---|
| A dark gray ball with no continents | The Earth image is still loading | Wait a few seconds; reload if it stays |
| "Could not load earthquakes from USGS" | The USGS feed did not answer | Reload the page |
| `npm run dev:vr` says the port is in use and stops | Something else holds port 5173 | Close the other program, or use the server that is already running |
| The test hub shows an old build | The dev server was started before the latest commit | Stop it and run `npm run dev:vr` again |
| A page says "No VR view for this subsite yet" | Only quakes has a layer so far | Use `/quakes/vr` |
| No **Enter VR** button | The browser reports no headset. In Chrome the emulator is off for this site | Click the IWE toolbar button on the page, let it reload, and check the test hub's WebXR line |
| "VR did not start" | The headset or emulator refused the session | Reload the page and press Enter VR again |

## For developers

- Code: `src/globe/`. The scene (`scene/GlobeScene.js`) knows nothing about cameras or the page; each output in
  `outputs/` draws it its own way: `screen.js`, and `headset.js` on the same renderer through WebXR.
- A layer is a descriptor plus features (`src/globe/contract/schema.js`). Add one in `src/globe/layers/`.
- Contract test: `npm run test:globe` (no network).
- In the dev server, `window.__eaGlobe` holds the scene and the screen output for checks from the console.
