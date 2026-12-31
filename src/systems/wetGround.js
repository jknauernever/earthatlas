/**
 * /inmotion "Rainfall total" and "Soil wetness": the words, numbers and colors for both, and the reading of one while only the
 * other is on the map. How they are drawn together, and with Precipitation, is wetMix.js. Data: scripts/bake-wet-ground.py.
 */
import { TapeField } from './tape.js'

export const RAIN_WINDOWS = [
  { id: '1d', days: 1, label: '1 day' },
  { id: '3d', days: 3, label: '3 days' },
  { id: '7d', days: 7, label: '7 days' },
]
export const DEFAULT_RAIN_WINDOW = '7d'
/** The window on the map. Changed only when that window's data is in, together with the field (see SystemsApp). */
export const rainShown = { id: DEFAULT_RAIN_WINDOW }
export const rainWindow = () => RAIN_WINDOWS.find((w) => w.id === rainShown.id)
export const isRainWindow = (id) => RAIN_WINDOWS.some((w) => w.id === id)
const daysWord = () => (rainWindow().days === 1 ? '24 hours' : `${rainWindow().days} days`)

export const RAIN_HUE = '#4aa8ff'
export const SOIL_HUE = '#2fc6a0'
const MM_IN = 25.4
export const RAIN_MAX = Math.sqrt(16 * MM_IN) // the tape stores the square root of millimeters; the scale ends at 16 inches
const at = (inches) => Math.sqrt(inches * MM_IN)
// One hue, faint to deep. The same scale for all three windows, so a color always means the same inches.
export const RAIN_TOTAL_STOPS = [
  [0, 'rgba(150,210,255,0)'], [at(0.1), 'rgba(150,210,255,0)'], [at(0.25), 'rgba(145,206,255,0.35)'], [at(1), 'rgba(105,180,255,0.62)'],
  [at(3), 'rgba(50,130,250,0.85)'], [at(6), 'rgba(22,80,225,0.95)'], [at(10), 'rgba(12,45,175,1)'], [RAIN_MAX, 'rgba(8,22,115,1)'],
]
// Brown (dry) to teal (wet), not one hue, which read as a single blur over the green land. Pale sits at half full, so the color
// says what the number says: 70% is clearly wet (Josh, 2026-12-30), even though that is an ordinary reading in winter.
export const SOIL_STOPS = [
  [0, 'rgba(110,58,14,1)'], [28, 'rgba(145,85,32,1)'], [40, 'rgba(200,148,78,1)'], [50, 'rgba(240,222,175,1)'],
  [57, 'rgba(165,222,202,1)'], [64, 'rgba(88,198,180,1)'], [70, 'rgba(28,168,154,1)'], [78, 'rgba(0,128,130,1)'],
  [87, 'rgba(0,84,104,1)'], [100, 'rgba(0,42,72,1)'],
]

// Soil's other view: points of "% full" gained or lost since the same hour a day earlier. Clear where nothing much changed.
export const SOIL_MODES = [{ id: 'full', label: 'Wetness' }, { id: 'change', label: 'Daily change' }]
export const SOIL_CHANGE = {
  stops: [
    [-15, 'rgba(112,58,12,1)'], [-8, 'rgba(186,112,36,0.95)'], [-3, 'rgba(228,172,92,0.7)'], [-1.2, 'rgba(236,196,130,0)'],
    [1.2, 'rgba(140,236,214,0)'], [3, 'rgba(84,220,196,0.7)'], [8, 'rgba(10,164,152,0.95)'], [15, 'rgba(0,84,104,1)'],
  ],
  legend: { min: -15, max: 15, ticks: ['15 drier', '8', 'same', '8', '15 wetter'] },
  words: [
    { label: 'Brown: drier', range: 'than a day before' },
    { label: 'Clear: about the same', range: '' },
    { label: 'Teal: wetter', range: 'than a day before' },
  ],
  legendNote: 'The color is how much the soil changed in the day before the time on the bar, in points: from 60% full to 68% full is 8 points wetter. Where there is no color, it hardly changed. This is an estimate from NOAA\'s National Water Model, not a measurement.',
  explain: 'Where the ground is soaking up water, and where it is drying out. Turn on Rainfall total with it to see the soil get wetter where the rain fell.',
}

