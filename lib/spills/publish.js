/**
 * Publishing a /spills bake: the pieces shared by scripts/bake-spills/upload.mjs (which uploads the files) and
 * api/cron/spills-publish.js (which makes them live when the bake ran in GitHub Actions, where there is no Blob write
 * token). Pure: no network, no file access.
 */
export const SPILLS_BASE = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'
/** A weekly bake's stamp: YYYYMMDD-HHMM. Anything else under spills/ (manifest.json, bake-inputs/) is not a bake. */
export const STAMP = /^\d{8}-\d{4}$/
const MAIN_KEYS = ['lm', 'esi', 'protected', 'regions', 'pipe', 'gas']
const REQUIRED = ['lm', 'esi', 'protected', 'regions']

/** The file names a bake with this stamp may publish, by key. */
export const mainNames = (stamp) => ({ lm: `lm-spills-${stamp}.json`, esi: `esi-shoreline-${stamp}.geojson`, protected: `protected-${stamp}.geojson`,
  regions: `regions-${stamp}.json`, pipe: `pipeline-${stamp}.json`, gas: `gas-${stamp}.json` })
export const detailDirNames = (stamp) => [`pipeline-${stamp}`, `gas-${stamp}`, `state-${stamp}`, `state-pa-${stamp}`]
export const DETAIL_FILE = /^(\d{4}|[A-Z]{2})\.(json|geojson)$/

/** The new bake must not have lost data: a message when a count fell by more than 5%, else null. */
export function lostData(prevSummary, summary) {
  if (!prevSummary) return null
  for (const k of ['incidents', 'pipelineAccidents', 'gasIncidents', 'areas', 'usIncidents']) {
    if (prevSummary[k] == null || summary[k] == null) continue
    if (summary[k] < prevSummary[k] * 0.95) return `${k} fell from ${prevSummary[k]} to ${summary[k]}; not publishing`
  }
  return null
}

/** main = { lm, esi, protected, regions, pipe?, gas? } → file names. → the manifest production reads (src/spills/spillsShared.js). */
export function buildManifest({ stamp, summary, main, published = new Date().toISOString(), base = SPILLS_BASE }) {
  if (!STAMP.test(stamp) && !/^[\w.-]+$/.test(stamp)) throw new Error(`bad stamp ${stamp}`)
  for (const k of REQUIRED) if (!main[k]) throw new Error(`missing ${k}`)
  const url = (f) => `${base}/spills/${stamp}/${f}`
  return {
    stamp, published, summary,
    files: Object.fromEntries(MAIN_KEYS.filter((k) => main[k]).map((k) => [k, url(main[k])])),
    ...(main.pipe ? { pipeDetail: url(`pipeline-${stamp}/`) } : {}),
    ...(main.gas ? { gasDetail: url(`gas-${stamp}/`) } : {}),
    stateDir: url(`state-${stamp}/`),
    statePaDir: url(`state-pa-${stamp}/`),
  }
}

/** Bake stamps to delete, keeping the `keep` newest. Only real stamps are ever candidates. */
export const stampsToPrune = (names, keep = 4) => [...new Set(names)].filter((s) => STAMP.test(s)).sort().reverse().slice(keep)
