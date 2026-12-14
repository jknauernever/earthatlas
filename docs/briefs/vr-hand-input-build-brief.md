VR hand input: add-on build brief for Claude Code
Status: drafted 14 Dec 2026 for Josh's approval. Add-on to `docs/briefs/vr-dome-output-build-brief.md` and the step 1 plan. It changes the headset output only.

Goal
Make the headset view fully usable with bare hands, using one set of gestures that behaves the same on Apple Vision Pro and on Meta Quest. Quest controllers keep working exactly as they do now.
Today the headset controls assume Quest controllers: grip to spin, two grips to scale, thumbstick fallback, trigger to select, a controller button to toggle playback. Vision Pro has no controllers by default, so a visitor there can enter VR and look but may not be able to turn the globe. A Quest visitor who puts the controllers down is in the same position.

Approach: one gesture model built on pinch
Build the hand gestures on the standard WebXR `selectstart`, `select` and `selectend` events and the input source's pose during the pinch. Both platforms deliver a pinch this way, so one implementation covers both. Do not build custom gesture recognition from hand joints.
Gestures, identical on both headsets:
* Pinch on a marker, released without much movement: select it and open its details.
* Pinch and drag: spin the globe. The hand's movement during the pinch drives the rotation, with the same damping as the controller grab.
* Two pinches held at once: scale the globe by the change in distance between the hands, within the existing size limits.
* Pinch on a panel button: press it. Play and pause, speed, and any view switch must each have a panel button, since there is no controller button to fall back on.
These apply to every headset view: the globe in front of the viewer, the inside-the-globe view, and the dome preview. In the inside-the-globe view, pinch and drag turns the globe around the viewer.
Controller input stays as built. A controller trigger and a pinch should run through the same select path where practical, so the two cannot drift apart.

Platform notes to confirm in step 1
Confirm each of these against current documentation and the three.js version in the repo before building. They are the known differences, not a specification.
Vision Pro (Safari, visionOS 2.0 and later):
* The default input is `transient-pointer`. The session has no input sources until the wearer pinches. An input then appears, fires `selectstart`, follows the hand while the pinch is held, and disappears on release.
* The ray at the start of the pinch comes from where the wearer is looking. The page never learns where the wearer is looking outside a pinch, so nothing can highlight on gaze and no hover state exists.
* If the session requests `hand-tracking`, the two hand inputs take the first two slots and report pose only, with no events. The pinch inputs then appear further down the list. Code that listens only to controllers 0 and 1 will miss every pinch. Listen at the session level or cover all input slots.
* Requesting `hand-tracking` adds a second consent prompt. Request it only if drawing the hands is worth that. The gestures above do not need it.
* Handedness may not be reported on the pinch input. Do not depend on left versus right.
* visionOS 26 added PlayStation VR2 Sense controller support. Check whether Safari exposes them to WebXR. If it does, the existing controller path should handle them. This is a check, not a requirement.
Meta Quest (Meta Quest Browser):
* With controllers set down, the hands appear as input sources and a pinch fires the select events, with a pointing ray from the hand. Confirm what the session must request for this (`hand-tracking` as an optional feature) and that it does not change controller behavior.
* The wearer can switch between controllers and hands mid-session. The view must follow without a reload.
* Quest shows a pointing ray before the pinch, so a hover highlight is possible there. Keep it cosmetic. Nothing may depend on it, since Vision Pro cannot offer it.
* Leave the system gesture (palm toward face, pinch) alone.

Design rules
* Selection by gaze and pinch is less precise than a controller ray. Pick the nearest marker within a small angular tolerance rather than requiring an exact hit, and make panel buttons large enough to hit comfortably.
* Decide select versus drag by how far the hand moves during the pinch, with a small dead zone, so a slightly shaky selection does not spin the globe.
* Show a small mark where a pinch lands, so the wearer gets feedback when no ray is drawn.
* Do not draw controller models or rays when no controller is present.
* Add a short in-scene hint the first time a session starts without controllers: pinch to select, pinch and drag to spin, both hands to resize. It fades after the first successful gesture.
* Stay inside the existing performance budget. No per-frame allocations in the gesture code.

Test setup
* Josh has no Apple Vision Pro, so the visionOS Simulator is the only Vision Pro path for now. (Line added when the brief was saved, 14 Dec 2026.)
* Lab page (`/quakes/lab`): add a line showing which input types the browser reports once a session starts (controller, hand, transient pointer), so a tester can see what the device is giving the page.
* Mac, Vision Pro path: the visionOS Simulator in Xcode runs Safari with WebXR and simulates the pinch. Add setup steps to the guide.
* Mac, Quest path: check whether the Immersive Web Emulator's hand mode is good enough to exercise the pinch path. If it is, add it to the guide.
* Real devices: Quest 3S with controllers down for the hand path. A real Vision Pro when one is available, since precision and comfort cannot be judged in the simulator.
* Update `docs/VR_DOME_TESTING.md`: a gestures table covering controller and hand equivalents side by side, the Vision Pro permission prompts, the simulator steps, and what to do when a pinch does nothing.

Build order, with a checkpoint after each step
1. Survey and short written note. Report how headset input is wired today, which controls have no hand equivalent, the three.js version and how it surfaces `transient-pointer` and hand inputs, and the answers to the platform notes above. Stop for approval. No code in this step.
2. Pinch select and panel buttons through the shared select path. Checkpoint: every panel control and quake selection works with no controllers, in the simulator and on the Quest.
3. Pinch-drag spin and two-hand scale in all headset views, plus the pinch mark and first-run hint. Checkpoint: Josh reviews on the Quest with hands, then with controllers to confirm nothing changed.
4. Lab page input line and guide updates.

Done when
* A visitor with no controllers can do everything a controller user can: select a quake, spin, scale, play and pause, change speed, switch views.
* The same gestures do the same things on Vision Pro and Quest.
* Controller behavior on Quest is unchanged.
* Frame rate on the Quest holds at the existing budget with hands active.

Out of scope
Passthrough or mixed reality (Safari on Vision Pro does not offer WebXR AR sessions), custom gestures from hand-joint data, voice control, a native visionOS app, and any change to the screen or dome fisheye outputs.

Open
* Whether to request `hand-tracking` on Vision Pro in order to draw the wearer's hands, at the cost of a second permission prompt. Default proposed: do not request it.
* Whether a real Vision Pro is available for testing, and when.
