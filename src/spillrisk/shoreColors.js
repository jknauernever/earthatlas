// The color of oil on shore: crimson, because yellow did not say "bad" (Josh 2026-12-26).
// Five steps by barrels, pale to deep on every map: 10,000+ is the darkest (Josh 2026-12-26). On dark maps the deepest stays bright enough to see.
// The two lowest steps are see-through (Josh 2026-12-26), so a trace of oil does not look like a heavy landing.
export const ASHORE = '#e01235'
export const SHADES_ON_DARK = ['rgba(242,163,168,.35)', 'rgba(242,117,127,.6)', '#f03e52', '#d90f31', '#a00020']
export const SHADES_ON_LIGHT = ['rgba(238,143,144,.4)', 'rgba(232,110,114,.65)', '#dd4a50', '#b01227', '#6e0716']

// Floating oil: rust, because orange looked cheerful. One color on the map, the icon, the bar and the charts (Josh 2026-12-27, after testing
// many others: no purple, no lines around the oil, and the seafloor colors stay as they are).
export const OIL_MAP = '#8a2f0b'
export const OIL = OIL_MAP
/** How solid a square is when few (2-3 of 10), some (4-6) or most (7+) tests had oil there. */
export const OIL_STEPS = [0.62, 0.79, 0.95]
