/**
 * Map markers for collections (docs/COLLECTIONS_PLAN.md): an icon inside a shape, in one color — drawn as SVG, used as
 * Mapbox images and as <img> in panels / pickers.
 *
 *   spec = { shape, color, icon }
 *     shape  'pin' (teardrop, the /shoreline look) | 'circle' | 'square' | 'diamond' | 'hexagon' | 'none' (icon alone)
 *     color  '#rrggbb'
 *     icon   a library icon { d, box: 256 } (src/lib/markerIconLibrary.js, drawn filled)
 *            or a site glyph spec { glyph, stroke, box = 24, strokeExtra } (src/friends/habitatOverlay.js pins)
 *
 * Shaped markers: white outline, colored fill, white icon. 'none': the icon in the color with a white halo, so it
 * reads on satellite. Pins hang from their tip (anchor 'bottom'); every other shape is centered.
 */
export const SHAPES = [
  { id: 'pin', label: 'Pin' }, { id: 'circle', label: 'Circle' }, { id: 'square', label: 'Square' },
  { id: 'diamond', label: 'Diamond' }, { id: 'hexagon', label: 'Hexagon' }, { id: 'none', label: 'Icon only' },
]
export const SHAPE_IDS = SHAPES.map((s) => s.id)
/** Marker sizes on the map: `k` scales the drawn marker (Medium = the size every marker had before sizes existed). */
export const SIZES = [{ id: 's', label: 'Small', k: 0.75 }, { id: 'm', label: 'Medium', k: 1 }, { id: 'l', label: 'Large', k: 1.35 }]
export const sizeScale = (id) => SIZES.find((s) => s.id === id)?.k ?? 1
export const markerAnchor = (shape) => (shape === 'pin' || !SHAPE_IDS.includes(shape) ? 'bottom' : 'center')

// Outline (white) and fill (color) of each shape in a 28×28 box (the pin keeps its own 24×26 drawing)
const SHAPE_PATHS = {
  circle: ['M14 1a13 13 0 1 1 0 26a13 13 0 1 1 0-26z', 'M14 3.2a10.8 10.8 0 1 1 0 21.6a10.8 10.8 0 1 1 0-21.6z'],
  square: ['M7 1.5h14a5.5 5.5 0 0 1 5.5 5.5v14a5.5 5.5 0 0 1-5.5 5.5h-14a5.5 5.5 0 0 1-5.5-5.5v-14a5.5 5.5 0 0 1 5.5-5.5z',
    'M7.4 3.6h13.2a3.8 3.8 0 0 1 3.8 3.8v13.2a3.8 3.8 0 0 1-3.8 3.8h-13.2a3.8 3.8 0 0 1-3.8-3.8v-13.2a3.8 3.8 0 0 1 3.8-3.8z'],
  diamond: ['M14 0.6l13.4 13.4l-13.4 13.4l-13.4-13.4z', 'M14 3.6l10.4 10.4l-10.4 10.4l-10.4-10.4z'],
  hexagon: ['M14 1l11.3 6.5v13l-11.3 6.5l-11.3-6.5v-13z', 'M14 3.5l9.1 5.25v10.5l-9.1 5.25l-9.1-5.25v-10.5z'],
}

// The icon drawn white (or in `color` with a white halo) centered at (cx, cy), `size` px across
function iconSvg(icon, cx, cy, size, { color = '#FFFFFF', halo = 0 } = {}) {
  if (!icon) return ''
  if (icon.d) {
    const k = size / (icon.box || 256)
    const t = `translate(${cx - size / 2} ${cy - size / 2}) scale(${k})`
    const haloPath = halo ? `<path d="${icon.d}" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="${halo / k}" stroke-linejoin="round"/>` : ''
    return `<g transform="${t}">${haloPath}<path d="${icon.d}" fill="${color}"/></g>`
  }
  // a site glyph (24-box line or fill drawing)
  const box = icon.box || 24, k = size / box
  const t = `translate(${cx - size / 2} ${cy - size / 2}) scale(${k})`
  const draw = (stroke, w) => (icon.stroke
    ? `<path d="${icon.glyph}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<path d="${icon.glyph}" fill="${stroke}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round"/>`)
  const extra = (stroke, w) => (icon.strokeExtra ? `<path d="${icon.strokeExtra}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>` : '')
  const base = icon.stroke ? 2.6 : 0.9
  const haloG = halo ? draw('#FFFFFF', base + halo / k) + extra('#FFFFFF', 1.9 + halo / k) : ''
  return `<g transform="${t}">${haloG}${draw(color, base)}${extra(color, 1.9)}</g>`
}

const SHADOW = '<defs><filter id="sh" x="-25%" y="-15%" width="150%" height="140%"><feDropShadow dx="0" dy="1" stdDeviation="0.9" flood-color="#000" flood-opacity="0.32"/></filter></defs>'

/** The marker as an SVG string, and its CSS-pixel size. */
export function markerSvg({ shape = 'pin', color = '#d9480f', icon } = {}) {
  if (shape === 'none') {
    return { w: 26, h: 26, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26">${SHADOW}<g filter="url(#sh)">${iconSvg(icon, 13, 13, 21, { color, halo: 2.4 })}</g></svg>` }
  }
  if (SHAPE_PATHS[shape]) {
    const [outer, inner] = SHAPE_PATHS[shape]
    return { w: 28, h: 28, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28">${SHADOW}
  <path d="${outer}" fill="#FFFFFF" filter="url(#sh)"/><path d="${inner}" fill="${color}"/>${iconSvg(icon, 14, 14, icon?.d ? 14 : 16)}</svg>` }
  }
  // pin (default): the /shoreline teardrop (src/friends/habitatOverlay.js pinSvg)
  return { w: 24, h: 26, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="26" viewBox="0 0 24 26">${SHADOW}
  <path d="M12 0a11 11 0 0 1 4.2 21.2L12 24.2 7.8 21.2A11 11 0 0 1 12 0z" fill="#FFFFFF" filter="url(#sh)"/>
  <circle cx="12" cy="11" r="9" fill="${color}"/>${iconSvg(icon, 12, 11, icon?.d ? 12 : 16)}</svg>` }
}

export const markerDataUri = (spec) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markerSvg(spec).svg)}`

/** Add the marker to the map as an image `name` (2× for sharp edges). Replaces an older image of the same name. */
export function addMarkerImage(map, name, spec) {
  const { w, h, svg } = markerSvg(spec)
  return new Promise((resolve) => {
    const img = new Image(w * 2, h * 2)
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = w * 2; c.height = h * 2
      c.getContext('2d').drawImage(img, 0, 0, w * 2, h * 2)
      const data = c.getContext('2d').getImageData(0, 0, w * 2, h * 2)
      // Remove + add (not updateImage): a new shape can change the image's size
      if (map.hasImage(name)) map.removeImage(name)
      map.addImage(name, data, { pixelRatio: 2 })
      resolve()
    }
    img.onerror = () => resolve()
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}

let library = null
/** The icon library (src/lib/markerIconLibrary.js), loaded on first use: { ICONS, GROUPS, ICON_BOX }. */
export function loadIconLibrary() {
  library ||= import('./markerIconLibrary.js')
  return library
}
