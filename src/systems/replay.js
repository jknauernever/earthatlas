/**
 * ReplayController — drives a TapeField through time and tells the overlay
 * to redraw. Plain class (no React) so the rAF loop never re-renders the
 * app; the TransportBar subscribes and keeps its own small state.
 *
 * A replay-capable layer PLAYS AS SOON AS IT LOADS (Josh 2026-12-28; from
 * 2026-09-28 until then it opened parked at Now). Play runs the window
 * (MAX_PASSES times, then parks at Now); the bar exists to play / pause /
 * scrub / step / jump to now. `wants` is the viewer's own choice, play or
 * pause: a replay that finished its passes still "wants" play. The page keeps
 * it in the URL (`play=0` when paused), so a shared link opens the same way.
 */

import { runWhileAwake, noteActivity } from './activity.js'

const HOLD_AT_END_MS = 2500
const FRAMES_PER_SEC = 2 // playback: two tape frames per second, whatever the cadence

let playSpeed = 1   // the time bar's 1× / 2× / 4×, shared by every controller

export class ReplayController {
  /**
   * Pace and window follow the tape's cadence: 2 frames/s (3-hourly → 6 h/s,
   * daily → 2 d/s); default window 7 days for 3-hourly tapes, 31 for daily.
   * opts: { rateHoursPerSec, windowDays } override both.
   */
  constructor(tape, opts = {}) {
    this.tape = tape
    this.overlay = null
    const stepMs = tape.step_ms || 3 * 3.6e6
    this.daily = stepMs >= 23 * 3.6e6
    this.weekly = stepMs >= 6 * 8.64e7
    this.hourly = stepMs <= 1.5 * 3.6e6
    // Hourly tapes carry 8× the frames: play faster and default to a week
    // so a view stays ~17 MB / ~40 s.
    this.rate = opts.rateHoursPerSec ?? (stepMs / 3.6e6) * (this.hourly ? 2 * FRAMES_PER_SEC : FRAMES_PER_SEC)
    this.windowDays = opts.windowDays ?? (this.weekly ? 371 : this.daily ? 31 : this.hourly ? 7 : 14)
    // Every animation plays its window MAX_PASSES times, then parks at "now"
    // (paused) — an endless loop kept re-telling the story to someone who has
    // seen it, and made "now" a moment you could never rest on. Play resets
    // the count, so the button always buys three fresh passes.
    this.fineStepMs = null
    this.passes = 0
    this.maxPasses = opts.maxPasses ?? 3
    this.playing = false
    this.wants = false
    this.buffering = false
    this.holding = false
    this.endExtension = null
    this.t = this.tape.end_ms
    this._listeners = new Set()
    this._followers = new Set()
    this._raf = 0
    this._last = 0
    this._holdUntil = 0
    this._destroyed = false
    this.tape.setTime(this.t)
    this.tape.prefetch(this.t, 4)
    this._loop = this._loop.bind(this)
    this._stopLoop = runWhileAwake(this._loop)
    if (import.meta.env.DEV) window.__rc = this // dev-only QA handle

  }

  get start_ms() { return this.tape.start_ms }
  // A sharper layer on screen whose archive runs past the tape (US radar,
  // newer than the last GSMaP frame) extends the bar to its newest frame;
  // the tape holds its last frame over that stretch.
  get end_ms() { return Math.max(this.tape.end_ms, this.endExtension || 0) }
  // First archive frame inside the window, so the loop starts ON a frame.
  get windowStart() {
    const lo = this.tape.end_ms - this.windowDays * 8.64e7
    const f = this.tape.frames.find((fr) => fr.valid_ms >= lo)
    return f ? f.valid_ms : this.tape.start_ms
  }
  get atLive() { return this.t >= this.end_ms - 1 }
  get stepMs() { return this.tape.step_ms || 3 * 3.6e6 }
  get tapeDays() { return (this.tape.end_ms - this.tape.start_ms) / 8.64e7 }
  /** Window choices worth offering: only when the tape has ≥2× the frames of the shorter window. */
  get windowOptions() {
    if (this.weekly) return []
    if (this.daily) {
      // Same 7 / 14 / month ladder the 3-hourly layers get, trimmed to the
      // history this tape actually holds (the fire rollup keeps ~25 days) —
      // a lone option used to render as no selector at all, so the daily
      // fire slider looked like a different, poorer control.
      if (this.tapeDays <= 8) return []
      const opts = [7, 14, 31].filter((d) => d < this.tapeDays)
      const all = Math.round(this.tapeDays)
      if (all > opts[opts.length - 1]) opts.push(all)
      return opts
    }
    if (this.tapeDays <= 8) return []
    const per7 = Math.round((7 * 8.64e7) / this.stepMs)
    return this.tape.frames.length >= 2 * per7 ? [7, 14, 31] : []
  }

