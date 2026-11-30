/**
 * White-label brands: the same EarthAtlas site under a partner's name and logo, picked by hostname.
 * Content is identical on every host; only the upper-left chip (components/SiteBrand.jsx) and the
 * panel footer ("Powered by EarthAtlas", components/PoweredBy.jsx) change.
 *
 * Brand = {
 *   id        short key, also the ?brand= dev override
 *   hosts     hostnames that show this brand (each also needs adding as a domain in Vercel + DNS)
 *   title     the site's word title, shown above the tool's name
 *   chip      'dark'  — partner logo in white on the standard dark chip
 *             'light' — partner logo in its own colors on a white chip
 *   logo      { dark, light } — image for each chip style (white-on-transparent / original colors)
 *   logoSet   optional { dark, light } — path prefix of pre-sized copies `<prefix>40.png`, `80.png`, `120.png` (the chip
 *             logo is 40 px tall: one file each for 1×, 2× and 3× screens, so the browser never rescales the logo)
 *   logoAlt   organization name, for the logo's alt text
 *   href      the organization's own website (the logo links there)
 *   accent    tool-name color on the light chip (tool badge colors are tuned for the dark chip)
 *   mapboxToken  public Mapbox token for this brand's hosts, so its map loads can be billed to the partner
 *             (lib/mapboxToken.js); made by scripts/brand/new-partner.mjs. null → EarthAtlas's own token
 *   shareImage  link-preview picture (1200×630) used in place of the EarthAtlas-logo default one
 *   home      the partner host's "/" (vercel.json redirects it; main.jsx also sends it there)
 *   wordmark  the organization's name as set in type on its stories (src/stories): { lead, tail } — tail in italic
 * }
 *
 * On localhost, ?brand=<id> previews a brand (kept for the tab via sessionStorage); ?brand= clears it.
 */
export const BRANDS = [
  {
    id: 'friends',
    hosts: ['sanjuans.earthatlas.org', 'explore.sanjuans.org'],
    title: 'Salish Sea Explorer',
    chip: 'dark',
    // The file Josh supplied 2026-11-30 (1788×1059, white on transparent), with its "Protect this Place" line cut off:
    // 1351×472. `logo` is that full-size picture (recorded clips, anything large). `logoSet` is the same picture
    // resized ahead of time to the chip's exact heights, 40 / 80 / 120 px for 1× / 2× / 3× screens (SiteBrand): a
    // browser shrinking the big file to the chip's height on the fly made the small "of the San Juans" line soft.
    logo: { dark: '/brands/friends/logo-white-full.png', light: '/brands/friends/logo-black-full.png' },
    // The 40 px copy (standard-resolution screens) has its partly lit edge pixels made more solid (alpha ^ 0.55): at
    // 114×40 pixels the second line's strokes are thinner than a pixel and read faint (Josh chose this 2026-11-30).
    // The 80 and 120 px copies and the full-size file are the artwork untouched.
    logoSet: { dark: '/brands/friends/logo-white-', light: '/brands/friends/logo-black-' },
    logoAlt: 'Friends of the San Juans',
    href: 'https://sanjuans.org',
    accent: '#0e7490',
    mapboxToken: 'pk.eyJ1Ijoia25hdWVybmV2ZXIiLCJhIjoiY213MGJuYWF0MDA0dzJ5b3F3dGZ6bTcwNCJ9.eQ3ZXRnEoTztmVPb4WUE2g',
    shareImage: '/brands/friends/share.jpg',
    // Decision 2 (docs/SHORELINE_PORT_PLAN.md): sanjuans.earthatlas.org/ opens the Shoreline Explorer
    home: '/shoreline',
    wordmark: { lead: 'Friends', tail: 'of the San Juans' },
  },
]

const DEV_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/
const KEY = 'ea-brand'

function resolve() {
  if (typeof window === 'undefined') return null
  const host = window.location.hostname
  const byHost = BRANDS.find((b) => b.hosts.includes(host))
  if (byHost || !DEV_HOST.test(host)) return byHost || null
  let id = null
  try {
    const q = new URLSearchParams(window.location.search)
    if (q.has('brand')) {
      id = q.get('brand') || null
      if (id) sessionStorage.setItem(KEY, id); else sessionStorage.removeItem(KEY)
    } else id = sessionStorage.getItem(KEY)
  } catch { /* storage blocked: query param only */ }
  return BRANDS.find((b) => b.id === id) || null
}

/** The brand for this page load, or null on EarthAtlas's own hosts. */
export const brand = resolve()

/** True on a partner's real hostname (not a ?brand= preview on localhost). */
export const onBrandHost = typeof window !== 'undefined' && BRANDS.some((b) => b.hosts.includes(window.location.hostname))

/** "… · EarthAtlas" → "… · <partner title>" — for tab titles and link previews. */
export const brandTitle = (title, b) => String(title).replace(/EarthAtlas/g, b.title)

// Tab titles: every site sets document.title with "EarthAtlas" in it; on a brand host swap in the partner's
// title, including titles a site sets later. Rewritten titles contain no "EarthAtlas", so this settles at once.
if (brand && typeof document !== 'undefined') {
  const fix = () => { if (document.title.includes('EarthAtlas')) document.title = brandTitle(document.title, brand) }
  fix()
  new MutationObserver(fix).observe(document.head, { subtree: true, childList: true, characterData: true })
}
