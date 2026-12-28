/** Time since the spill in words: hours up to two days, then days and hours. */
export const elapsed = (h) => { const n = (v, u) => `${v} ${u}${v === 1 ? '' : 's'}`; return h < 48 ? n(h, 'hour') : `${n(Math.floor(h / 24), 'day')}${h % 24 ? ` ${n(h % 24, 'hour')}` : ''}` }
/** The one way the page names a moment (Josh 2026-12-27: every hour/day must match everywhere). */
export const after = (h) => `${elapsed(h)} after the spill`