const inchWord = (inches) => (inches < 0.1 ? 'Under 0.1 inch' : inches >= 10 ? `${Math.round(inches)} inches` : `${inches.toFixed(1)} inches`)
const when = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', timeZoneName: 'short' })

const RAIN_LINK = { href: 'https://www.nssl.noaa.gov/projects/mrms/', label: 'Source: NOAA MRMS ↗' }
const SOIL_LINK = { href: 'https://water.noaa.gov/about/nwm', label: 'Source: NOAA National Water Model ↗' }

export function rainPopup(sample, meta) {
  const mm = sample.value ** 2, end = meta.valid_ms
  return {
    head: `Rain in ${daysWord()}`, big: inchWord(mm / MM_IN), alt: `${Math.round(mm)} mm`, noAi: true, link: RAIN_LINK,
    meta: `Fell between ${when(end - rainWindow().days * 8.64e7)} and ${when(end)}. Radar corrected with rain gauges, averaged over about 2.5 miles. Snow counts as the water in it.`,
  }
}

/** How a day changed the soil, in words. */
const changeWords = (d) => (Math.abs(d) < 1 ? 'about the same as a day before' : `${Math.round(Math.abs(d))} ${Math.round(Math.abs(d)) === 1 ? 'point' : 'points'} ${d > 0 ? 'wetter' : 'drier'} than a day before`)

export function soilPopup(sample, meta, change) {
  return {
    head: 'Soil wetness', big: `${Math.round(sample.value)}% full`, alt: change ? changeWords(change.value) : 'top 16 inches of soil', noAi: true, link: SOIL_LINK,
    meta: `NOAA model estimate for ${when(meta.valid_ms)}${change ? ', top 16 inches of soil' : ''}. 100% means the soil has no room left for water.`,
  }
}

const rainLine = (s) => `${inchWord(s.value ** 2 / MM_IN)} of rain in ${daysWord()}`
const soilLine = (s, change) => `Soil ${Math.round(s.value)}% full${change ? `, ${changeWords(change.value)}` : ''} (model estimate)`

// ---- the other layer's number, for the same spot and moment ----------------------------------------------------------------

const MAX_APART_MS = 6.5 * 3.6e6 // soil comes every 6 hours and later than rain: further apart than this is not "the same moment"
const loading = new Map() // dataset → Promise<TapeField>, index only; frames are fetched one moment at a time
const ready = new Map()   // dataset → TapeField

function pairDataset(id) { return id === 'wetrain' ? 'soil-wetness' : `rain-total-${rainShown.id}` }

/** Get the partner's frames for moment t. Resolves to a tape set to t, or null when it has none near it. */
export async function loadPair(id, t) {
  const ds = pairDataset(id)
  if (!loading.has(ds)) loading.set(ds, TapeField.load(ds, ds).catch((err) => { loading.delete(ds); throw err }))
  const tape = await loading.get(ds)
  tape.setTime(t)
  await tape.whenReady()
  ready.set(ds, tape)
  return Math.abs(tape.t - t) <= MAX_APART_MS ? tape : null
}

export async function pairPopup(id, t, lng, lat) {
  const tape = await loadPair(id, t)
  const s = tape?.sampleScalar(lng, lat)
  if (!s) return null
  return (id === 'wetrain' ? soilPopup : rainPopup)(s, tape.metaAt())
}

/** Tooltip for the spot under the pointer: this layer's number, then the other's when that one is off and its frame is in. */
export function wetHover(id, field, t, lng, lat, { change, pair }) {
  if (id === 'wetrain' && field?.inGap?.(lng, lat)) return { lines: ['No good rain reading here'], color: RAIN_HUE }
  const s = field?.sampleScalar(lng, lat)
  if (!s) return null
  const lines = [id === 'wetrain' ? rainLine(s) : soilLine(s, change?.sampleScalar(lng, lat))]
  const tape = pair ? ready.get(pairDataset(id)) : null
  if (tape) {
    tape.setTime(t)
    const p = Math.abs(tape.t - t) <= MAX_APART_MS && tape.ready() ? tape.sampleScalar(lng, lat) : null
    if (p) lines.push(id === 'wetrain' ? soilLine(p) : rainLine(p))
  }
  return { lines, color: id === 'wetrain' ? RAIN_HUE : SOIL_HUE }
}
