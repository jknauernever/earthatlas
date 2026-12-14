# VR hand input: step 1 survey

14 Dec 2026. Step 1 of `docs/briefs/vr-hand-input-build-brief.md`. No code was changed. Written from the code on
branch `claude/vr-hand-input-8028e3` (cut from `vr-dome-outputs` at `8ef69c0`), the installed three.js source, and
documentation opened today. Nothing here was run on a headset, in the visionOS Simulator or in the Chrome emulator.

"Indirect" below means: Meta does not say it in its documentation, but Meta's own emulator source (IWER), which
models the Quest browser, behaves that way. Those points need one look on the Quest.

## 1. What in the brief will not work as written

1. **Zoom has no gesture in the brief.** The left stick is the only way to zoom inside the Earth (1× to the tiled
   maximum), to zoom the curved screen (z8.5 to z21), and to move between the three stages. The brief's gestures
   cover select, spin, and two-hand resize of the outside globe only, and it says the inside view "is not
   resized". A bare-hand visitor could reach the other stages by panel buttons but could never zoom within them,
   so "everything a controller user can" fails. Proposed: two pinches zoom in every stage (outside: resize as
   now; inside and on the curved screen: zoom), and pulling past a limit moves to the next stage exactly as the
   stick does. Plus "Zoom in" and "Zoom out" panel buttons for one-handed use. Needs Josh's decision.
2. **The dome preview has nothing to pinch.** In VR it has no panel, no rays and no select handling: it reads
   controller sticks and buttons only, and leaving is "both grips for a second". Step 2's "pinch on a panel
   button" needs a small panel built for the dome preview (Play, speeds, Now, North up, Leave VR), or the dome
   preview dropped from this brief. Needs Josh's decision.
