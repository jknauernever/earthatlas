# Testing the VR and dome views

A plain guide to seeing the globe viewer on a Mac, in a headset and on a dome. Written for someone who has not
used a VR headset before.

Status: 9 Dec 2026, step 5 of the build. What works today: the **screen view**, the **test hub**, **headset mode**
(checked in the Chrome emulator, and Josh has entered VR on a real Quest from earthatlas.org), and the **dome
fisheye and dome preview** (checked on the Mac and in the emulator). The dome views have not been on a real dome,
and the dome preview has not been tried in a real headset. Plan: `docs/briefs/vr-dome-output-plan.md`.

## What exists today

| Address | What it is | State |
|---|---|---|
| `/quakes/lab` | Test hub: the outputs grouped by where you are (in a headset, on a dome projector, on this screen), the build version, and whether the browser has WebXR | Works |
| `/quakes/vr` | The 3D globe with live quakes. With a headset or the emulator it also shows "Enter VR", which puts you inside the Earth | Works on screen, in the emulator and in a headset |
| `/quakes/vr?view=outside` | The same page; Enter VR keeps the globe floating in front of you | Works |
| `/quakes/vr?view=inside` | The inside view on a flat screen: the Earth wrapped around you, seen from its center | Works |
| `/quakes/dome` | The circular fisheye image for a planetarium projector, with the Earth covering the dome | Works on the Mac; not yet on a dome |
| `/quakes/dome?view=outside` | The dome image with a globe floating toward the front instead | Works on the Mac; not yet on a dome |
| `/quakes/dome?preview=1` | The fisheye image shown inside a virtual dome | Works on the Mac and in the emulator |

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

### Inside the globe

`/quakes/vr?view=inside` (the **Inside the globe** button on the hub) is the same page seen from the center of
the Earth, with the map all around you. A real globe seen from inside is a mirror image, with east on the left.
This view is flipped so it reads like a normal map: north up, east on the right.

- Drag to look around; the picture follows the pointer. Scroll to narrow or widen the view.
- Click a circle for its details. Play, the legend and the time bar work as in the screen view.
- In VR, **North up** on the left panel (or a thumbstick pressed in) rights the Earth after you have dragged it
  around, keeping the place straight ahead of you where it is.
- With a headset or the emulator, **Enter VR** puts you at the center of a globe about 6 m across. This is
  what Enter VR does from plain `/quakes/vr` too, with the part of the Earth you were looking at straight
  ahead; `/quakes/vr?view=outside` keeps the globe floating in front of you instead. Grip and
  move a hand to drag the world around you, or push a thumbstick to turn it. Trigger selects, A or X plays,
  and Leave VR is on the left panel. The globe is not resized in this view.

The Earth image is 4K around the whole planet, so from inside it looks soft, more so in a headset. A sharper
image is a step 6 decision.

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

### The dome on the Mac

There are two dome pages. Both are black, with nothing on them but the picture. Move the mouse and a few small
buttons appear top left (Test hub, Keys, North up, Full screen); they fade a few seconds after the mouse stops.

**Dome fisheye, `/quakes/dome`.** One circle: the image a dome projector shows. The middle of the circle is the
top of the dome, the bottom edge is the front, where the audience faces. So the place in focus sits in the lower
half of the circle and the words along the bottom curve. That is correct: on a dome they come out level.

**Dome preview, `/quakes/dome?preview=1`.** The same circle, put on the inside of a virtual dome about 6 m
across, seen from a seat near the middle. Drag turns the Earth; hold Shift and drag to look around. This is how
the dome is judged without the dome.

Two views (Josh, 9 Dec 2026: inside is the default):

- **Inside, the default.** The Earth covers the dome and the audience sits at its center. The map is mirrored so
  it reads the right way round, north up and east on the right. Half the planet shows at a time; the keys turn
  the rest around, and stepping to a quake swings it to the front. `+` and `−` zoom in up to 4 times.
- **Outside, `view=outside`.** A globe floating toward the front of a dark dome. `+` and `−` change its size.

Turning the Earth (both views): **drag** and the spot you grab follows the pointer, on any axis, so any part of
the planet can be pulled up from below the horizon. **Scroll** zooms. The map can end up sideways or upside
down; **North up** (the button top left, the `U` key, or a gamepad stick pressed in) rights it and keeps the
same place in front. Stepping to a quake and reset also right it. In the preview, hold **Shift** and drag to
look around the dome, and Shift-scroll to widen the view.

What is on the dome:

- The Earth. The place in focus is toward the front and part way up.
- Along the lower front: the title and sources on the left, the date and the count in the middle, the legend on
  the right.
- A label beside a quake when one is selected.

Keys (press **?** on either page for this list):