  /** Layers drawn at this clock's moment beside its own (wetMix.js): { prefetch(t, n), ready(t), apply(t), note(t) }. */
  addFollower(f) { this._followers.add(f); return () => this._followers.delete(f) }
  get note() { return [...this._followers].map((f) => f.note(this.t)).filter(Boolean).join(' · ') }
  attach(overlay) { this.overlay = overlay; this._apply() }
  subscribe(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn) }
  // Play speed (1× / 2× / 4×, the time bar's Speed group): one setting for every replay, kept as layers change.
  get speed() { return playSpeed }
  setSpeed(x) { playSpeed = x; this._emit() }
  _emit() { for (const fn of this._listeners) fn(this) }

  _apply() {
    this.tape.setTime(this.t)
    if (this.t <= this.tape.end_ms) this.t = this.tape.t // past the tape: the extension owns t
    this.overlay?.tick()
    for (const f of this._followers) f.apply(this.t)
  }

  /** Extend (or stop extending) the bar past the tape; parked at Now stays at Now. */
  setEndExtension(ms) {
    const next = ms && ms > this.tape.end_ms ? ms : null
    if (next === (this.endExtension || null)) return
    const wasLive = this.atLive
    this.endExtension = next
    if (wasLive || this.t > this.end_ms) this.t = this.end_ms
    this._apply(); this._emit()
  }

  play() { this._waitFrom = 0; if (this.atLive) { this.t = this.windowStart; this.passes = 0 } this.playing = true; this.wants = true; this.holding = false; this._holdUntil = 0; this._apply(); this._emit() }
  pause() { this.playing = false; this.wants = false; this._emit() }
  /** Carry a replay across a rebuild (a data refresh): position, motion and the viewer's choice. */
  snapshot() { return { t: this.t, playing: this.playing, wants: this.wants } }
  restore({ t, playing, wants }) { this.seek(t); if (playing) this.play(); this.wants = wants; this._emit() }
  toggle() { this.playing ? this.pause() : this.play() }
  seek(t) { this.t = Math.max(this.start_ms, Math.min(this.end_ms, t)); this.holding = false; this._holdUntil = 0; this._prefetch(this.t, 3); this._apply(); this._emit() }
  // fineStepMs: a sharper layer on screen with a finer archive (US radar,
  // 10-min frames) — step by ITS frames, snapped to its grid.
  stepFrames(n) {
    this.pause()
    if (this.daily) return this._stepSnap(n)
    const f = this.fineStepMs
    if (f && f < this.stepMs) return this.seek(Math.min(this.end_ms, (Math.round(this.t / f) + n) * f))
    this.seek(this.t + n * this.stepMs)
  }
  // Daily tapes: a day IS a frame — snap to the adjacent frame stamp (12:00Z)
  // rather than jumping 24 h from wherever t sits between two frames.
  stepDays(n) { this.pause(); this.daily ? this._stepSnap(n) : this.seek(this.t + n * 8.64e7) } // manual steps hold the frame
  _stepSnap(n) {
    const fr = this.tape.frames
    const { i, j, mix } = this.tape.locate(this.t)
    let k = n > 0 ? (mix > 0 ? j : i + 1) : (mix > 0 ? i : i - 1)
    k = Math.max(0, Math.min(fr.length - 1, k))
    this.seek(fr[k].valid_ms)
  }
  toStart() { this.seek(this.windowStart) }
  toLive() { this.pause(); this.seek(this.end_ms) }
  setWindowDays(d) { this.windowDays = d; if (this.t < this.windowStart) this.seek(this.windowStart); else this._emit() }

  _prefetch(t, n) { this.tape.prefetch(t, n); for (const f of this._followers) f.prefetch(t, n) }
  // A follower's frame that won't come holds the clock for 5 seconds at most, then the replay goes on without it.
  _ready(t, now) {
    if (!this.tape.ready(t)) return false
    if ([...this._followers].every((f) => f.ready(t))) { this._waitFrom = 0; return true }
    this._waitFrom ||= now
    return now - this._waitFrom > 5000
  }

  _loop(now) {
    if (this._destroyed) return
    const dt = this._last ? Math.min(100, now - this._last) : 16
    this._last = now
    if (!this.playing || document.hidden) return
    if (now < this._holdUntil) return
    if (this.holding) {
      // Hold over: restart the loop from the window start.
      this.holding = false
      this.t = this.windowStart
      this._prefetch(this.t, 4)
      this._apply(); this._emit()
      return
    }
    const next = this.t + (dt / 1000) * this.rate * playSpeed * 3.6e6
    // Don't advance into frames that aren't decoded yet — buffer instead.
    this._prefetch(next, 5)
    if (!this._ready(Math.min(next, this.end_ms), now)) {
      if (!this.buffering) { this.buffering = true; this._emit() }
      return
    }
    if (this.buffering) { this.buffering = false }
    if (next >= this.end_ms) {
      this.t = this.end_ms
      this.passes += 1
      if (this.passes >= this.maxPasses) {
        // Third landing: park at "now", paused. Never via `holding` — a
        // subscriber that sees holding while we emit re-enters the loop.
        this.holding = false
        this._holdUntil = 0
        this.playing = false
        this._apply(); this._emit()
        return
      }
      // Land on "now", hold there, then (next tick after the hold) loop.
      this.holding = true
      this._holdUntil = now + HOLD_AT_END_MS
      this._apply(); this._emit()
      return
    }
    this.t = next
    noteActivity() // a replay still playing its passes keeps the page awake
    this._apply()
    this._emit()
  }

  destroy() {
    this._destroyed = true
    this._stopLoop()
    this._listeners.clear()
  }
}