3. **One session request cannot follow both defaults.** The brief proposes not requesting `hand-tracking` on
   Vision Pro, but on Quest it may be needed for hands to arrive at all (not confirmed either way by Meta;
   Meta's emulator requires it). Proposed: check on the Quest first with the lab input line. If hands need it,
   request it only where the browser identifies as a Quest or Pico (the test `mapScreen.js` already uses), so
   Vision Pro keeps one prompt.
4. **"Do not draw rays when no controller is present" against the Quest hover ray.** Meta's documentation has
   the page draw hands and rays itself; nothing says the Quest browser draws a ray inside a session. So on Quest
   with bare hands either we draw a ray or there is none. Proposed: a short faint ray for Quest hands (they are
   tracked all the time), no ray for Vision Pro pinches (the input exists only during the pinch), no cone tip
   for either. Needs Josh's decision.
5. **Two-hand resize cannot be tested for Vision Pro without a device.** The simulator makes a pinch from a
   mouse click, with the pointer standing in for the eyes. Apple documents no way to hold two pinches there, and
   hand tracking does not exist in the simulator. (The single-pinch limit is my reading; Apple does not state it.)
6. **Step 2's simulator checkpoint needs Xcode, which is not on this Mac.** See section 6.
7. **PlayStation VR2 Sense controllers:** no Apple or WebKit source says Safari gives them to WebXR. Treat as
   not supported.
8. **Handedness on the Vision Pro pinch:** not documented anywhere. The brief's rule (do not depend on it) is
   right; today's code depends on it in three places (section 2).
9. **Existing button reads will misfire with Quest hands (indirect).** A Quest hand reports a gamepad whose
   button 4 is the palm-pinch menu and buttons 5 to 9 are thumb micro-gestures. `headset.js` and `dome.js` read
   button 4 as A/X (play), and `dome.js` reads button 0 as next/previous quake and button 5 as auto-spin. With
   hands, a system gesture could toggle playback and every pinch in the dome would step to another quake. The
   stick and button reads must be limited to real controllers.

## 2. How headset input is wired today

### `src/globe/outputs/headset.js`

- **Slots.** `renderer.xr.getController(0)` and `(1)` only (line 133). These are target-ray spaces. No grip
  spaces (`getControllerGrip`) and no hand spaces (`getHand`) are used. Each slot gets a white ray line and a
  cone tip as children, so they show whenever that slot has a pose.
- **Listeners, per slot** (lines 142 to 159), all on the three.js controller object, none on the session:
  - `connected` / `disconnected`: store or clear `hand.source` (the `XRInputSource`). `disconnected` clears
    `grabbing` but not `byTrigger`, `wasA`, `wasStick` or `zoomHeld`.
  - `selectstart`: if handedness is not `left`, select at once (`onTrigger`). If `left`: over a panel button,
    press it; otherwise start a grab and note the time and position.
  - `selectend`: for a left-trigger grab, end it; under 350 ms and under 1.5 cm of travel counts as a tap and
    selects.
  - `squeezestart` / `squeezeend`: start and end a grab.
- **Select path.** `onTrigger(hand)` (line 362) is the one place a select lands: `aim(hand)` builds the ray from
  the slot's world position and direction, tests the three panels (`overPanel`), then presses the button by id
  (`play`, `now`, `exit`, `north`, `close`, `speed:N`, `points`, `layer:ID`), or picks a marker with
  `globeScene.pick(ray, PICK_TOLERANCE)`. `PICK_TOLERANCE` is 0.035 globe radii, about 0.6 degrees on the
  default outside globe.
- **Grab** (`moveGlobe`, line 574): one hand grabbing turns the Earth from the change in the slot's position,
  times `DRAG_GAIN` 3. Both grabbing, outside only, resizes between `RADIUS_MIN` 0.12 and `RADIUS_MAX` 0.9.
- **Sticks and buttons**, polled each frame from `hand.source.gamepad` (lines 629 to 649): `axes[2]` turns,
  `axes[3]` zooms on the left hand and tilts on the right, `buttons[4]` (A or X) plays, `buttons[3]` (stick
  press) is North up. Zoom uses the controller's own ray (`hand.origin`, `hand.dir`) as the spot to zoom on.
- **Stages.** Only `zoomStick` moves between outside, inside and the curved screen (`beginChange`,
  `beginTable`, `beginFromTable`).
- **Session request** (line 733): `immersive-vr`, optional `local-floor`, `bounded-floor`, `layers`.
- **Depends on left versus right** in: `selectstart` (line 147), zoom stick (line 636), and `mapScreen.js`
  (line 181).

### `src/globe/outputs/mapScreen.js`

No listeners of its own. `frame(dt, ms, hands)` receives the headset's two `hand` objects: `h.grabbing` drags the
map by the change in slot position (`GRAB` 0.45 m per screen-width); left `axes[3]` zooms on the pointed spot
and returns `'leave'` below z8.5; the other hand's stick slides the map. Nothing on the screen is selectable.

### `src/globe/outputs/dome.js`

No controller slots, no select or squeeze listeners, no rays, no panels. `readPads` (line 567) walks
`session.inputSources` each frame and takes the first two that have a gamepad: right stick spins and tilts, left
stick zooms, `buttons[0]` (trigger) is next (right) or previous (left) significant quake, `buttons[4]` play,
`buttons[5]` auto-spin, `buttons[3]` North up, both `buttons[1]` (grips) held one second ends the session. Same
session request as the headset output. `globeScene.pick(ray, tolerance)` exists and the mouse path uses it, so a
pinch ray can reuse it.

## 3. Controls with no hand equivalent today

"Today" assumes a pinch reaches slot 0 or 1 as a select, which is expected on both headsets but not yet seen.

| Control | Controller today | Bare hands today |
|---|---|---|
| Select a quake | Right trigger; left quick tap | Probably works if the pinch does not report `left`; tolerance too tight for gaze |
| Panel buttons: Play, 1× 2× 4×, Now, North up, Leave VR, Close | Trigger on the button | Probably works the same way; sizes untested for pinch |
| Layers switches (24) | Trigger on the switch | Probably works; each is about 14 cm by 4 cm at 1.2 m, under 2 degrees tall, with 0.8 cm gaps. Likely too small for gaze and pinch |
| Spin (drag the Earth) | Grip, or left trigger held | Only if the pinch reports `left`. Otherwise none |
| Turn and tilt | Sticks | None (pinch-drag will cover it) |
| Resize the outside globe | Two grips | None |
| Zoom inside the Earth | Left stick | None, and not in the brief |
| Zoom the curved screen | Left stick | None, and not in the brief |
| Slide the curved screen | Right stick, or grab | None (pinch-drag will cover it) |
| Move between the three stages | Left stick past a limit | None |
| North up | Stick press, or panel button | Panel button only |
| Play and pause | A or X, or panel button | Panel button only |
| Speeds, Now | Panel buttons | Panel buttons only |
| Leave VR | Panel button | Panel button only |
| Dome preview: everything (spin, tilt, zoom, next and previous quake, play, auto-spin, North up) | Sticks and buttons | None |
| Leave the dome preview | Both grips for a second | None, other than the headset's own exit (Digital Crown, Meta button) |

New things the brief asks for that do not exist in any form: the pinch mark, the first-run hint, an angular pick
tolerance (`pick` takes globe radii), and the lab page's input line.

## 4. three.js

- `package.json` asks for `three` `^0.170.0`; installed is **0.170.0** (r170).
- Read: `node_modules/three/src/renderers/webxr/WebXRManager.js` and `WebXRController.js`.
- **No special handling of `transient-pointer`.** The string does not appear anywhere in three's source or
  examples. A transient pointer is treated as any other input source.
- **Slots are filled in arrival order, and only slots the page has asked for exist.** On
  `inputsourceschange`, each added source goes to the first free slot among the controllers already created by
  `getController` / `getControllerGrip` / `getHand`. If all are taken the source is ignored (comment in source:
  "If all controllers do currently receive input we ignore new ones"). This repo creates two.
  - Vision Pro without `hand-tracking`: the first pinch lands in slot 0, a second in slot 1. Works with two slots.
  - Vision Pro with `hand-tracking`: the two hands fill slots 0 and 1 and every pinch is dropped. Four slots
    are needed (`getController(2)` and `(3)`).
  - A removed source frees its slot (`disconnected` fires, the group is hidden), so slots are reused by
    whatever arrives next: a controller, a hand or a pinch.
- **Events.** three listens on the session for `select`, `selectstart`, `selectend`, `squeeze`, `squeezestart`,
  `squeezeend`, updates that slot's pose from the event's own frame, then re-fires the event on the slot's
  objects with `data` set to the `XRInputSource`. So a pinch fires `selectstart` on its slot with a current
  pose, and `data.targetRayMode`, `data.handedness`, `data.hand` and `data.gamepad` say what it is.
- **Poses.** `getController(i)` follows `targetRaySpace`. `getControllerGrip(i)` follows `gripSpace`, but only
  when the source has no `hand`. `getHand(i)` holds the joints and fires three's own `pinchstart` / `pinchend`
  from fingertip distance (2 cm); the brief rules joint-based gestures out, so these are not to be used.
- **Consequence for drag.** On Vision Pro the target ray starts between the eyes and then moves rigidly with
  the hand, so its origin swings when the hand turns. Drag and resize should read the grip space (the pinch
  point), and picking should read the target ray. Today both read the target ray.
- Changing the three.js version is not needed.

## 5. Platform notes, checked

### Vision Pro (Safari)

Current releases are Safari 27.2 and visionOS 27; release notes from Safari 18.0 on were checked.

| Brief's note | Finding | Source |
|---|---|---|
| Default input is `transient-pointer`; no inputs until a pinch; appears, `selectstart`, follows the hand, removed on release | Confirmed. Order: input added, `inputsourceschange`, `selectstart`; on release `select`, `selectend`, then removed. On visionOS all select events come from these inputs | WebKit blog, "Introducing natural input for WebXR in Apple Vision Pro" (webkit.org/blog/15162); WWDC24 session 10066; W3C WebXR, transient input |
| Ray starts from the gaze; page never sees gaze outside a pinch; no hover | Confirmed. Ray origin starts between the eyes along the gaze, then follows hand movement, not the eyes. `gripSpace` is given at the pinching fingers. The page learns gaze only at the moment of a pinch | Same WebKit post; WWDC24 10066; W3C WebXR (`targetRaySpace`, `gripSpace`) |
| With `hand-tracking`, hands take the first two slots, pose only, no events; pinches come after | Confirmed. Hands are entries 0 and 1 and "do not trigger any events"; pinches are entries 2 and 3. WebKit names the three.js two-slot case as the one that breaks | Same WebKit post |
| `hand-tracking` adds a second consent prompt | Confirmed. First prompt: may this site start the immersive experience. Second, only if hand tracking is requested. Ask for it as optional, or a refusal rejects the session | WWDC24 10066; WebKit blog, "WebKit features in Safari 18.0" (webkit.org/blog/15865); W3C WebXR Hand Input |
| Handedness may be missing on the pinch | Could not confirm. Apple and WebKit are silent. The W3C rule for unknown handedness is `none`. One line on the lab page will show it | W3C WebXR |
| PS VR2 Sense controllers in WebXR | No source says yes. Safari 26.0 to 27.2 notes, WebKit feature posts and visionOS 26 to 27 notes mention the controllers for native apps only. Ordinary gamepads work through the Gamepad API | Safari 26.2 and 27 release notes; visionOS 27 release notes; WWDC25 session 237 |
| No WebXR AR sessions (out of scope line) | Confirmed, still VR only. Note: on visionOS 26, `isSessionSupported('immersive-ar')` wrongly returned true (WebKit bug 305459, fixed) | Apple developer forums thread 826845; bugs.webkit.org 305459 |
| On without a flag from visionOS 2 | Confirmed in substance: Safari 18.0 "added support for immersive WebXR in visionOS"; the flag is described only for visionOS 1.1. Needs HTTPS or localhost, and a tap to start | Safari 18 release notes |

### Meta Quest (Meta Quest Browser)

| Brief's note | Finding | Source |
|---|---|---|
| Hands appear as inputs; a pinch fires select events; ray from the hand | Hands as inputs with an emulated pointing ray: confirmed. Pinch is exposed as a button press on the hand's emulated gamepad: confirmed. That it fires `selectstart` / `select` / `selectend`: indirect (IWER marks pinch, button 0, as the select trigger "as Quest Browser reports it"; W3C lists a hand gesture as a primary action) | Meta, "Hand tracking" WebXR page (developers.meta.com/horizon/documentation/web/webxr-hands); IWER `XRHandInput.ts`; W3C WebXR, primary action |
| What the session must request | Not confirmed. Meta's page never mentions the feature. W3C: without `hand-tracking`, `XRInputSource.hand` is null (joints only). Indirect: IWER removes hand inputs entirely unless the session enabled `hand-tracking`. Needs a look on the Quest | W3C WebXR Hand Input; IWER `XRSession.ts` |
| Requesting it does not change controllers | No direct statement; nothing contradicts it. The feature only gates `hand`, and an optional feature cannot block a session | W3C WebXR, feature dependencies |
| Switch between controllers and hands mid-session | Confirmed as required browser behavior: `inputsourceschange` with removed and added lists. Meta does not describe it. three.js already follows it. Quest can also give one hand and one controller at once (Browser 31.4 and 34.1 notes) | W3C WebXR; Meta Browser 31.4 and 34.1 release notes |
| Pointing ray before the pinch, so hover is possible | Confirmed in principle: a hand is a lasting `tracked-pointer` input with a ray pose every frame. The page must draw the ray; Meta does not say the browser draws one | Meta hands page; W3C WebXR |
| Leave the system gesture alone | Confirmed: palm pinch is reserved on both hands. Meta is silent on whether it leaks a select. Indirect: it is gamepad button 4 with no select | Meta hands page; IWER `XRHandInput.ts` |
| Target sizes for hand rays | Meta gives no minimum size or angle. Its design pages say only that hands are less precise at a distance and need visible feedback | Meta design pages: raycasting specs, hands best practices |

Also: the Quest hand input is `tracked-pointer`, with profiles that include `generic-hand` and (W3C-required)
`generic-hand-select`, has a gamepad with no sticks, and fires no squeeze events (profiles list and squeeze are
indirect). Nothing says the Quest browser ever uses `transient-pointer`.

## 6. Test paths on this Mac

- **Xcode: not installed.** Only the Command Line Tools are here, so there is no Simulator and no visionOS
  runtime. The Mac qualifies (Apple silicon, macOS 27.2.1, 713 GB free). Xcode 27.2 is listed at 3.1 GB on the
  Mac App Store. The visionOS runtime is a separate download; Apple states no size, and Xcode shows it before
  downloading (iOS runtimes are about 7 to 8 GB, so expect the same order). Nothing was downloaded. Josh to say
  whether to install.
- **visionOS Simulator, per Apple and WebKit:** Safari there runs WebXR and a click on the window makes a
  `transient-pointer` pinch (click and hold is pinch and hold, drag is pinch and drag). Hand tracking is not
  available in it. visionOS 27 notes list a fixed bug where WebXR might not draw in the Simulator. Precision
  and comfort cannot be judged there, and Josh has no Vision Pro, so both stay unverified.
- **Immersive Web Emulator hand mode: yes, it fires select events** (from its source, not run here). The
  emulated hand is a `tracked-pointer` input with a gamepad; pinch selects. Switch with the input-mode menu in
  the emulator's top bar; pinch with the hand panel's Pinch control or the mouse buttons in play mode.
  - It only shows hands if the session asked for `hand-tracking`.
  - The Web Store build is 2.0.0 (updated 9 Jul 2026). Its engine fired `select` on press in versions before
    2.7; which engine the store build carries is not known. The tap-or-drag logic uses `selectstart` and
    `selectend`, so it should not matter.
  - It cannot imitate a Vision Pro pinch (`transient-pointer`).
  - The copy installed in Josh's Chrome could not be read from this session.
  - So: good enough for the Quest hand path (select, drag, two-hand resize, switching modes). Not a stand-in
    for Vision Pro.

## 7. Notes for step 2, if approved

- Create four slots; treat a slot by what its source is (`targetRayMode`, `hand`, sticks present), never by
  slot number or left and right.
- Hands and pinches take the existing left-trigger path (hold and move drags, quick still pinch selects), which
  already ends in `onTrigger`. Controllers keep their current branches untouched.
- Read sticks and buttons only from sources that have sticks.
- Reset all per-slot state on `disconnected`.
- First thing to learn on the Quest: do hands arrive without `hand-tracking`, and what handedness, profiles and
  buttons do they report. The lab input line (step 4) answers this, so it is worth building first.