| Key | What it does |
|---|---|
| ← → | Spin the globe |
| ↑ ↓ | Tilt it |
| + and − | Make it larger or smaller |
| Page Up, Page Down | Raise or lower it on the dome |
| N, P | Step to the next or previous significant quake (M4.5 and above), by time. The first press picks the newest. The globe turns to face it and its label appears |
| Esc | Clear the selection |
| R | Slow rotation on or off (once around in two minutes). A selection holds the globe still |
| Space | Play the past 30 days, or pause |
| 1, 2, 4 | Playback speed |
| Home | Back to now |
| 0 | Reset the view |
| F | Full screen |

Gamepad (any standard controller, such as an Xbox or PlayStation pad; press a button once so the browser sees
it). Not yet tried with a real gamepad.

| Control | What it does |
|---|---|
| Left stick | Spin and tilt |
| Right stick, up and down | Larger or smaller |
| A | Play or pause |
| B | Slow rotation on or off |
| X | Playback speed (1×, 2×, 4×) |
| Y | Back to now |
| Bumpers, or D-pad left and right | Previous or next significant quake |
| Start | Reset the view |

Options go on the address, after a `?` and joined by `&`:

| Option | Meaning | Default |
|---|---|---|
| `preview=1` | The virtual dome instead of the bare circle | off |
| `preset=mu2` | Digitarium Mu 2: a 2160-pixel circle in a 3840 × 2160 frame, 175° | off |
| `fov=180` | Field of view in degrees, 90 to 220 | 180 |
| `lens=equidistant` | The lens mapping: `equidistant`, `equisolid`, `stereographic` or `orthographic` | equidistant |
| `view=outside` | A globe floating toward the front, instead of the Earth on the dome | inside |
| `el=45` | How far up the dome the place in focus (or the outside globe) sits, in degrees above the horizon | 45 |
| `az=0` | Degrees right of the front | 0 |
| `zoom=1` | Inside view: how many times nearer, 1 to 4 | 1 |
| `size=56` | Outside view: how wide the globe is, in degrees | 56 |
| `play=1` | Start playing | off |
| `loop=1` | With `play=1`: play again after each pass, for an unattended show | off |
| `rotate=1` | Start with slow rotation on | off |

Example: `/quakes/dome?preset=mu2&play=1&loop=1&rotate=1`.

The Mu 2's real lens mapping and field of view are not confirmed by Digitalis. `lens` and `fov` are there so
the image can be matched to the projector on the day.

### The dome preview in the emulator or a headset

Open `/quakes/dome?preview=1` with the emulator on (or in the Quest browser), move the mouse so the buttons
show, and press **Enter VR**. You stand in the middle of the dome. The table below is for controllers. With
bare hands a panel of buttons appears to your left instead; see "Bare hands" further down.

| Control | What it does |
|---|---|
| Right thumbstick | Spin and tilt the globe |
| Left thumbstick, up and down | Zoom in or out (outside view: larger or smaller) |
| Right trigger, left trigger | Next, previous significant quake |
| A or X | Play / pause |
| B or Y | Slow rotation on or off |
| Both grips, held for a second | Leave VR |

## On the headset

Josh has entered VR at `/quakes/vr` on a real Quest. The dome preview has not been tried on one yet.

The headset needs an `https` address; `localhost` on the Mac is not reachable from it. For now that is the live
site, after a build has been pushed to `main` with Josh's go-ahead:

1. In the Quest browser, open `https://earthatlas.org/quakes/lab` and bookmark it. Everything else is one tap
   from there.
2. Check the **Build** line shows the build you expect, and that "WebXR in this browser" reads "Yes". If the
   build is old, reload.
3. Tap **VR**, then the red **Enter VR** button, top right. The first time, the headset asks permission.
4. For the dome, tap **Dome preview**, then **Enter VR**.

In `/quakes/vr`: trigger selects a quake or presses a panel button, grip and move a hand spins the globe, both
grips resize it, the thumbstick spins and tilts, A or X plays, and **Leave VR** is on the left panel. The
headset's own menu button also leaves VR.

## Bare hands (14 Dec 2026)

Every headset view works with no controllers: the globe in front of you, inside the Earth, the big curved
screen, and the dome preview. The gestures are the same on a Meta Quest and on an Apple Vision Pro. Controllers
work as before. Brief: `docs/briefs/vr-hand-input-build-brief.md`; what was checked beforehand:
`docs/briefs/vr-hand-input-survey.md`.

Checked so far (14 Dec 2026): with Meta's emulator engine driving Quest-style hands by script, and in the
visionOS 27.2 Simulator (Enter VR, a pinch that selected a quake, a pinch-drag that turned the globe).
**Not yet tried: a real Quest with the controllers down, a real Vision Pro.** Josh has no Vision Pro, so
the Simulator is the only Vision Pro path for now, and precision and comfort there are unverified.

