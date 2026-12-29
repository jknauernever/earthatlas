# The EarthAtlas time bar

**Read this before adding or changing anything that moves through time on any
subsite**: a slider, a play button, a date filter, a "last N hours" control.
There is one time control for all of earthatlas.org. Use it; do not build
another.

Code: `src/components/timebar/` (`TimeBar.jsx`, `TimeBar.module.css`,
`DateWindowBar.jsx`, `timeLabel.js`). Built 2026-11-28 with Josh, after a
session in which a one-off slider was added to a left panel and had to be
thrown away.

## The rule behind it

EarthAtlas sites reuse existing code and UI decisions as much as possible
(Josh, 2026-11-28). Before you build a control, look for the one other sites
already use: `src/components/`, `src/components/panel/`,
`src/components/timebar/`, `docs/MAP_TOOL_CONVENTIONS.md`. Build something new
only when nothing fits, and say so when you do.

For any visual redesign, show Josh options before building.

## What the bar looks like

Two rows at the bottom of the map (three when the bar is narrow):

```
( ▶ ) |◀ ▶|  Sat, Nov 28 · 7:34 – 10:34 PM PST        Show [1 h|3 h|6 h|12 h|24 h]  Speed [1×|2×|4×]  ( ● Live )
 ├────────┼────────┼────────┼────────┼────────┼────────┼──────────[▮████▮]
 Sun 22   Mon 23   Tue 24   Wed 25   Thu 26   Fri 27                  Now
```

- **Row 1, three clusters with open space between them:** play and step
  buttons · the time on screen · option groups and the Live / Now pill.
- **Row 2:** the timeline, with day marks under it.
- **Narrow bar** (under 780 px wide: phones, small windows): the option groups
  move to their own row under the timeline. This follows the bar's own width
  (a CSS container query), not the window's.

## Decisions that are settled

Do not reopen these without asking Josh.

1. **Where it sits.** Over the map, along the bottom, from the left panel's
   edge to the map controls on the right (max 1120 px). Never inside the left
   panel. Exception: a page whose map is a block inside a scrolling page
   (explore pages, `/species`) docks the same bar directly under the map
   (`docked`).
2. **The label is only the time.** A moment or a range, formatted by
   `timeLabel()`. It never names layers or data ("boats and whale reports",
   "latest position of each boat"). What is shown lives in the left panel.
3. **A date range has two handles and a band.** The amber band is the range.
   A handle on each side widens or narrows it; the band itself drags to move
   the whole range. The handles sit outside the band so they never overlap,
   however short the range. Pass `range` and `onRange`.
4. **The white date box follows what is dragged.** It shows that edge's own
   time, or the whole range when the band is dragged.
5. **Play speed is 1× / 2× / 4× everywhere.** Use `speedGroup()`. Never list a
   time interval ("10 min", "1 h per step"); what one step covers is the
   site's business.
5b. **Playback runs on the shared clock, never a site's own timer** (Josh 2026-11-28: playback felt choppy).
   `usePlayback()` (`src/components/timebar/usePlayback.js`) advances time on the browser's animation frames.
   - Data that exists at any moment (a boat between two fixes, a sliding window of events): leave `step` out. Time
     moves a little about 30 times a second and the map follows. `/whalewatch`, `/quakes`.
   - Data that only exists per step (an hourly model frame, a year of permits): pass `step`. The map changes per
     step, and the bar still slides between steps: hand the returned `glide` to `<TimeBar glide={glide}>`.
     `/spillrisk`, `/permits`.
   - Never write `setInterval` to play a time bar. `/inmotion` keeps its own replay controller, which already runs
     on animation frames.
   ```jsx
   const { glide } = usePlayback({ playing, speed, rate: 8000, onAdvance: (d) => setT((t) => t + d) })
   ```
5c. **The bar makes room for the left-hand navigation by measuring it** (Josh 2026-11-29: /inmotion's tall icon dock
   covered the play button). Every left panel and icon dock carries `data-ea-left-nav` (`MapSheet` adds it for
   panels; mark a dock yourself). The bar starts to the right of any of them that reach down to it, and takes the
   full width when they end above it. `shifted` is only the fallback for a page with no marked navigation.
6. **Quick picks are called "Show".** Not "Show last", not "Time range".
   Labels are short: `24 h`, not `24 hours`.
7. **One Live / Now pill.** It is both the status (green when showing the
   newest data) and the way back to it. No separate LIVE badge, no "back to
   start" button (drag the timeline to its left end).
8. **Three type sizes, no others:** 14 px bold for the time, 12 px for every
   control and caption, 10.5 px for the marks under the timeline. They are
   CSS variables at the top of `TimeBar.module.css`.
9. **Height stays small.** About 87 px on desktop. Josh asked for the bar to
   be shorter twice; do not add rows.
10. **Salish Sea clocks use `America/Los_Angeles`,** not `America/Vancouver`.
    British Columbia stays on daylight time all year from 2026, so in winter
    Vancouver's clock is an hour ahead of Washington's.

## How to use it

The bar is presentational: your site owns the clock and passes plain props.
All times are epoch milliseconds unless you pass your own `ticks`.

### A moment (a thumb on the timeline)

