/**
 * Upload passes for the seafloor depth bake (.github/workflows/seafloor-bake.yml, scripts/bake-seafloor/upload.mjs).
 *
 * Same pattern as api/cron/spills-upload-token.js: the bake runs in GitHub Actions and CI never holds the Blob
 * read-write token. CI asks here, with the CRON_SECRET bearer, for a short-lived client token scoped to ONE allowlisted
 * pathname, then uploads straight to Blob. A bake's archives carry their stamp in the name and are not read by anyone
 * until seafloor/index.json, uploaded last, names them.
 *
 *   POST { pathname } → { token }
 */
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'

const ARCHIVE = /^seafloor\/seafloor-(depth|shade|mdepth|mshade|gdepth|gshade|contours)-\d{8}\.pmtiles$/   // never a "-sample" bake
const INDEX = 'seafloor/index.json'

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || req.headers['Authorization']
  if (!secret || auth !== `Bearer ${secret}`) { res.statusCode = 401; return res.end('Unauthorized') }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('POST only') }
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const { pathname } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    const isIndex = pathname === INDEX
    if (!isIndex && !ARCHIVE.test(pathname || '')) throw new Error(`path not allowed: ${pathname}`)
    const token = await generateClientTokenFromReadWriteToken({
      token: process.env.BLOB_READ_WRITE_TOKEN,
      pathname,
      addRandomSuffix: false,
      allowOverwrite: true, // a re-run of the same day's bake replaces its own files; the index is rewritten per bake
      maximumSizeInBytes: isIndex ? 1024 ** 2 : 8 * 1024 ** 3,
      cacheControlMaxAge: isIndex ? 300 : 60 * 60 * 24 * 365,
      validUntil: Date.now() + 3 * 60 * 60 * 1000,
    })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ token }))
  } catch (err) {
    res.statusCode = 400
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ error: String(err).slice(0, 300) }))
  }
}