### Gestures, controllers and hands side by side

| To do this | Controllers | Bare hands |
|---|---|---|
| Select a quake | Right trigger with the ray on it (left: a quick tap) | Pinch on it and let go without moving. The nearest quake within about 1.5 degrees is taken |
| Press a panel button | Trigger with the ray on it | Pinch on it. The nearest button within about 2 cm is taken |
| Spin the Earth | Hold a grip (or the left trigger) and move the hand; or the thumbsticks | Pinch, hold and move the hand. It becomes a drag after 2 cm |
| Slide the curved screen's map | Hold a grip and move; or the right stick | Pinch, hold and move the hand |
| Resize the globe in front of you | Both grips, hands apart or together | Two pinches, hands apart or together |
| Zoom inside the Earth or on the curved screen | Left thumbstick | Two pinches, hands apart or together; or hold a pinch on **+** or **−** on the left panel |
| Move between the three stages | Left thumbstick, past a limit | Two pinches pulled or pushed well past the limit; or keep holding **+** or **−** |
| North up | Press a thumbstick in; or the panel button | Pinch **North up** |
| Play and pause | A or X; or the panel button | Pinch **Play** |
| Speed, Now, Layers, Close | Trigger on the panel | Pinch on the panel |
| Leave VR | Trigger on **Leave VR** | Pinch **Leave VR** |

Zoom by two pinches or by **+** and **−** is about the place your head faces, since a hand has no ray to
point with on a Vision Pro. After a change of stage, let go and pinch again to carry on.

What you see with hands:

- A small amber ring where each pinch lands. It fades in under a second.
- On a Quest, a faint ray from each hand. On a Vision Pro, no ray: the pinch lands where you are looking.
- A hint in front of you, low down, when a session starts with no controller in hand: "Pinch to select · Pinch
  and drag to spin · Both hands to resize". It goes after your first pinch that does something.
- You can pick controllers up or put them down at any time. The view follows without a reload.

In the dome preview a panel stands to your left whenever no controller is held: Play, the speeds, Now,
Previous, Next, North up, **−** and **+**, Auto-spin, Clear and Leave VR. Pinch on the dome to select the quake
there, pinch and drag to turn the Earth, two pinches to zoom.

### On a Meta Quest

1. Put the controllers down where the headset cannot see them moving. Hands take over after a moment.
2. Leave the palm-toward-face pinch alone: that is the headset's own menu.
3. The page asks the headset for hand tracking. The Quest may ask you to allow it the first time.

To learn whether the Quest gives hands without that request, add `hands=0` to the address
(`/quakes/vr?hands=0`), enter VR, try a pinch, then read the test hub's **Inputs in the last VR session** line.
`hands=1` forces the request on.

### On an Apple Vision Pro (Safari, visionOS 2 or later)

- Tap **Enter VR**. Safari asks once whether the site may start an immersive experience. Allow it.
- There is no second prompt: the page does not ask Safari for hand tracking, because pinching does not need
  it. (`hands=1` in the address asks for it, and then Safari shows a second prompt.)
- Look at a thing and pinch. The page learns where you are looking only at the moment of a pinch, so nothing
  highlights as you look around.
- The Digital Crown leaves the session at any time.

### The visionOS Simulator on the Mac

Set up on Josh's Mac on 14 Dec 2026 (Xcode 27.2, visionOS 27.2 runtime). On another Mac:

1. Install Xcode from the Mac App Store (3.7 GB installed; needs an Apple silicon Mac). Then, in a terminal:
   `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`, `sudo xcodebuild -license`,
   `sudo xcodebuild -runFirstLaunch`.
2. Download the visionOS platform (7.65 GB): `xcodebuild -downloadPlatform visionOS`, or Xcode > Settings >
   Components.
3. Open the Simulator (Xcode > Open Developer Tool > Simulator) and start an Apple Vision Pro device.
4. Start the dev server on the Mac (`npm run dev:vr`). In the Simulator open Safari and go to
   `http://localhost:5173/quakes/lab`. The Simulator shares the Mac's `localhost`.
5. Open a VR link, tap **Enter VR**, and allow the prompt.

In the Simulator the mouse pointer stands in for your eyes and a click is a pinch: click to select or press,
click and drag for pinch and drag. W, A, S, D move you and a right-button drag turns your head.

The Simulator reports each pinch as a transient pointer with no left or right, one button, and no hand
tracking; the test hub shows this after a session. The Digital Crown (Home) button leaves the session.

What it cannot show: two pinches at once (so two-hand zoom; use **+** and **−**), hand tracking, and how
precise or comfortable looking and pinching is. Those need a real Vision Pro.

