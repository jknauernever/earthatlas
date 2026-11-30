/**
 * The Friends of the San Juans logo wherever Friends is credited: map popups, cards, panel credits, reports.
 * The two-line logo ("Friends / of the San Juans") from the file Josh supplied 2026-11-30, black on a white tile,
 * without the "Protect this Place" line the earlier credit image (public/hpa/friends-logo.png) carried.
 *
 * One picture in three sizes (40 / 80 / 120 px tall). Always give an <img> both, so the browser picks the copy that
 * suits the screen and never has to shrink a big file to a few pixels:
 *   <img src={FRIENDS_LOGO} srcSet={FRIENDS_LOGO_SRCSET} …>            JSX
 *   `<img ${FRIENDS_LOGO_ATTRS} …>`                                     popup HTML strings
 * The site chip (top-left on Friends' addresses) is separate: lib/brand.js.
 */
const BASE = '/brands/friends/logo-card-'
export const FRIENDS_LOGO = `${BASE}80.png`
export const FRIENDS_LOGO_SRCSET = `${BASE}40.png 1x, ${BASE}80.png 2x, ${BASE}120.png 3x`
export const FRIENDS_LOGO_ATTRS = `src="${FRIENDS_LOGO}" srcset="${FRIENDS_LOGO_SRCSET}"`