```jsx
import TimeBar, { speedGroup } from '../components/timebar/TimeBar.jsx'
import { timeLabel } from '../components/timebar/timeLabel.js'

<TimeBar shifted={panelOpen && !isMobile} timeZone="UTC"
  label={timeLabel({ at: t / 1000, timeZone: 'UTC' })}
  live={atNow} onLive={goToNow} liveLabel="Now" goLiveLabel="Go to now"
  playing={playing} onToggle={togglePlay}
  onStep={(dir, big) => step(dir, big)} stepTitle="one hour"
  min={start} max={end} step={60000} value={t} onSeek={seek}
  groups={[speedGroup(speed, setSpeed)]} />
```

### A range (two handles and a band)

```jsx
<TimeBar ...
  label={timeLabel({ at: range[1] / 1000, hours: (range[1] - range[0]) / 3.6e6, timeZone })}
  min={min} max={max} step={60000} minSpan={3.6e6}
  range={range} onRange={([a, b]) => setRange([a, b])}
  groups={[
    { caption: 'Show', value: preset, onChange: pickPreset,
      options: [{ value: '24h', label: '24 h' }, { value: 'week', label: 'Week' }] },
    speedGroup(speed, setSpeed),
  ]} />
```

### Sightings filtered by date, under a map in a page

```jsx
import DateWindowBar from '../components/timebar/DateWindowBar.jsx'

<DateWindowBar minDate="2026-11-20" maxDate="2026-11-28"
  value={{ start, end }} onChange={setRange} open />
```

`open` means it emits `null` at either end of the timeline ("all data").

### A timeline that is not dates

Pass your own `ticks` (`[{ pct, label }]`) and `formatHover`. You can also put
clickable `markers` on the timeline and a `note` line under it. Markers never block the thumb: the timeline itself shows their text and handles the click. `/spillrisk`
does this for hours since a spill and its response milestones.

### Props worth knowing

| Prop | What it does |
|---|---|
| `label`, `sub`, `status` | The time; a grey aside after it; an amber caveat that gives way first when space is short |
| `live`, `onLive`, `liveLabel`, `goLiveLabel` | The pill. Leave `onLive` out if the site has no "now" |
| `playing`, `onToggle`, `onStep(dir, big)` | Transport. Space plays, arrows step, shift-arrow is the big step |
| `min`, `max`, `step`, `value`, `onSeek` | A moment |
| `range`, `onRange`, `minSpan` | A range |
| `windowMs` | A fixed-length window ending at the thumb, drawn as a band with no handles |
| `groups` | `[{ caption, value, onChange, options: [{ value, label, title }] }]` |
| `shifted` | True when a left panel is open on desktop |
| `docked` | In the page flow under a map; no page-wide keyboard shortcuts |
| `mini` | Phone pill: play and the time only |
| `className` | Only to place the bar where a page's layout differs (`/spillrisk`) |

## Who uses it

| Site | File | Kind |
|---|---|---|
| `/inmotion` | `src/systems/TransportBar.jsx` | A moment; Speed and Range. Plays as each layer loads; pausing adds `play=0` to the link (Josh 2026-12-28) |
| `/whalewatch` | `src/whalewatch/WhaleTimeBar.jsx` | A range of whole hours within the past week; Live |
| `/spillrisk` | `src/spillrisk/SpillriskApp.jsx` | Hours 0–72, own ticks, milestone markers |
| `/quakes` | `src/quakes/QuakesApp.jsx` | A range within 30 days; Now |
| `/permits` | `src/permits/PermitsApp.jsx` (`TimeSpan`) | A range of years |
| Explore pages (`/whales`, `/sharks`, …) | `src/explore/components/TimeSlider.jsx` | `DateWindowBar`, docked |
| `/species/:id` | `src/species/SpeciesDetailPage.jsx` | `DateWindowBar`, docked, last 30 days |

`/shiptraffic` has no time bar; it uses the month picker in its panel
(`src/ships/TrackControls.jsx`).

## Lessons from building it

- **`font: inherit` on a button outranks a size set on its class.** That bug
  made the option buttons larger than the time label. Inherit `font-family`
  only.
- **Calling `preventDefault()` on `pointerdown` stops the mouse events that
  follow.** Anything that listens for hover must use pointer events.
- **A camera flight cancels an eased padding change.** To centre a map in the
  space beside the panel, set the padding at once (`map.setPadding`) if the
  page also flies the camera on load (`/quakes`). The rule itself comes from
  `/inmotion`: pad the map's left by the open panel's width.
- **Two handles on a long track fail for a short range** unless the handles
  sit outside the band. "Today" on a 30-day timeline is what broke the first
  attempt.
- **After editing a file, the first page load in the dev server can serve the
  old module.** Reload once before judging a change.
- **Check a narrow desktop window and a phone,** not only a wide one. Labels
  were cut off at 1280 px three times.

## Related site decisions made the same day

- **`/whalewatch` shows the past week and no more,** with the focus on live
  data. Its timeline ends at now. Long history belongs on `/ships`.
- **`api/ship-tracks?op=all` accepts a day in `from`** (`YYYY-MM-DD`) as well
  as a month, so a site that wants only recent tracks does not read months of
  files per ship.

## Not done yet

- Touch dragging of the handles and band is untested on a real phone.
- On a phone the time label can lose its time zone, and Speed is reached by
  swiping the options row.
- Old two-handle filter styles in the quakes, permits, explore and species
  stylesheets are unused and can be deleted.

**`dense`** (Josh 2026-12-27, /spillrisk only so far): the same bar about a third shorter. Steps and options stay in row 1 at every width; the note joins row 1 when the bar is 780 px or wider.