### Hands in the Chrome emulator

The Immersive Web Emulator has a hand mode: use the input-mode menu in its top toolbar to switch from
controllers to hands. Each hand's box has a **Pinch** control. It imitates a Quest's hands, which is enough to
try selecting, dragging, two-hand zoom and switching between controllers and hands. It cannot imitate a Vision
Pro pinch. The emulator only offers hands when the page asks for hand tracking, which it does in Chrome.
Not yet tried by hand in the extension (14 Dec 2026); the checks so far drove the same engine by script.

### What the headset is giving the page

A headset has no console, so each VR session notes the inputs it was given. After leaving VR, open the test hub
(`/quakes/lab`): **Inputs in the last VR session** lists each one as a controller, a tracked hand or a pinch
(transient pointer), with left or right if reported, whether a trigger or pinch arrived, and whether hand
tracking was granted. With `fps=1` in the address the same list shows live at the foot of the left panel.

### When a pinch does nothing

| What you see | Likely cause | What to do |
|---|---|---|
| Nothing happens, and the test hub lists only controllers | The headset still sees the controllers | Put them down out of view and wait a moment |
| Nothing happens, and the test hub lists no inputs | Quest: hands are off in the headset's settings, or were not offered. Vision Pro: no pinch reached the page | Quest: check that hand tracking is on in the headset's settings (under movement tracking), and try `hands=1`. Vision Pro: look at the globe or a button, then pinch with the hand in view of the headset |
| The test hub lists hands, but "No trigger or pinch was received" | The pinch was not recognized | Hold the hand up in view, palm away from you, and touch thumb to index finger |
| A pinch opens the headset's menu | Palm was toward your face | Turn the palm away |
| A pinch presses the wrong button | Looking and pinching is less exact than a ray | Look at the middle of the button. Tell Claude which buttons: they can be made larger |
| A pinch on a quake selects nothing | It landed more than about 1.5 degrees away, or the hand moved more than 2 cm | Zoom in, or hold the hand still while pinching |
| The Earth spins when you meant to select | The hand moved more than 2 cm during the pinch | Pinch and let go without moving the hand |
| Two pinches in the Simulator do nothing | It makes one pinch at a time | Use **+** and **−** on the panel |

## Zoom in VR: one control from the whole globe to street level

The **left thumbstick** zooms, forward in and back out, on the spot the left controller points at.

- Zoomed out, the globe floats in front of you and the stick makes it larger or smaller.
- Zoom in past its largest size and you are **inside** it, the place you pointed at straight ahead.
- Keep going and the surface grows around that spot, which stays a few metres away: 3 times with the ordinary
  Earth, 36 with NASA tiles, and to about z21 (single buildings) with the Mapbox-painted map.
- Zoom back out past full size and you are **outside** again, that place facing you.

The change between outside and inside is a short dip to dark: the surface cannot pass through your head, and
inside the map is mirrored so it reads correctly. It leaves the Earth north-up. After a change the stick must
come back to the middle before it zooms again. Turning slows as you zoom in. **North up** (panel, or a thumbstick
pressed in) also returns you to the center at full size. The right thumbstick turns and tilts. Checked in the
Chrome emulator (10 Dec 2026).

Zoom doubles about every quarter second at full stick. While you zoom or drag, no new tiles are fetched; the view
sharpens once you stop. **Hold the left trigger and move your hand** to drag the Earth (either grip does the same);
a quick left tap still selects, and the right trigger always selects.

A held grip or trigger moves the Earth three times the hand's own travel (`DRAG_GAIN`), and on the curved screen
0.45 m of hand travel drags the map one screen-width.

Each change of stage keeps the place you are **facing** and puts it straight ahead (the curved screen, too: it opens centered on the place
you are looking at, at the zoom the left controller had reached). A bug worth remembering (fixed
10 Dec 2026): the outside-to-inside change used the controller's ray, but with the globe at full size a hand held
out is already inside it, so the ray met the far side and the view jumped to the other side of the world.
Measured in the emulator from Seattle: screen to inside lands within 0.2 degrees; inside to outside within a few.

A bug worth remembering (fixed 10 Dec 2026): seen from inside, the map is drawn at 1.004 times the globe's radius,
level with the markers. Zoom used to measure to radius 1, so far in, the map sat kilometres behind the spot being
zoomed on and the picture stopped getting closer near z12. Anything that measures closeness to the surface uses
`GlobeScene.surfaceRadius`.

## The big curved screen: the close-in stage

