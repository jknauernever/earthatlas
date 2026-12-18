# Google Street View interaction spec

How the Google Street View interface behaves, as documented by Google, for use as the reference model for the Immersive Shoreline View (`src/shoreline/waterView/`). Researched 2026-12-18 from the pages listed under Sources. Facts only.

## How to read this document

Every claim carries a tag that says how well it is supported:

| Tag | Meaning |
|---|---|
| **[API]** | Google Maps JavaScript API documentation or reference (official) |
| **[HELP]** | Google Maps Help article for the consumer product (official) |
| **[BLOG]** | Official Google blog post, page read directly |
| **[EXCERPT]** | Official Google blog post whose body did not load when fetched; the wording comes from a search-result excerpt of that page and was not read in full |
| **[3P]** | Third-party source (not Google) |
| **[SILENT]** | None of the sources read documents this. The behavior can only be established by watching the product. Nothing is asserted here. |

Two products are covered and they differ:

- **(a) API panorama**: `google.maps.StreetViewPanorama` in the Maps JavaScript API, as embedded on other sites.
- **(b) Consumer app**: Street View inside google.com/maps (computer) and the Google Maps apps (Android, iPhone and iPad).

Limits of this research: pages were read through a text-extraction tool that summarizes, so text in quotation marks is a short exact quote it returned and unquoted text is a paraphrase. For the same reason, control icons, exact pixel positions, colors and animation timing were not seen. No live product session was run. Section 8 lists what still needs a live check.

---

## 1. Camera model

### 1.1 Panorama nodes and links

- A panorama is identified by a pano ID and a `LatLng` position. Setting a position makes the API pick the nearest panorama, so position can change without the caller choosing a pano ID. Pano IDs are stable only within the current browser session. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- A position search looks within a radius, default 50 meters, and can prefer the `NEAREST` panorama or the `BEST` one ("most likely to be what the user wants to see"). **[API]** [street-view-service reference](https://developers.google.com/maps/documentation/javascript/reference/street-view-service)
- Each panorama carries a list of links to adjacent panoramas. A link (`StreetViewLink`) has `heading` ("The heading of the link"), `description` ("A localized string describing the link") and `pano` (the target's ID). **[API]** [street-view-service reference](https://developers.google.com/maps/documentation/javascript/reference/street-view-service)
- `links_changed` fires when the links change and may fire asynchronously after `pano_changed`. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- Panorama data also holds `copyright` (text for the copyright control), `imageDate` ("the year and month in which the imagery in this panorama was acquired"), `location` (`latLng`, `description`, `shortDescription`, `pano`) and `tiles`. **[API]** [street-view-service reference](https://developers.google.com/maps/documentation/javascript/reference/street-view-service)
- Source imagery is equirectangular, 2:1, covering 360° horizontally and 180° vertically, cut into tiles; `tiles.centerHeading` gives the compass heading at the center of the image. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)

### 1.2 Heading and pitch

- **Heading**: rotation around the camera in degrees relative to true north, measured clockwise (90 is true east). Default 0. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- **Pitch**: "The camera pitch in degrees, relative to the street view vehicle. Ranges from 90° (directly upwards) to -90° (directly downwards)." Default 0. **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- Heading is therefore a world (compass) bearing, not a turn from the vehicle's nose; pitch is relative to the vehicle, not to gravity. **[API]** (same two pages)
- `getPhotographerPov()` returns the heading and pitch of the photographer when the panorama was taken; for road panoramas it "reveals in which direction the car was travelling". Available after `pano_changed`. **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- `pov_changed` fires when heading, pitch or zoom changes. Turning does not fire `position_changed`. **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view), [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)

### 1.3 Zoom and field of view

The API expresses zoom as a level, and each level is a fixed field of view. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)

| Zoom level | Field of view |
|---|---|
| 0 | 180° |
| 1 (default) | 90° |
| 2 | 45° |
| 3 | 22.5° |
| 4 | 11.25° |

- "A zoom of 0 gives a 180 degrees Field of View." **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- The guide says Street View "generally" provides five zoom levels and that at the default level the view shows 90° (25%) of the horizontal breadth. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- The table halves the field of view per level, which is fov = 180° / 2^zoom. The formula is read off the table; Google does not print it. Zoom is a `number`, so fractional levels are allowed by type; the documentation does not say what limits apply to fractional or out-of-table values. **[SILENT]** on hard minimum and maximum.
- Tile zoom levels are separate from control zoom levels: the control picks a field of view and tiles are chosen to match. A wider container gets the same field of view and may get higher-resolution tiles. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- Whether the stated field of view is horizontal, vertical or diagonal at a given aspect ratio: the guide ties it to "horizontal breadth". Behavior at unusual aspect ratios is **[SILENT]**.

---

## 2. On-screen controls

Position names are the API's `ControlPosition` constants. `INLINE_END_BLOCK_END` is "Equivalent to RIGHT_BOTTOM in LTR, or LEFT_BOTTOM in RTL"; `INLINE_END_BLOCK_START` is the top right in left-to-right languages. **[API]** [control reference](https://developers.google.com/maps/documentation/javascript/reference/control)

### 2.1 (a) API panorama

