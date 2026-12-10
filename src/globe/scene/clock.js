/**
 * The time cursor for outputs that run their own frame loop (the dome; plan section 9). Same rule as the screen
 * view's shared playback clock: the layer's span plays in `seconds_at_1x` at 1×, speeds are 1× / 2× / 4×, an item
 * appears at its moment and fades over the layer's trail, and reaching now returns to the resting window.
 *
 * Plain object, no React, nothing allocated per tick.
 *
 *   const clock = createClock(descriptor, { loop })
 *   clock.tick(dtMs)        advance while playing; call once per frame
 *   clock.apply(scene)      hand the moment to a GlobeScene
 */
const HOUR = 3.6e6, DAY = 8.64e7
const LOOP_HOLD_MS = 6000     // with loop on: how long the resting view holds before the span plays again

export function createClock(d, { loop = false } = {}) {
  const spanMs = d.playback.span_days * DAY
  const restMs = d.default_window_days * DAY
  const trailMs = d.playback.trail_hours * HOUR
  const rate = spanMs / d.playback.seconds_at_1x           // data ms per real second at 1×
  const clock = {
    now: Date.now(), t: Date.now(), playing: false, speed: 1, loop, held: 0, spanMs, restMs, trailMs,
    get live() { return !clock.playing && clock.t >= clock.now - 1000 },
    get min() { return clock.now - spanMs },
    get windowMs() { return clock.live ? restMs : trailMs },
    get progress() { return Math.max(0, Math.min(1, (clock.t - clock.min) / spanMs)) },
    /** New data arrived at `at`: the timeline's end moves there, and so does the view if it was showing now. */
    setNow(at) { const wasLive = clock.live; clock.now = at; if (wasLive) clock.t = at },
    toggle() {
      if (!clock.playing && clock.t >= clock.now - 1000) clock.t = clock.min   // play from now starts the span over
      clock.playing = !clock.playing
      clock.held = 0
    },
    play() { if (!clock.playing) clock.toggle() },
    setSpeed(x) { clock.speed = x },
    goLive() { clock.playing = false; clock.t = clock.now; clock.held = 0 },
    tick(dtMs) {
      if (clock.playing) {
        clock.t += (rate * clock.speed * dtMs) / 1000
        if (clock.t >= clock.now) { clock.t = clock.now; clock.playing = false; clock.held = 0 }
      } else if (clock.loop && clock.live) {
        clock.held += dtMs
        if (clock.held >= LOOP_HOLD_MS) clock.toggle()
      }
    },
    apply(scene) {
      scene.setClock({ t: clock.t, windowMs: clock.windowMs, fade: clock.live ? 'age' : 'trail', pulseMs: clock.playing ? rate * clock.speed * 0.7 : 0 })
    },
  }
  return clock
}