Zoomed in past about z10.5 on the websites' map (`earth=mapbox`), the view fades from the inside of the globe to a
flat map on a very large curved screen: it wraps 180 degrees around you at 2.6 m, about 8 m along the curve and
3.3 m tall, from the floor to well overhead. Close in, a globe is the wrong shape: the place you are looking at is
a patch of wall and the rest of the planet curves away around you. (A waist-high map table was tried first and
dropped; Josh, 10 Dec 2026: it should feel like a big projection of the data, with some curve.)

- **Left stick** zooms on the spot the left controller points at (to z21). Pull back past about z8.5 and you are
  back inside the globe, with the screen's center straight ahead.
- **A held grip or left trigger** drags the map with your hand. **Right stick** slides it.
- **A or X** plays; the panels stay beside you. Quakes are not drawn on the screen yet.
- `curve=120` (any 40 to 300) in the address changes how far it wraps, to compare.

What is on the screen is one whole view drawn by the hidden Mapbox map, with every layer that map has (the proof's
ship tracks are a real Mapbox layer on it). The map redraws a few times a second while you move and once when you
stop; in between, the screen slides and scales the picture it has, so it can look soft for a moment.

Layers on the websites' map (`earth=mapbox&layers=sst,tracks`) are real Mapbox layers on the hidden map, so they
show on the curved screen and on the globe's tiles alike:

- `sst`: /inmotion's sea temperature, baked once into a whole-world picture with its own color ramp, opacity and
  land mask (cells are about 20 km, so narrow channels look blocky close in, as on /inmotion).
- `tracks`: /ships' US-wide tracks, and from zoom 9 its detailed Salish Sea tracks (newest month), in /ships' own
  line style. Both show tankers only, as /ships opens (June 2026 is the newest month of each); `kinds=cargo,tanker` or `kinds=all` picks others.

To open straight onto the screen, add `at=lon,lat,zoom` (zoom 9 or more), for example
`/quakes/vr?earth=mapbox&layers=tracks&at=-122.34,47.6,12`. This is how a regional site such as `/shoreline`
would start. Without `earth=mapbox` there is no screen and zoom stays on the globe.

Checked in the Chrome emulator (10 Dec 2026): hand-off in and out, zoom, slide, direct open. Not yet on a headset:
how fast the map redraws there, sharpness across 180 degrees, and comfort. Code: `outputs/mapScreen.js`.

## The zoom level readout

Every view shows the map zoom level, on the same scale as the websites' maps (Mapbox zoom), so a view here can be
compared with one on `/quakes` or `/ships`.

- Screen: the shared zoom badge (`src/components/ZoomIndicator.jsx`), top right, as on every map tool.
- VR: small, top right of the left panel. It is the level of the place straight ahead of you.
- Dome: at the end of the line under the date. It is the level of the place in focus.

`GlobeScene.zoomLevel()` works it out from how far the viewer is from the surface and how many pixels the view
gives to an angle. In VR and on the dome it uses the display's nominal sharpness, so treat it as close, not exact.

## The headset on localhost, over a USB cable

To see unpushed work in the headset, with no deploy and nothing on the public internet:

1. Once: install the Android tools on the Mac, `brew install --cask android-platform-tools`.
2. Once: turn on developer mode for the headset (Meta Horizon phone app: Devices, Headset settings, Developer
   mode; Meta asks you to register as a developer the first time).
3. Plug the headset into the Mac with a USB data cable. Inside the headset, accept "Allow USB debugging".
4. On the Mac, with `npm run dev:vr` running: `npm run dev:vr:headset`.
5. In the headset's browser open `http://localhost:5173/quakes/lab`.

The script tells the headset that its own `localhost:5173` is the Mac's (`adb reverse`). The headset's browser
treats `localhost` as a secure address, so Enter VR works. Run the script again after unplugging the cable or
restarting the headset. Saved changes reload in the headset as they do on the Mac. Not yet tried on Josh's
headset (written 10 Dec 2026).

## The headset on localhost, over Wi-Fi (no developer mode)

For a headset that cannot be put in developer mode, such as a borrowed one. Nothing is installed on the headset.

1. Put the headset on the same Wi-Fi as the Mac.
2. On the Mac, with `npm run dev:vr` running, in a second terminal: `npm run dev:vr:wifi`.
3. In the headset's browser open the address it prints, like `https://192.168.1.166:5443/quakes/lab`.
4. The browser warns that the connection is not private, because the certificate is the Mac's own. Choose
   Advanced, then Proceed. It asks once.

The script (`scripts/dev-vr-wifi.mjs`) runs a small https relay on the Mac's Wi-Fi address that passes requests
to the dev server. Only devices on the same Wi-Fi can reach it, only while it runs (Ctrl+C stops it), and it
refuses every `/api/` address except the two tile endpoints the globe reads, so the dev server's database-backed
endpoints are not offered to the network. The address changes with the network; run it again and use the new one.
Checked from the Mac itself (10 Dec 2026): pages, modules and tiles come through, other `/api/` addresses are
refused. Not yet tried from a headset, so whether its browser starts VR on this certificate is unconfirmed. Guest
Wi-Fi networks that keep devices apart will block it.

