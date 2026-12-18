/**
 * Upload passes for the Immersive Shoreline View's photo indexes (.github/workflows/shoreline-immersive-bake.yml with
 * scripts/shoreline/earthviews-upload.mjs; shoreline-immersive-tours.yml with scripts/shoreline/earthviews-publish.mjs).
 *
 * Same pattern as api/cron/seafloor-upload-token.js: the job runs in GitHub Actions and CI never holds the Blob
 * read-write token. CI asks here, with the CRON_SECRET bearer, for a short-lived client token scoped to ONE allowlisted
 * pathname, then uploads straight to Blob.
 *
 *   POST { pathname } → { token }
 */
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'

const ALLOWED = new Set(['shoreline/immersive/index.json', 'shoreline/immersive/report.json',
  // Many tours (scripts/shoreline/earthviews-publish.mjs): the list of tours, their tracks, and one file per tour
  'shoreline/immersive/v2/manifest.json', 'shoreline/immersive/v2/overview.json'])
const TOUR_FILE = /^shoreline\/immersive\/v2\/tours\/[A-Za-z0-9][A-Za-z0-9_-]{0,120}\.json$/

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || req.headers['Authorization']
  if (!secret || auth !== `Bearer ${secret}`) { res.statusCode = 401; return res.end('Unauthorized') }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('POST only') }
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const { pathname } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    if (typeof pathname !== 'string' || !(ALLOWED.has(pathname) || TOUR_FILE.test(pathname))) throw new Error(`path not allowed: ${pathname}`)
    const token = await generateClientTokenFromReadWriteToken({
      token: process.env.BLOB_READ_WRITE_TOKEN,
      pathname,
      addRandomSuffix: false,
      allowOverwrite: true, // each run replaces the one index
      maximumSizeInBytes: 8 * 1024 ** 2,
      cacheControlMaxAge: 300,
      validUntil: Date.now() + 30 * 60 * 1000,
    })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ token }))
  } catch (err) {
    res.statusCode = 400
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ error: String(err).slice(0, 300) }))
  }
}
