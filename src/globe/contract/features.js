/**
 * Small, dataset-blind helpers the viewer applies to any layer's features (contract: ./schema.js).
 * Pure functions: no three.js, no DOM, so `npm run test:globe` covers them.
 */

/** Rules the JSON Schema cannot state. Returns a list of problems (empty when the descriptor is sound). */
export function descriptorProblems(d) {
  const out = []
  const [lo, hi] = d.value_range || []
  if (!(lo < hi)) out.push('value_range must be [low, high] with low < high')
  const ramp = d.color_ramp || []
  for (let i = 1; i < ramp.length; i++) if (!(ramp[i][0] > ramp[i - 1][0])) out.push(`color_ramp stop ${i} is not above the one before it`)
  if (ramp.length && (ramp[0][0] > lo || ramp[ramp.length - 1][0] < hi)) out.push('color_ramp does not cover value_range')
  if (d.playback && d.default_window_days > d.playback.span_days) out.push('default_window_days is longer than playback.span_days')
  if (d.playback && d.playback.trail_hours > d.playback.span_days * 24) out.push('playback.trail_hours is longer than the span')
  if (d.significant_value != null && (d.significant_value < lo || d.significant_value > hi)) out.push('significant_value is outside value_range')
  return out
}

/**
 * Keep at most `max` features. When there are more, the smallest values are left out first (a tie goes to the
 * newer item). Returns { features, dropped } with the kept features in their original order.
 */
export function capFeatures(features, max) {
  if (features.length <= max) return { features, dropped: 0 }
  const ranked = features
    .map((f, i) => ({ i, v: f.properties.value, t: Date.parse(f.properties.time) }))
    .sort((a, b) => b.v - a.v || b.t - a.t)
  const keep = new Set(ranked.slice(0, max).map((r) => r.i))
  return { features: features.filter((_, i) => keep.has(i)), dropped: features.length - max }
}

/** Features oldest first, each with its time as epoch ms in `t` (what playback walks). */
export function byTime(features) {
  return features.map((f) => ({ f, t: Date.parse(f.properties.time) })).sort((a, b) => a.t - b.t)
}

/** "#rrggbb" for a value on a descriptor's color ramp (linear between stops, clamped at the ends). */
export function rampColor(ramp, value) {
  const [r, g, b] = rampRgb(ramp, value)
  return `#${[r, g, b].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')}`
}

/** The same color as [r, g, b] in 0..1. */
export function rampRgb(ramp, value) {
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  if (value <= ramp[0][0]) return rgb(ramp[0][1])
  const last = ramp[ramp.length - 1]
  if (value >= last[0]) return rgb(last[1])
  for (let i = 0; i < ramp.length - 1; i++) {
    const [v0, c0] = ramp[i], [v1, c1] = ramp[i + 1]
    if (value >= v0 && value <= v1) {
      const t = (value - v0) / (v1 - v0), a = rgb(c0), b = rgb(c1)
      return a.map((c, k) => c + (b[k] - c) * t)
    }
  }
  return rgb(last[1])
}

/** A value with the layer's unit: "M5.8" or "12 MW". */
export function formatValue(d, value, digits = 1) {
  const n = Number(value).toFixed(digits)
  return d.unit_before ? `${d.unit}${n}` : `${n}${d.unit ? ` ${d.unit}` : ''}`
}