## The tiled-Earth proof

A test of how every EarthAtlas site could be drawn in VR and on a dome (Josh, 10 Dec 2026): the Earth's surface
as map tiles that sharpen as you zoom, with one sample layer of three kinds. It is switched on from the address
and is under "Proof" on the test hub. It is not a finished view.

| Add to the address | What it does |
|---|---|
| `earth=tiles` | The tiled Earth: NASA Blue Marble as tiles (NASA GIBS, no key, sharp to about 600 m a pixel) |
| `earth=mapbox` | The same, painted by a hidden Mapbox map in the websites' own style (satellite with labels), to street level. `style=dark`, `light` or `streets` picks another. A test of matching the sites exactly |
| `layers=sst` | /inmotion's sea temperature, the newest day, as a color wash drawn live on the graphics card |
| `layers=tracks` | /ships' US-wide ship tracks for the newest month, the same tiles /ships uses |
| `layers=seafloor` | The shared seafloor depth and shading tiles, colored in the browser |

Combine layers with commas: `/quakes/vr?earth=tiles&layers=sst,tracks`. It works on `/quakes/vr` (screen, VR,
`view=inside`) and `/quakes/dome`. With it on, the screen globe zooms to about 25 km up and the dome to 48 times.

How it works, in `src/globe/tiles/`: each tile's layers are painted once into that tile's image when it loads, so
a frame is a few dozen textured patches however many layers are on. Tiles are chosen from where the viewer is,
nearest the middle of the view first, up to a budget (280 on a computer, 110 in a headset browser).

What to check in the headset, with **Show the frame rate** ticked on the hub:

- the frame rate standing still, while turning the world, and while new tiles are loading (the likeliest stutter)
- whether the imagery looks sharp enough, and whether the ship tracks stay readable
- whether it holds up with all three layers on

The Mapbox-painted map (`earth=mapbox`): one Mapbox map, off screen, is moved to a block of 4 by 4 tiles, and
once it has finished drawing, the tiles are cut from its picture. It counts as one Mapbox map load, like opening
a site, with no charge per tile. On the Mac a view settles in a few seconds. Open questions: whether it keeps up
in a headset (the page's animation clock stops in VR, so the viewer draws the map by hand each frame), and
Mapbox's terms for showing its map this way, which have not been checked. On the screen globe, zoom still stops
about 25 km up, because the quake markers float that high; VR and the dome go to street level.

Fine tiles (level 10 and up) are drawn as small flat patches placed relative to the eye, so the picture does not
shimmer when zoomed far in.

Known limits of the proof: no playback for sea temperature, no legend for the sample layers (their sources are on
the credit line), tracks are one month and one color, tiles are painted on the main thread, and zoom stops at
tile level 10.

## Frame rate

The budget for a Quest-class headset is a steady 72 frames a second. A headset has no console, so the viewer
can show its own frame rate:

- On the test hub, tick **Show the frame rate**, then open a view. (Or add `fps=1` to any viewer address.)
- In `/quakes/vr` and the inside view, in VR, it is the yellow line at the bottom of the left panel.
- On the dome pages it replaces the count under the date.

It reads like "72 frames a second · slowest frame 14 ms", updated once a second. At 72 frames a second a frame
is about 14 ms; a "slowest frame" well above that is a stutter. Check it standing still, then while playing,
then while turning the globe, because the dome only redraws its picture when something on it changes.

What was measured on the Mac (9 Dec 2026, draw calls per frame; fewer is cheaper):

| View | Before the step 6 pass | After |
|---|---|---|
| Globe, on screen | 3 | 3 |
| Dome preview, nothing moving | 50 | 3 |
| Dome preview, playing or turning | 50 | 36 |
| Dome preview in VR (emulator), nothing moving | not measured | 6 |
| Dome preview in VR (emulator), playing | not measured | about 23 |

These show the work per frame went down. They are not headset frame rates: those have to be read in the
headset.

## If something looks wrong

| What you see | Likely cause | What to do |
|---|---|---|
| A dark gray ball with no continents | The Earth image is still loading | Wait a few seconds; reload if it stays |
| "Could not load earthquakes from USGS" | The USGS feed did not answer | Reload the page |
| `npm run dev:vr` says the port is in use and stops | Something else holds port 5173 | Close the other program, or use the server that is already running |
| The test hub shows an old build | The dev server was started before the latest commit | Stop it and run `npm run dev:vr` again |
| A page says "No VR view for this subsite yet" | Only quakes has a layer so far | Use `/quakes/vr` |
| No **Enter VR** button | The browser reports no headset. In Chrome the emulator is off for this site | Click the IWE toolbar button on the page, let it reload, and check the test hub's WebXR line |
| "VR did not start", followed by a reason | The headset or emulator refused the session, or could not show it | Reload and press Enter VR again. If it repeats, note the reason after the message |
| On a dome page the keys do nothing | The page does not have the keyboard | Click once on the picture, then try again |
| The dome fisheye looks squashed into the lower half | Nothing is wrong: the bottom of the circle is the front of the dome | Open the dome preview to see it as an audience would |
| In the dome preview in VR, the thumbsticks do nothing | The emulator is in hand mode, or the headset is tracking hands | Switch the emulator to controllers or pick the controllers up; or use your hands (see "Bare hands") |
| A pinch does nothing | See "When a pinch does nothing" under "Bare hands" | |

## For developers

- Code: `src/globe/`. The scene (`scene/GlobeScene.js`) knows nothing about cameras or the page; each output in
  `outputs/` draws it its own way: `screen.js`, `headset.js` on the same renderer through WebXR, and `dome.js`,
  which draws the scene to a cube and resamples it to a fisheye (and, for the preview, onto a virtual dome).
- `tiles/` is the tiled-Earth proof: `TileEarth.js` (choosing, loading and drawing tiles), `proofLayers.js` (the sample layers), `mvt.js` (reading vector tiles).
- `outputs/meter.js` is the frame-rate readout (`?fps=1`) and the request for a steady 72 frames a second in a headset.
- `scene/clock.js` is the playback clock for outputs that run their own frame loop (the dome).
- A layer is a descriptor plus features (`src/globe/contract/schema.js`). Add one in `src/globe/layers/`.
- Contract test: `npm run test:globe` (no network).
- In the dev server, `window.__eaGlobe` holds the scene and the screen output for checks from the console.
  On the dome pages it is `window.__eaDome`.

## The layer catalog: /inmotion's layers in the viewer (10 Dec 2026)

`src/globe/layers/catalog.js` is the viewer's one list of layers. It reads /inmotion's own definitions
(`src/systems/layerDefs.js`), so names, sources, color ramps, legends, opacity and land masks are not restated.
Today it holds /inmotion's 13 grid layers (air temperature, precipitation, smoke, dust, PM2.5, carbon monoxide,
carbon dioxide, methane, sea temperature, waves, ocean heat anomaly, ocean acidity, bird migration) and ship tracks.