| Control | Option | What it is and does | Default position | Default state | Source |
|---|---|---|---|---|---|
| Pan control (compass) | `panControl`, `panControlOptions` | Rotates the panorama; appears by default as an integrated compass and pan control | `INLINE_END_BLOCK_END` (bottom right) | Appears by default | **[API]** [guide](https://developers.google.com/maps/documentation/javascript/streetview), [control reference](https://developers.google.com/maps/documentation/javascript/reference/control) |
| Zoom control | `zoomControl`, `zoomControlOptions` | Zooms within the image | `INLINE_END_BLOCK_END`; "appears by default near the bottom right" | Appears by default | **[API]** same |
| Address control | `addressControl`, `addressControlOptions` | Shows the address of the location as text and offers a link to open the location in Google Maps | "The default position is `TOP_LEFT`." | Appears by default | **[API]** [guide](https://developers.google.com/maps/documentation/javascript/streetview), [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view) |
| Fullscreen control | `fullscreenControl`, `fullscreenControlOptions` | Opens Street View in fullscreen mode | `INLINE_END_BLOCK_START` (top right) | Enabled by default on desktop and mobile; "iOS doesn't support the fullscreen feature" | **[API]** [control reference](https://developers.google.com/maps/documentation/javascript/reference/control), [controls guide](https://developers.google.com/maps/documentation/javascript/controls) (the default-on statement is written for the map's fullscreen control) |
| Motion tracking control | `motionTrackingControl`, `motionTrackingControlOptions` | Turns motion tracking on or off | `INLINE_END_BLOCK_END` (bottom right) | "Enabled by default when the device has motion data"; never appears on devices without device-orientation events | **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view), [guide](https://developers.google.com/maps/documentation/javascript/streetview) |
| Links control (ground arrows) | `linksControl` | Guide arrows on the image for traveling to adjacent panoramas | On the image (not a `ControlPosition`) | Appears by default | **[API]** [guide](https://developers.google.com/maps/documentation/javascript/streetview) |
| Close control | `enableCloseButton` | "If `true`, the close button is displayed." Fires `closeclick`; closing fires `visible_changed` | Not stated | `false` | **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view) |
| Image date control | `imageDateControl` | "The enabled/disabled state of the imagery acquisition date control." | Not stated | "Disabled by default." | **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view) |
| Road labels | `showRoadLabels` | "The display of street names on the panorama." | On the image | `true` | **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view) |
| Click-to-go | `clickToGo` | "The enabled/disabled state of click-to-go. Not applicable to custom panoramas." | The whole image | `true` | **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view) |
| Copyright text | `StreetViewPanoramaData.copyright` | "Specifies the copyright text for this panorama." | Not stated | Always | **[API]** [street-view-service reference](https://developers.google.com/maps/documentation/javascript/reference/street-view-service) |

Other API facts:

- `disableDefaultUI`: "Enables/disables all default UI. May be overridden individually." **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- `controlSize`: size in pixels of the built-in controls; must be set at creation. **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- Controls disappear when the map is smaller than 200 × 200 px; the Street View guide recommends a panorama container of at least 200 × 200 px. **[API]** [controls guide](https://developers.google.com/maps/documentation/javascript/controls), [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- Street names and labels are drawn separately from the controls so they do not overlap, and work in right-to-left and left-to-right languages. **[BLOG]** [New JavaScript Street View renderer, 2016](https://mapsplatform.google.com/resources/blog/new-javascript-street-view-renderer/)
- Google's controls sample turns off the links control, the pan control and the close button and moves the address control to `BOTTOM_CENTER`, which shows each of those is independently switchable. **[API]** [streetview-controls sample](https://developers.google.com/maps/documentation/javascript/examples/streetview-controls)

Not documented for the API panorama **[SILENT]**: what hovering a control shows (tooltips), how far one click on a pan arrow turns the view, whether the compass needle can be dragged, the look of the ground arrows, and any historical-imagery picker (the API reference has an image date control only, no date picker).

### 2.2 (b) Consumer Google Maps on a computer

All from **[HELP]** [Use Street View in Google Maps, Computer](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DDesktop) unless tagged otherwise.

| Control | Where | Behavior |
|---|---|---|
| Pegman | "At the bottom right" of the map | Click Pegman, then "Drag Pegman to a place on the map" and "Unclick to drop Pegman on a blue line, blue dot, or orange dot on the map." |
| Other ways in | Search box, place markers | "Search for a place or click a place marker on the map", then "Select the photo with a Street View icon." |
| Move target under the cursor | On the image | "Point your cursor in the direction you want to go." "Locate the X." "Click once to travel to the X." |
| Compass | "At the bottom right" | "click the compass" to face north. |
| Turn arrows | "to the left and right of the compass" | Turn the view. The amount per click is **[SILENT]**. |
| Zoom + / − | Not placed by the article | "To zoom in, click +." "To zoom out, click -." |
| "Back to Map" window (inset map) | "At the bottom left" | Shows the map; "Click the blue highlighted routes" in it to switch streets. |
| "See more dates" | Not placed by the article | Opens older imagery: "At the bottom, scroll through the thumbnail gallery to go further back in time." "Historic imagery isn't available for every place that has Street View." |
| Back | "at the top left" | "To exit Street View, at the top left, click Back." |

Additional official statements on the consumer product:

- Historical imagery at its 2014 launch: "If you see a clock icon in the upper left-hand portion of a Street View image, click on it and move the slider through time and select a thumbnail to see that same place in previous years or seasons." **[BLOG]** [Go back in time with Street View, 2014-04-23](https://blog.google/products/maps/go-back-in-time-with-street-view/). The current help article describes a "See more dates" link and a thumbnail gallery at the bottom instead (table above), so the 2014 clock-and-slider description is historical.
- In the timeline view, "Back to latest" returns to the most recent imagery. **[API]** [Historical Street View imagery (Google Earth docs)](https://developers.google.com/maps/documentation/earth/historical-street-view). This page documents Google Earth's Street View, not google.com/maps.
- Hover shape on the image ("the pancake"): "As you move your mouse around in a street view panorama, a disk or rectangle follows the cursor". **[EXCERPT]** [Even smarter Street View navigation, 2010-11-22](https://maps.googleblog.com/2010/11/even-smarter-street-view-navigation.html)
- Ground versus facade: the pancake is "shown as a circle on roads and a rectangle when following the facade of a building". It "will often show a little magnifying glass in the bottom right", in which case the action zooms the current image instead of moving. **[3P]** [TechCrunch, 2009-06-04](https://techcrunch.com/2009/06/04/introducing-the-pancake-a-less-annoying-way-to-move-through-google-street-view), describing the 2009 design.
- The 2016 renderer's desktop cues: a small "X" at the cursor shows the next camera location when moving forward, arrows show the direction of movement, and rectangles on walls show the direction the camera will point toward. **[BLOG]** [New JavaScript Street View renderer, 2016](https://mapsplatform.google.com/resources/blog/new-javascript-street-view-renderer/)

Not documented for the consumer web app **[SILENT]**: the address card's contents and position, a fullscreen button, the inset map's expand, collapse or swap behavior, where the image-date label sits, hover tooltips, and what the cursor looks like over sky.

### 2.3 (b) Consumer Google Maps on Android, iPhone and iPad

From **[HELP]** [Android](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DAndroid) and [iPhone & iPad](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DiOS). The two platforms' steps match except where noted.

| Control | Behavior |
|---|---|
| Entry | Search for a place or touch and hold to drop a pin, then tap the Street View thumbnail (360 photo icon); or tap a place marker and the thumbnail; or Layers → Street View, then tap any blue line. "Blue lines on the map indicate Street View coverage." |
| Arrows on the image | Tap the arrows to move. |
| Split-screen arrows | At the bottom right of the image. Shows a smaller map with the image. The small map can be pinched to zoom. Selecting a named point of interest on it recenters the map and loads new imagery. On Android, tapping a blue line on the small map recenters it. |
| "Tilt to look" | Under More. Turns on looking around by tilting the device. |
| "See more dates" | After entering from a blue line, tap "See more dates", then scroll the carousel at the bottom and select an image. Not available everywhere. Since 2022, also reached by tapping anywhere on the photo to see location information, then "See more dates". **[BLOG]** [Street View turns 15, 2022-05-24](https://blog.google/products/maps/street-view-15-new-features/) |
| Back | Top left exits Street View. The dates carousel closes with Close (bottom right on Android, top left on iPhone and iPad). |

The mobile help pages do not mention a compass, zoom buttons or an address card. **[SILENT]**

---

## 3. Input

### 3.1 Mouse

| Input | Behavior | Source |
|---|---|---|
| Drag | Looks around: "Drag your mouse around". Whether the picture follows the cursor or moves against it is not stated. | **[HELP]** [Computer](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DDesktop); direction **[SILENT]** |
| Move without pressing | A marker follows the cursor on the image (X or disk on the ground, rectangle on walls). | **[BLOG]** [2016 renderer](https://mapsplatform.google.com/resources/blog/new-javascript-street-view-renderer/); **[EXCERPT]** [2010 post](https://maps.googleblog.com/2010/11/even-smarter-street-view-navigation.html) |
| Single click on the image | Travels to the marked spot ("Click once to travel to the X"). API: `clickToGo`, default `true`, "Not applicable to custom panoramas". A single click replaced the original double click in November 2010. | **[HELP]** Computer; **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view); **[EXCERPT]** 2010 post |
| Click a ground arrow | Moves to the adjacent panorama the arrow points to. | **[API]** [guide](https://developers.google.com/maps/documentation/javascript/streetview) |
| Double click | API: `disableDoubleClickZoom`, "Enables/disables zoom on double click", default `true`, so double-click zoom is off by default in the API panorama. Consumer web app behavior is not documented. | **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view); consumer **[SILENT]** |
| Wheel | Zooms: "Scroll with your mouse." API: `scrollwheel`, "If `false`, disables scrollwheel zooming in Street View", default `true`. | **[HELP]** Computer; **[API]** street-view reference |
| Touchpad | "Use two-finger zoom with a touchpad." | **[HELP]** Computer |

Not documented **[SILENT]**: whether wheel zoom centers on the cursor or the view center, zoom step per wheel notch, drag inertia after release, right-click behavior, and the drag threshold that separates a click from a drag.

### 3.2 Keyboard

No current official page lists the Street View keys. What the official pages say:

| Key | Behavior | Source |
|---|---|---|
| Tab | "Tab order is left-to-right and top-to-bottom" | **[BLOG]** [2023 accessibility updates](https://mapsplatform.google.com/resources/blog/2023-accessibility-updates-maps-javascript-api/) |
| Space, Enter | "the Spacebar and the Enter activate buttons" | **[BLOG]** same |
| Esc | Closes the panorama | **[BLOG]** same |
| Left / Right arrow | Pan left / right (also A / D) | **[EXCERPT]** [Tip of the week: Shortcuts, 2008-08-21](https://maps.googleblog.com/2008/08/tip-of-week-shortcuts.html) |
| Up / Down arrow | Move forward / backward along the street | **[EXCERPT]** same |
| Page Up / Page Down | Look up / down (also W / S) | **[EXCERPT]** same |
| + / − | Zoom in / out | **[EXCERPT]** same |

- The 2008 list is 18 years old and its page body could not be read directly; treat it as unconfirmed for today's product.
- A 2008 third-party article gives the same keys and adds that A / D or left / right rotate the view 45° per press, and that the up and down arrows moved along the street only at the base zoom level and tilted the view otherwise. **[3P]** [labnol.org, 2008-04-27](https://labnol.org/internet/favorites/navigate-street-view-google-maps-tour-keyboard-shortcuts/3093)
- Google's research prototype StreetReaderAI uses left and right arrows to pan and "the up arrow or move backward with the down arrow" to take "virtual steps". That describes the prototype, not the shipping product. **[BLOG]** [StreetReaderAI, Google Research](https://research.google/blog/streetreaderai-towards-making-street-view-accessible-via-context-aware-multimodal-ai/)
- The Maps JavaScript API has a keyboard shortcuts dialog, and "keyboard handling is on by default on all devices". The dialog's Street View entries were not found on any page read. **[API]** [controls guide](https://developers.google.com/maps/documentation/javascript/controls); list **[SILENT]**

### 3.3 Touch

| Gesture | Behavior | Source |
|---|---|---|
| Swipe (one-finger drag) | Looks around: "swipe on the screen" | **[HELP]** [Android](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DAndroid), [iPhone & iPad](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DiOS) |
| Pinch | Zooms: pinch open to zoom in, pinch closed to zoom out. Supported in the API renderer since 2016. | **[HELP]** same; **[BLOG]** [2016 renderer](https://mapsplatform.google.com/resources/blog/new-javascript-street-view-renderer/) |
| Double tap | Moves: "double-tap the image in the direction you want" to go. Named "double-tap-to-go" in the API renderer. | **[HELP]** same; **[BLOG]** same |
| Tap an arrow | Moves to the adjacent panorama | **[HELP]** same |
| Tap a blue line on the map | Enters Street View there; in split screen it moves the view (Android: recenters the small map) | **[HELP]** same |
| Rotate device to landscape | "For a wider view, turn your device sideways." | **[HELP]** same |

Not documented **[SILENT]**: single tap on the image in the mobile apps before 2022 (since 2022 it shows location information, per the 15-year post), two-finger rotate, and fling inertia.

### 3.4 Device orientation (motion tracking)

- API: motion tracking lets the point of view follow the orientation of the device. `motionTracking` is "Enabled by default when the motion tracking control is present and permission is granted by a user or not required". **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- With `motionTracking: false` the control stays visible and the user can turn tracking on by tapping it. With both `motionTracking: false` and `motionTrackingControl: false` the user cannot turn it on. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- The control shows only on devices that support device-orientation events. **[API]** same
- Consumer apps: the feature is the "Tilt to look" item under More; the help pages present it as something the user turns on. **[HELP]** [Android](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DAndroid), [iPhone & iPad](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DiOS)
- How a drag combines with motion tracking while it is on is **[SILENT]**.

---

## 4. Moving between panoramas

- The 2016 renderer made the move animated: transitions "now include more animation frames", giving the sense of gliding to the next place, where the old renderer "looked like jumping from one location to another". **[BLOG]** [2016 renderer](https://mapsplatform.google.com/resources/blog/new-javascript-street-view-renderer/)
- While new imagery loads, the renderer "uses lower resolution imagery while loading" so turning stays smooth. **[BLOG]** same
- Events on a move: `pano_changed`, `position_changed`, then possibly `links_changed` asynchronously. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- For a click on a wall, the 2016 post says the rectangle shows the direction the camera will point toward, which means a facade click can change the heading. **[BLOG]** same
- Click-to-go goes to "the best panorama in that direction" rather than strictly the nearest node. **[EXCERPT]** [Introducing smart navigation in Street View, 2009-06-04](https://maps.googleblog.com/2009/06/introducing-smart-navigation-in-street.html)

Not documented **[SILENT]**: whether heading, pitch and zoom are kept across a move by a ground arrow or ground click; the transition's duration and easing; how far a single click can travel; what happens when the clicked spot has no panorama.

---

## 5. Keeping the map and the panorama in sync

- Every map has a default panorama (`map.getStreetView()`). The Pegman control is tied to it. A site can substitute its own with `map.setStreetView(panorama)`, which is also how a side-by-side map and panorama are kept in sync. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- Pegman: the map's Street View control "contains a Pegman icon which can be dragged onto the map to enable Street View" and "appears by default near the bottom right of the map". **[API]** [controls guide](https://developers.google.com/maps/documentation/javascript/controls)
- Coverage shown while dragging: clicking and holding Pegman shows blue outlines on streets that have Street View; dropping Pegman on one opens the panorama there. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- Consumer map: Pegman can be dropped "on a blue line, blue dot, or orange dot". The help article does not define the dots. **[HELP]** [Computer](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DDesktop)
- A site can show the coverage lines at any time with `StreetViewCoverageLayer` (`setMap(map)`). **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- Markers on the map are shown automatically in the map's default panorama when it is visible. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- `visible_changed` fires when Pegman is dropped on the map, when the close button is clicked, or when `setVisible()` is called. **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- Clicking the map while in Street View (consumer, computer): in the "Back to Map" window at the bottom left, "Click the blue highlighted routes" to move to another street. **[HELP]** Computer
- Mobile split screen: the small map recenters and new imagery loads when a named point of interest is selected. **[HELP]** [Android](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DAndroid)

Not documented **[SILENT]**: how Pegman or a heading cone is drawn on the map while the panorama is open and whether it turns with the view; whether the map recenters on each move; whether clicking the inset map away from a blue line exits Street View; whether the inset map can be enlarged or swapped with the panorama.

---

## 6. Accessibility

- 2023 Street View work covered "'tab' order, keyboard and screen reader interactivity, adding accessibility labels" and higher color contrast on the controls. **[BLOG]** [2023 accessibility updates](https://mapsplatform.google.com/resources/blog/2023-accessibility-updates-maps-javascript-api/)
- "Tab order is left-to-right and top-to-bottom, the Spacebar and the Enter activate buttons". **[BLOG]** same
- Focus moves to the panorama automatically when the map's default panorama opens. For a custom panorama the site calls `streetView.focus()`; "A `StreetViewPanorama` that is not visible cannot be focused", so it is paired with `visible_changed`. **[BLOG]** same; **[API]** [street-view reference](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- Esc closes the panorama. **[BLOG]** same
- When focus lands on the map or on Street View, screen readers read keyboard-shortcut instructions. **[BLOG]** same
- A link carries a localized `description` string, which is the text available for labeling a ground arrow. **[API]** [street-view-service reference](https://developers.google.com/maps/documentation/javascript/reference/street-view-service)
- The imagery itself has no text alternative: "screen readers have not been able to interpret street view imagery, and alt text is unavailable". **[BLOG]** [StreetReaderAI, Google Research](https://research.google/blog/streetreaderai-towards-making-street-view-accessible-via-context-aware-multimodal-ai/)
- The StreetReaderAI prototype speaks the heading while panning ("Now facing: North"), says whether a forward move is possible, and reports distance traveled after a move. Prototype only. **[BLOG]** same

Not documented **[SILENT]**: the exact accessible names of each control, ARIA roles, and where focus goes after the panorama closes.

---

## 7. Required attribution and branding

- Each panorama has copyright text shown in a copyright control (`StreetViewPanoramaData.copyright`; Google's custom-panorama sample uses "Imagery (c) 2010 Google"). **[API]** [street-view-service reference](https://developers.google.com/maps/documentation/javascript/reference/street-view-service), [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- The address control links out to the same place in Google Maps. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview)
- Google Maps Platform content in general: "Don't alter, hide, or obscure the attribution"; "Verify that the attribution is always visible and legible"; "Attribution should take the form of the Google Maps logo whenever possible"; where space is short the text "Google Maps" is acceptable; "Don't modify the logo in any way." **[API]** [Maps JavaScript API policies](https://developers.google.com/maps/documentation/javascript/policies)
- That policies page has no Street View-specific rule, and does not mention a "Report a problem" link. **[SILENT]**
- Street View imagery comes from Google and from public contributors; the API cannot be limited to contributor imagery, though searches can be limited to `GOOGLE` (official collections) or `OUTDOOR`. **[API]** [Street View Service guide](https://developers.google.com/maps/documentation/javascript/streetview), [street-view-service reference](https://developers.google.com/maps/documentation/javascript/reference/street-view-service)

These rules bind sites that show Google's imagery. The Immersive Shoreline View shows EarthViews imagery, not Google's.

---

## 8. Open items that need a live product check

The sources read do not settle these:

1. Drag direction (picture follows the cursor or moves against it) and whether there is inertia.
2. What is kept across a move: heading, pitch, zoom.
3. Transition duration and style.
4. Degrees turned per click of the compass's left and right arrows, and per arrow-key press today.
5. Today's key list, including whether W A S D and Page Up / Page Down still work.
6. Wheel zoom anchor (cursor or center) and step.
7. Current shapes of the hover target on ground and on facades, and the cursor over sky.
8. Inset map: size, whether it expands on hover, whether it swaps with the panorama, what a click away from a blue line does.
9. How the map shows the viewer's position and heading while the panorama is open.
10. Position and format of the image-date label and of the "See more dates" link on a computer.
11. Address card contents and position in the consumer web app.
12. Whether the consumer web app has a fullscreen button.

---

## 9. Comparison with the Immersive Shoreline View today

Files: `src/shoreline/waterView/WaterView.jsx` (JSX), `earthviews.js` (EV), `WaterView.module.css` (CSS). "Same" means the same behavior as the documented Street View behavior; "Different" means both do something but not the same thing; "Missing" means our viewer does not do it. Where Street View's behavior is **[SILENT]**, the row records what ours does and makes no verdict.

### Camera

| Street View behavior | Our viewer | Verdict | Where |
|---|---|---|---|
| Heading is a compass bearing, clockwise from true north | `look` is a compass bearing at the middle of the view; the cube is turned by `look − scene.heading − nudge` | Same | JSX:50, JSX:371, JSX:377 |
| Pitch runs −90° to +90°, default 0 | Clamped to −75° to +75°; starts at −4° | Different | JSX:51, JSX:216 |
| Pitch is relative to the vehicle | Pitch is relative to the horizon; the picture is leveled with a measured tilt first | Different | JSX:377, EV:13–15 |
| Zoom levels 0–4 = field of view 180° to 11.25°; default 90° | Continuous horizontal field of view 28° to 110°; starts at 95° | Different | JSX:40, JSX:52, JSX:116 |
| Nodes carry a list of links, each with a heading and a description | Scenes are an ordered list per stretch; the only links are the next and previous scene in the same stretch | Different | JSX:114, JSX:338–346, EV:47–66 |
| Photographer heading available per panorama | Heading per scene from the sun's position, falling back to the track bearing | Same | EV:55–64 |
| Initial heading default 0 (north) | First view turns toward the nearest shoreline shape | Different | JSX:88–99 |

### Controls

| Street View behavior | Our viewer | Verdict | Where |
|---|---|---|---|
| Zoom + / − at the bottom right | + / − stack at the bottom right; buttons disable at the limits; step ×1.3 | Same | JSX:452–455, CSS:51–56 |
| Compass at the bottom right; click it to face north | Compass needle at the bottom right; click faces north and also resets pitch to −4° | Same, plus the pitch reset | JSX:458–462, CSS:57–59 |
| Arrows to the left and right of the compass turn the view (amount **[SILENT]**) | Arrows left and right of the needle turn by one quarter of the current field of view | Same layout; step not comparable | JSX:115, JSX:457, JSX:463 |
| Ground arrows to adjacent panoramas, on by default | Two chevrons near the bottom center pointing at the next and previous scene, turning with the view; hover turns them light blue and shows a text tip with distance | Same idea; ours covers only next and previous | JSX:338–346, JSX:437–443, CSS:66–67 |
| Street names drawn on the image (`showRoadLabels`) | No place or stretch name on the image; shoreline data labels are drawn instead | Missing | JSX:399–405 |
| Click-to-go on the image, on by default | A click on open water goes to the scene in the stretch nearest the clicked spot, within 250 m | Same | JSX:230–232, JSX:348–358 |
| Hover target follows the cursor: X or disk on the ground | Ellipse on the water under the cursor with a chevron when a scene is reachable, dimmed when none is; sized by distance | Same | JSX:219–220, JSX:431–436 |
| Hover target becomes a rectangle on walls; a wall click turns the camera toward it | No target on land or above the horizon; `groundAt` returns nothing above the waterline | Missing | EV:264–271, JSX:348–350 |
| Address control at the top left: address text plus a link to open the place in Google Maps | Card at the top left: title, compass direction and degrees, imagery credit linking to the scene on EarthViews, stretch picker, previous / next, scene count, close | Different | JSX:468–481, CSS:9–10 |
| Close: API close button (off by default); consumer "Back" at the top left | ✕ button in the top-left card | Same | JSX:480 |
| Fullscreen control at the top right | None | Missing | — |
| Motion tracking control at the bottom right on devices with motion data | None | Missing | — |
| Image date control (API, off by default; year and month) | "Photo taken" label at the top center with year, month and day; always shown; not clickable | Different | JSX:372, JSX:505–507, CSS:73–76 |
| Historical imagery: "See more dates" opens a thumbnail gallery at the bottom; "Back to latest" | None | Missing | — |
| "Back to Map" window at the bottom left | Map window at the bottom left, 300 × 210 px, white border; the page's own map shows through a cut-out | Same position | JSX:43, JSX:175–184, JSX:508, CSS:5–7 |
| Inset map expand / swap (**[SILENT]**) | Fixed size; no expand, swap or click-to-exit | No verdict | JSX:43, CSS:5 |
| Controls hide below 200 × 200 px | No size rule | Missing | — |
| Not in Street View | Layer checkboxes, "Data to N m" range, and test tools in a bottom bar | Ours only | JSX:482–504 |

### Input

| Street View behavior | Our viewer | Verdict | Where |
|---|---|---|---|
| Drag looks around (direction **[SILENT]**) | Drag turns and tilts; the picture follows the pointer; 4 px threshold separates a click from a drag; no inertia | No verdict on direction | JSX:212–216 |
| Wheel zooms, on by default | Wheel zooms the photo by ×1.08 per event, about the view center; the map underneath does not zoom; over the details card it scrolls the card | Same | JSX:243–255 |
| Touchpad two-finger zoom | Handled only as wheel events | Same where the browser sends wheel events | JSX:247–252 |
| Double-click zoom exists in the API, off by default | No double-click handling | Same as the API default | — |
| Left / Right arrows pan **[EXCERPT]** | Left / Right turn by one quarter of the field of view | Same | JSX:122 |
| Up / Down arrows move forward / back **[EXCERPT]** | Up = next scene, Down = previous scene along the track, whatever direction the view faces | Different (ours follows track order, not the view direction) | JSX:118, JSX:122 |
| + / − zoom **[EXCERPT]** | + , = and − zoom | Same | JSX:122 |
| A / D pan, W / S and Page Up / Page Down look up / down **[EXCERPT]** | None | Missing | JSX:122 |
| Esc closes the panorama | Esc closes an open card first, then the viewer | Same | JSX:123 |
| Keys act when the panorama has focus | Keys are heard on `window` whenever the viewer is open, except in form fields | Different | JSX:119–128 |
| Touch swipe looks around | One-pointer drag via pointer events; `touch-action: none` on the stage | Same | JSX:375–376, CSS:21 |
| Pinch zooms | No two-pointer handling (one drag record) | Missing | JSX:68, JSX:212 |
| Double tap moves in that direction | No double-tap handling; a single tap on open water moves | Different | JSX:224–233 |
| Tap an arrow to move | Tap a chevron to step | Same | JSX:225 |
| Landscape gives a wider view | Field of view is horizontal and fixed, so a wider stage shows the same horizontal angle | Different | JSX:211, JSX:257 |
| Device orientation ("Tilt to look", motion tracking) | None | Missing | — |

### Moving between views

| Street View behavior | Our viewer | Verdict | Where |
|---|---|---|---|
| Animated glide between panoramas | The cube's tiles are replaced at once; no animation | Different | JSX:31–38, JSX:378 |
| Lower-resolution imagery first while loading | 1024 px faces first; 1834 px faces added after 700 ms on the scene | Same | JSX:34–35, JSX:103, EV:32 |
| Heading, pitch, zoom kept across a move (**[SILENT]**) | Compass direction, pitch and zoom all carry over | No verdict | JSX:113, JSX:334–336 |
| A wall click can change the heading | Never changes heading on a move | Missing | JSX:230–232 |
| Click-to-go picks "the best panorama in that direction" | Picks the scene nearest the clicked spot, only if nearer to the spot than 0.8 × the spot's distance from the camera | Different rule | JSX:352–356 |
| Moves follow links in any direction | Moves stay inside one stretch; the stretch picker in the header jumps between stretches | Different | JSX:114, JSX:473–476 |

### Map sync

| Street View behavior | Our viewer | Verdict | Where |
|---|---|---|---|
| Pegman dragged from the bottom right of the map to enter | No Pegman; opened by `?wv=<sceneid>` | Missing | JSX:2 |
| Blue lines show coverage on the map | White track line and white dots for every scene | Same idea, different color | JSX:135–148 |
| Click a blue route in the inset map to move there | Click a track dot (in the inset or anywhere on the map) to open that scene; pointer cursor on hover | Same | JSX:150–153 |
| Position and heading marker on the map (**[SILENT]**) | Blue dot at the scene plus a 90 m view cone as wide as the field of view, updated on every turn and zoom | No verdict | JSX:164–174 |
| Map recenters on a move (**[SILENT]**) | Map eases to the scene (350 ms), padded so the scene sits in the middle of the inset window; zooms to 16 if below 15 | No verdict | JSX:177–183 |
| Markers on the map also appear in the panorama | Shoreline layers, structure pins and parcel tags from the map's data are drawn into the photo | Same | JSX:82–84, JSX:386–430 |
| `visible_changed` on open and close | `onScene` on each scene change, `onClose` on close; map layers and padding are removed on close | Same | JSX:101, JSX:158–163, JSX:184 |

### Accessibility

| Street View behavior | Our viewer | Verdict | Where |
|---|---|---|---|
| Focus moves to the panorama when it opens | No focus is set on open | Missing | — |
| Tab order left-to-right, top-to-bottom | DOM order: zoom and compass (bottom right), then the header (top left), then the bottom bar | Different | JSX:451–504 |
| Space and Enter activate buttons | All controls are native `<button>`, `<select>` and `<input>` | Same | JSX:453–494 |
| Controls have accessibility labels | Zoom, turn, face north, previous, next, close, stretch picker and range buttons have `aria-label` | Same | JSX:447, JSX:453–463, JSX:473–486 |
| Ground arrows reachable by keyboard (arrow keys) and labeled by the link's description | Chevrons and click-to-go are pointer-only SVG; the same steps exist as arrow keys and as the header's previous / next buttons | Different | JSX:437–443, JSX:477–479 |
| Keyboard-shortcut instructions read by screen readers on focus | Shortcut hints only in `title` text on zoom and turn buttons | Missing | JSX:453–463 |
| Imagery has no text alternative | Tiles are `alt=""`; the stage has no role or label | Same | JSX:25, JSX:375 |
| Not in Street View (prototype only): heading spoken while panning | Heading shown as text ("looking NE (45°)"), not in a live region | Not applicable | JSX:470 |
| Shapes, pins and tags on the image | Pointer-only; not focusable | Missing (ours only) | JSX:387–430 |

### Attribution

| Street View behavior | Our viewer | Verdict | Where |
|---|---|---|---|
| Copyright text for the imagery always shown | "Imagery: EarthViews Conservation Society and Washington Department of Ecology (scene N)" in the header, linked to the scene on EarthViews | Same | JSX:471, EV:24–25, EV:35 |
| Link to open the same place in the provider's own product | The credit link opens the scene in EarthViews' viewer | Same | JSX:471, EV:35 |

### Gap list (Missing and Different rows only)

Missing:

1. Hover target and click behavior on land or facades (ours works on water only).
2. Fullscreen control.
3. Motion tracking (device orientation) and its control.
4. Historical imagery picker.
5. Pinch zoom on touch.
6. A / D, W / S and Page Up / Page Down keys (per the 2008 list).
7. Pegman-style entry from the map.
8. Focus set on the viewer when it opens; screen-reader shortcut instructions.
9. Place or stretch name drawn on the image.
10. Hiding controls on very small containers.
11. Keyboard access to shapes, pins and parcel tags on the image.

Different:

1. Pitch range (±75° versus ±90°) and reference (horizon versus vehicle).
2. Field of view range (28°–110° continuous versus 180°–11.25° in levels) and starting value (95° versus 90°).
3. Links: only next and previous in one stretch, versus any number of headed links per node.
4. Up / Down arrow keys follow track order, not the direction the view faces.
5. Keys are captured on `window` rather than when the viewer has focus.
6. Double tap does nothing; a single tap moves.
7. No animated transition between scenes.
8. Click-to-go target rule (nearest scene to the spot versus "best panorama in that direction").
9. Top-left card contents (title, heading, credit, stretch picker, stepper) versus address plus Google Maps link.
10. Date label always on, top center, with day precision, versus an optional year-and-month control.
11. Tab order starts at the bottom-right controls.
12. Landscape does not widen the horizontal view.
13. First view faces the nearest shoreline rather than a fixed default.

---

## Sources

Official, read directly:

- [Street View Service guide (Maps JavaScript API)](https://developers.google.com/maps/documentation/javascript/streetview)
- [Street View reference: StreetViewPanorama, options, POV, coverage layer](https://developers.google.com/maps/documentation/javascript/reference/street-view)
- [Street View Service reference: links, location, panorama data, sources, status](https://developers.google.com/maps/documentation/javascript/reference/street-view-service)
- [Controls reference: control options and default positions](https://developers.google.com/maps/documentation/javascript/reference/control)
- [Controls guide](https://developers.google.com/maps/documentation/javascript/controls)
- [Street View Controls sample](https://developers.google.com/maps/documentation/javascript/examples/streetview-controls)
- [Maps JavaScript API policies (attribution)](https://developers.google.com/maps/documentation/javascript/policies)
- [Use Street View in Google Maps: Computer](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DDesktop), [Android](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DAndroid), [iPhone & iPad](https://support.google.com/maps/answer/3093484?hl=en&co=GENIE.Platform%3DiOS)
- [New JavaScript Street View renderer (2016-08-18)](https://mapsplatform.google.com/resources/blog/new-javascript-street-view-renderer/)
- [2023 accessibility updates, Maps JavaScript API](https://mapsplatform.google.com/resources/blog/2023-accessibility-updates-maps-javascript-api/)
- [StreetReaderAI (Google Research)](https://research.google/blog/streetreaderai-towards-making-street-view-accessible-via-context-aware-multimodal-ai/)
- [Go back in time with Street View (2014-04-23)](https://blog.google/products/maps/go-back-in-time-with-street-view/)
- [Street View turns 15 (2022-05-24)](https://blog.google/products/maps/street-view-15-new-features/)
- [Historical Street View imagery (Google Earth docs)](https://developers.google.com/maps/documentation/earth/historical-street-view)

Official, body did not load; wording taken from search excerpts only:

- [Tip of the week: Shortcuts (2008-08-21)](https://maps.googleblog.com/2008/08/tip-of-week-shortcuts.html)
- [Introducing smart navigation in Street View: double-click to go (2009-06-04)](https://maps.googleblog.com/2009/06/introducing-smart-navigation-in-street.html)
- [Even smarter Street View navigation: single click to go (2010-11-22)](https://maps.googleblog.com/2010/11/even-smarter-street-view-navigation.html)

Third party:

- [TechCrunch, "Introducing The Pancake" (2009-06-04)](https://techcrunch.com/2009/06/04/introducing-the-pancake-a-less-annoying-way-to-move-through-google-street-view)
- [labnol.org, Street View keyboard shortcuts (2008-04-27)](https://labnol.org/internet/favorites/navigate-street-view-google-maps-tour-keyboard-shortcuts/3093)

Not found: `https://developers.google.com/maps/documentation/javascript/accessibility` returned 404.
