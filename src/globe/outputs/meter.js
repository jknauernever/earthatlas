/**
 * A frame-rate meter for the outputs' own frame loops. Add `?fps=1` to a viewer address and the headset panel
 * and the dome's date line show it, which is the only way to read a frame rate inside a headset.
 *
 *   const meter = createMeter()
 *   if (meter.tick(ms)) redraw()      // true once a second, when `text` has new numbers
 *
 * Nothing is allocated per frame; the text is rebuilt once a second.
 */
export const SHOW_FPS = new URLSearchParams(window.location.search).get('fps') === '1'

export function createMeter() {
  const m = {
    fps: 0, worstMs: 0, text: '', frames: 0, worst: 0, since: 0, last: 0,
    tick(ms) {
      if (!m.last) { m.last = ms; m.since = ms; return false }
      const dt = ms - m.last
      m.last = ms
      if (dt > 1000) { m.since = ms; m.frames = 0; m.worst = 0; return false }   // a pause (tab hidden, session change), not a slow frame
      m.frames++
      if (dt > m.worst) m.worst = dt
      if (ms - m.since < 1000) return false
      m.fps = Math.round((m.frames * 1000) / (ms - m.since))
      m.worstMs = Math.round(m.worst)
      m.text = `${m.fps} frames a second · slowest frame ${m.worstMs} ms`
      m.frames = 0; m.worst = 0; m.since = ms
      return true
    },
    reset() { m.last = 0; m.frames = 0; m.worst = 0 },
  }
  return m
}

/** Ask a headset for a steady 72 frames a second (the budget) where it offers a choice of rates. */
export function preferSteadyRate(session) {
  try {
    const rates = session?.supportedFrameRates
    if (rates && Array.prototype.includes.call(rates, 72)) session.updateTargetFrameRate(72).catch(() => {})
  } catch { /* the headset has one rate */ }
}