With the websites' map on (`earth=mapbox`):

- **On the page**, each layer is a row in the left panel (the shared `DatasetRow`), grouped as on /inmotion, with its
  legend and source when on.
- **In VR**, a **Layers** panel stands left of the main panel: a switch per layer, and a legend and source for each
  one that is on. Point and pull the trigger.
- The hidden Mapbox map draws them, so they show on the globe, inside the Earth and on the big curved screen alike.
- `layers=` in the address names what is on and stays current as you switch (for example `layers=waves,tracks`).

Not in the catalog yet: /inmotion's wind and current particles, storms, fire hotspots, emission sources, clouds,
rain radar, vegetation and fungi (other drawing kinds); playback for the grid layers (they show the newest field);
layer switches on the dome page (it honors `layers=` in the address).

three-globe was tested and removed the same day: its columns and hex bins only read on the outside globe, and its
heatmap cost 1.3 million triangles.

## /inmotion/vr (10 Dec 2026)

`/inmotion/vr` is the same viewer opened as a layers-first site (`GLOBE_SITES` in `src/globe/layers/index.js`):
it is called "Earth systems", opens on the websites' map with sea temperature on, and carries earthquakes as one
more dataset, off to start, as /inmotion itself does. With earthquakes off the time bar is hidden and the VR main
panel shows only North up and Leave VR. `/inmotion/dome` says "not built yet". `/inmotion` itself is untouched.
The test hub (`/quakes/lab`) leads with one link per subsite; older versions are a small list at its foot.

## Time for the layers: /inmotion's own player

The grid layers play through time with /inmotion's player, not a second one (Josh, 2026-12-10):

- `src/systems/tape.js` (`TapeField`) loads a layer's history; `src/systems/replay.js` (`ReplayController`) is the
  clock; `src/systems/tapeWarpGL.js` draws any moment; `src/systems/TransportBar.jsx` is the time bar on the page.
- `src/globe/tiles/layerPlayer.js` is the only new code: it hands the clock's frames to the drawer and puts the
  picture on the tiled Earth (`TileEarth.setOverlay`) and on the map the curved screen borrows.
