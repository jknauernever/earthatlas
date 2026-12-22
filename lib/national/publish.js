/**
 * Publishing a national dataset from GitHub Actions (docs/NATIONAL_DATA.md): the rules shared by
 * api/cron/spills-upload-token.js (which files may be uploaded), api/cron/national-publish.js (which makes them live)
 * and scripts/national/publish-ci.mjs (which runs in the workflow). Pure: no network, no file access.
 * Publishing by hand with the Blob write token is scripts/national/publish.mjs.
 */
export const NATIONAL_BASE = 'https://fxj3imydg9misw9w.public.blob.vercel-storage.com'
export const VERSION = /^\d{8}-\d{4}$/

/** Datasets CI may publish: the files a version holds, those it must hold, and the counts that may not collapse. */
export const CI_DATASETS = {
  phmsa: { file: /^(pipeline|gas)(\/(19|20)\d{2})?\.json$/, required: ['pipeline.json', 'gas.json'], counts: ['liquid', 'gas'] },
}

/** True for national/<dataset>/<version>/<file> of a dataset CI may publish. */
export function ciUploadAllowed(pathname) {
  const m = /^national\/([a-z0-9-]+)\/([^/]+)\/(.+)$/.exec(pathname || '')
  return !!m && Object.hasOwn(CI_DATASETS, m[1]) && VERSION.test(m[2]) && CI_DATASETS[m[1]].file.test(m[3])
}

/** Why this version may not go live, or null. `live` is the dataset's current catalog entry (or null). */
export function refusal({ dataset, version, meta, files, live }) {
  const d = Object.hasOwn(CI_DATASETS, dataset) ? CI_DATASETS[dataset] : null
  if (!d) return `dataset not allowed: ${dataset}`
  if (!VERSION.test(version || '')) return `bad version: ${version}`
  if (!meta?.name || !meta?.source?.url) return 'dataset.json is missing its name or source'
  for (const f of d.required) if (!files.includes(f)) return `not uploaded: ${f}`
  if (live?.version && !(version > live.version)) return `${version} is not newer than the live version ${live.version}`
  for (const k of d.counts) {
    const now = Number(meta.summary?.[k])
    if (!(now > 0)) return `no ${k} records`
    const was = Number(live?.summary?.[k])
    if (was > 0 && now < was * 0.95) return `${k} records fell from ${was} to ${now}`
  }
  return null
}

/** The catalog from every version's entry: the newest version of each dataset. */
export function buildCatalog(entries, updated = new Date().toISOString()) {
  const datasets = {}
  for (const e of [...entries].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!datasets[e.id] || e.version > datasets[e.id].version) datasets[e.id] = e
  }
  return { about: 'EarthAtlas national datasets (docs/NATIONAL_DATA.md)', updated, datasets }
}

/** Versions to delete, keeping the `keep` newest. */
export const versionsToPrune = (versions, keep = 3) => [...new Set(versions)].sort().reverse().slice(keep)
