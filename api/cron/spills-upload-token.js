/**
 * Upload passes for the weekly /spills bake (.github/workflows/spills-weekly.yml; Josh 2026-11-26: no recurring job may
 * depend on a Mac; until then scripts/bake-spills/weekly.sh ran it from launchd with the Blob write token in .env.local).
 *
 * Same pattern as api/cron/trace-upload-token.js: the bake runs in GitHub Actions and CI never holds the Blob
 * read-write token. CI asks here, with the CRON_SECRET bearer, for a short-lived client token scoped to ONE allowlisted
 * pathname, then uploads straight to Blob. Nothing uploaded this way is live until api/cron/spills-publish.js repoints
 * spills/manifest.json at it.
 *
 *   POST { pathname } → { token }
 */
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'
import { ciUploadAllowed } from '../../lib/national/publish.js'

// A bake's files: spills/<YYYYMMDD-HHMM>/<name>.json|geojson and one level of per-state / per-year detail folders.
const BAKE_FILE = /^spills\/\d{8}-\d{4}\/([a-z-]+-\d{8}-\d{4}\.(json|geojson)|[a-z-]+-\d{8}-\d{4}\/(\d{4}|[A-Z]{2})\.(json|geojson))$/
// What the bake carries from one week to the next (this year's NRC files, the geocoding cache): rewritten every run.
// phmsa-state: the PHMSA files a person dropped on the reminder issue (.github/workflows/phmsa-update.yml), which also
// uploads the national phmsa dataset through here (ciUploadAllowed).
const STATE = /^spills\/bake-inputs\/v1\/(nrc|phmsa)-state\.tar\.zst$/

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || req.headers['Authorization']
  if (!secret || auth !== `Bearer ${secret}`) { res.statusCode = 401; return res.end('Unauthorized') }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('POST only') }
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const { pathname } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    const isState = STATE.test(pathname || '')
    if (!isState && !BAKE_FILE.test(pathname || '') && !ciUploadAllowed(pathname)) throw new Error(`path not allowed: ${pathname}`)
    const token = await generateClientTokenFromReadWriteToken({
      token: process.env.BLOB_READ_WRITE_TOKEN,
      pathname,
      addRandomSuffix: false,
      allowOverwrite: true, // a re-run of the same bake replaces its own files; the state file is rewritten weekly
      maximumSizeInBytes: isState ? 2 * 1024 ** 3 : 512 * 1024 ** 2,
      cacheControlMaxAge: isState ? 60 : 60 * 60 * 24 * 365,
      validUntil: Date.now() + 2 * 60 * 60 * 1000,
    })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ token }))
  } catch (err) {
    res.statusCode = 400
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ error: String(err).slice(0, 300) }))
  }
}