- A layer opens parked at now. Play runs its window three times, then parks at now again, as on /inmotion.
- One clock drives every layer that is on; the first one switched on sets the range.
- In VR the main panel shows the date, Play, speed and Now whenever a layer is on. A or X also plays.
- With Earthquakes on, the time bar is theirs and the layers rest at now.
- Grid layers are laid over the tiles, so on the globe they sit over the map's labels (on the curved screen they
  sit under the labels, as on /inmotion).

Try: `/inmotion/vr?layers=waves`, press Play.

## Ship tracks follow /ships

The track layers are the same three /ships draws (`ShipsApp.jsx`): US-wide lines below the hand-over zoom; above
it, US-wide lines not wholly inside the Salish Sea box plus the detailed Salish Sea tracks inside it. With
tankers picked the hand-over is zoom 5, as on /ships.

## The rest of /inmotion: wind, currents, fires, storms, emission sources

All five are switches on the page's left panel and the VR Layers panel (now three switches to a row).

- **Wind, Ocean currents.** /inmotion's own particle drawer (`src/systems/windParticles.js`) with its fields, colors
  and speeds, painting a picture of the whole world that is laid over the tiles (`tiles/flowLayers.js`). Shows on the
  globe, inside the Earth and on the dome. As on /inmotion, the picture is made for the view in front of you and
  rebuilt (streaks start afresh) when you look or zoom somewhere new. The streaks are stepped at a fixed pace and
  the faint residue of a faded trail is cut, so no gray marks are left behind. On the big curved screen the same
  picture is laid over the map (`outputs/mapScreen.js`): it slides and scales with the map while you move, and is
  remade for the new view about a quarter second after you stop. Try
  `/inmotion/vr?layers=wind,currents&at=-123.2,48.3,9.6`.
- **Active fires, Storms.** One mesh of points each on the globe (`tiles/pointLayers.js`), from /inmotion's loaders,
  colors and sizes (fires keep its rule that a glow may not outgrow its cluster's footprint). On the curved screen
  they are circles on the borrowed map. No pulse, no selection, no storm wind fields or forecast cones yet.
- **Emission sources.** Climate TRACE's facilities exist only as map tiles, so the hidden map draws them: /inmotion's
  sector colors, each disc sized by the facility's yearly total (one twelfth of it; /inmotion shows the month on its
  time bar). Switching it repaints every tile.

A dev machine with an old `public/dev-data/trace/trace-index.json` and no local bake falls back to the release the
live site points at. The Wi-Fi relay now also passes `/api/trace-tiles` and `/api/storms`.

## /inmotion's picture layers

Clouds, US rain radar, vegetation loss and underground fungi are catalog kind `picture`: the hidden map adds
them the way `SystemsApp.jsx` does, from each layer's own loader (fungi through /inmotion's `FungiTilesOverlay`).
They show the newest picture only; they do not follow the time bar yet. The Wi-Fi relay passes their tile
endpoints (`/api/rain-tiles`, `/api/spun-tiles`).


## /shoreline in the viewer (15 Dec 2026)

`/shoreline/vr` (3D page and headset) and `/shoreline/dome` show the Salish Sea Explorer's own map: its layers,
pins, County aerial photos and seafloor depth, added by the website's own code (`src/globe/layers/shoreline.js`).

| To check | How |
|---|---|
| Zoom | The 3D page zooms to street level (about z19), as the website does. Enter VR opens on the curved screen. |
| Click for info | Click, trigger or pinch a pin, line or property. On the 3D page the website's own card opens. In a headset, on the globe or the curved screen, the same item shows as rows with its source. |
| Several items at one spot | "What's here" lists them. 3D page: click a row. Headset: press a row, then **Back** for the list. Dome: **N** and **P** step through the items (the preview panel's Next and Previous do the same). |
| Layers | The list is /shoreline's own panel, plus "Seafloor depth" under Base map. |
| Moving layers | Kelp and fish move on the curved screen; on the globe and the dome they are still pictures. |

## Dome keys

| Key | Does |
|---|---|
| Arrows, `+` `-`, PageUp/PageDown | Turn, zoom |
| Space, `1` `2` `4`, Home | Play, speed, back to now |
| `[` `]` | One frame earlier, later |
| `Y` | Recent or past year, where a layer keeps a year |
| `L` | Layer list |
| `N` `P` (or `.` `,`) | Next, previous item (or the items of a "What's here" list) |
| `M` | Next page of a long info tag |
| `U`, `R`, `0`, Esc | North up, auto-spin, reset, clear the tag |

## Fires at close zoom

With Active fires on, single 375 m satellite detections of the last two days show from zoom 8.3, fetched for
the part of the Earth in view (`riderLayers.js`). A click on one reads "Flames seen here". They show the newest
data only; /inmotion also plays them through time and adds GOES.
