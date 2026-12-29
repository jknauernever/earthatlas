/**
 * Upload passes for the hourly /inmotion Flooding bake (.github/workflows/floods-bake.yml, scripts/bake-floods/publish.mjs).
 *
 * Same pattern as api/cron/seafloor-upload-token.js: the bake runs in GitHub Actions, which never holds the Blob read-write
 * token. It asks here, with the CRON_SECRET bearer, for a short-lived pass to write ONE allowlisted file.
 *
 *   POST { pathname } → { token }
 */
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client'

// [path, largest size, seconds kept by browsers and the CDN]
const ALLOWED = [
  [/^systems\/floods\.json$/, 5 * 1024 ** 2, 300],
  [/^systems\/flood-shapes\.json$/, 10 * 1024 ** 2, 300],
  [/^systems\/flood-shapes\/[A-Z0-9]{5}\.(png|json)$/, 5 * 1024 ** 2, 7 * 86400],
]

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = req.headers['authorization'] || req.headers['Authorization']
  if (!secret || auth !== `Bearer ${secret}`) { res.statusCode = 401; return res.end('Unauthorized') }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end('POST only') }
  res.setHeader('content-type', 'application/json')
  try {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const { pathname } = JSON.parse(Buffer.concat(chunks).toString() || '{}')
    const rule = ALLOWED.find(([re]) => re.test(pathname || ''))
    if (!rule) throw new Error(`path not allowed: ${pathname}`)
    const token = await generateClientTokenFromReadWriteToken({
      token: process.env.BLOB_READ_WRITE_TOKEN,
      pathname,
      addRandomSuffix: false,
      allowOverwrite: true, // the week is rewritten every hour
      maximumSizeInBytes: rule[1],
      cacheControlMaxAge: rule[2],
      validUntil: Date.now() + 15 * 60 * 1000,
    })
    res.end(JSON.stringify({ token }))
  } catch (err) {
    res.statusCode = 400
    res.end(JSON.stringify({ error: String(err).slice(0, 300) }))
  }
}
