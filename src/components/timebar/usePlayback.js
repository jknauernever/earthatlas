/**
 * The one playback clock behind every EarthAtlas time bar (Josh 2026-11-28: playback felt choppy; fix it in the shared
 * time slider, not per site). Each site used to run its own setInterval and jump a whole step per tick. This runs on the
 * browser's animation frames instead, so time moves a little on every frame.
 *
 *   const { glide } = usePlayback({ playing, speed, rate, onAdvance })
 *
 *   rate       timeline units per real second at 1× (the site's own units: seconds, ms, hours, years)
 *   speed      the bar's 1× / 2× / 4×
 *   onAdvance  (amount) => void: move the site's time forward by `amount` units. Stop by setting playing false.
 *   step       0 (default): CONTINUOUS. onAdvance gets a small fractional amount about `fps` times a second. For data
 *              that exists at any moment (a boat between two fixes, a sliding window of events).
 *              > 0: STEPPED. onAdvance(step) fires each time a whole step is due. For data that only exists per step
 *              (an hourly model frame, a year of permits). The map then changes per step, and the bar itself still
 *              moves smoothly: pass the returned `glide` to <TimeBar glide={glide}>.
 *   fps        how often a continuous site is told to redraw (default 30). Lower it for a heavy redraw.
 *
 * Returns { glide }: ms the bar should take to slide from one step to the next (0 when continuous or paused).
 * Playback pauses while the tab is hidden (no frames are drawn) and carries on when it is shown again.
 */
import { useEffect, useRef } from 'react'

export function usePlayback({ playing, speed = 1, rate, step = 0, fps = 30, onAdvance }) {
  const live = useRef({})
  live.current = { speed, rate, step, fps, onAdvance }
  useEffect(() => {
    if (!playing) return undefined
    let raf = 0, last = performance.now(), sinceDraw = 0, owed = 0
    const frame = (now) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(250, now - last)   // a stalled tab or a long task never becomes one big jump
      last = now
      const { speed: sp, rate: r, step: st, fps: f, onAdvance: go } = live.current
      if (!(r > 0)) return
      owed += (r * sp * dt) / 1000
      sinceDraw += dt
      if (st > 0) {
        if (owed >= st) { owed -= st; go(st) }
      } else if (sinceDraw >= 1000 / f - 1) {
        const amount = owed
        owed = 0; sinceDraw = 0
        go(amount)
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [playing])
  return { glide: playing && step > 0 && rate > 0 ? (step / (rate * speed)) * 1000 : 0 }
}
