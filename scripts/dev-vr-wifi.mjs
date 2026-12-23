#!/usr/bin/env node
/**
 * npm run dev:vr:wifi — open this Mac's dev server in a headset over Wi-Fi (docs/VR_DOME_TESTING.md).
 *
 * For a headset that cannot be put in developer mode (a borrowed one). A headset only starts VR on an https
 * address, and it cannot reach the Mac's `localhost`. This runs a small https relay on the Mac's Wi-Fi address
 * that passes requests to the dev server on localhost:5173, so the headset opens  https://<this Mac>:5443/...
 * Nothing is pushed and nothing leaves the local network.
 *
 * The certificate is made here and signed by nobody, so the headset's browser warns once: choose Advanced, then
 * Proceed. Only devices on the same Wi-Fi can reach it, and only while this runs (Ctrl+C stops it).
 *
 * It relays the pages and the few tile endpoints the globe viewer reads. Every other /api/ address is refused,
 * so the dev server's database-backed endpoints are not offered to the network.
 *
 * A headset has no console to read, so the VR pages post short notes to /__vr-log (the inputs the headset
 * reported, and any script error during a session). They are printed here and go nowhere else.
 */
import https from 'node:https'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// A second copy (another branch's dev server, side by side) can use other ports: EA_DEV_PORT=5174 EA_RELAY_PORT=5444
const DEV_PORT = Number(process.env.EA_DEV_PORT) || 5173
const PORT = Number(process.env.EA_RELAY_PORT) || 5443
const API_ALLOWED = ['/api/seafloor-tiles', '/api/ship-tracks', '/api/rain-tiles', '/api/spun-tiles', '/api/trace-tiles', '/api/storms', '/api/hms-smoke', '/api/parcel-tiles', '/api/aerial-tiles', '/api/systems-explain']      // what src/globe reads; everything else under /api/ is refused

function wifiAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) return a.address
  }
  return null
}

const ip = wifiAddress()
if (!ip) { console.log('\n  This Mac has no Wi-Fi or local network address. Join the same Wi-Fi as the headset and run this again.\n'); process.exit(1) }

try { if (!(await fetch(`http://localhost:${DEV_PORT}/quakes/lab`, { signal: AbortSignal.timeout(2000) })).ok) throw new Error() }
catch { console.log('\n  The dev server is not running. Start it first, in another terminal:  npm run dev:vr\n'); process.exit(1) }

// A certificate for this address, kept out of the repo and remade when the address changes.
const dir = join(ROOT, 'node_modules', '.cache', 'earthatlas-dev-vr')
const key = join(dir, `${ip}-key.pem`), cert = join(dir, `${ip}-cert.pem`)
if (!existsSync(key) || !existsSync(cert)) {
  mkdirSync(dir, { recursive: true })
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '90',
    '-subj', '/CN=EarthAtlas local dev', '-addext', `subjectAltName=IP:${ip},DNS:localhost`], { stdio: 'ignore' })
}

// Two things under /api/ are let through: the tile endpoints above, and the shared code files the pages import
// (names starting with an underscore, such as /api/_firms-core.js: public source in the repo, not endpoints).
const allowed = (url) => !url.startsWith('/api/') || API_ALLOWED.some((p) => url === p || url.startsWith(`${p}?`)) || /^\/api\/_[\w-]+\.js(\?[^/]*)?$/.test(url)

const server = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  if (req.method === 'POST' && req.url === '/__vr-log') { printNote(req, res); return }
  if (!allowed(req.url)) { res.writeHead(403, { 'content-type': 'text/plain' }); res.end('Not offered over Wi-Fi.'); return }
  const up = http.request({ host: 'localhost', port: DEV_PORT, method: req.method, path: req.url, headers: { ...req.headers, host: `localhost:${DEV_PORT}` } }, (r) => {
    res.writeHead(r.statusCode, r.headers)
    r.pipe(res)
  })
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('The dev server did not answer.') })
  req.pipe(up)
})
/** Print a note a VR page sent: one line, at most 4,000 characters, with control characters removed. */
function printNote(req, res) {
  let body = ''
  req.setEncoding('utf8')
  req.on('data', (chunk) => { if (body.length < 4000) body += chunk })
  req.on('end', () => {
    const from = (req.socket.remoteAddress || '').replace('::ffff:', '')
    console.log(`  [vr ${new Date().toLocaleTimeString()} ${from === ip ? 'this Mac' : from}] ${body.slice(0, 4000).replace(/[\u0000-\u001f\u007f]+/g, ' ')}`)
    res.writeHead(204); res.end()
  })
  req.on('error', () => res.destroy())
}
// Vite's live reload is a websocket: pass the upgrade straight through.
server.on('upgrade', (req, socket, head) => {
  const up = net.connect(DEV_PORT, 'localhost', () => {
    const headers = { ...req.headers, host: `localhost:${DEV_PORT}` }
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
    if (head?.length) up.write(head)
    socket.pipe(up); up.pipe(socket)
  })
  up.on('error', () => socket.destroy())
  socket.on('error', () => up.destroy())
})
// Say when a new device first reaches the relay: if the headset's address never shows up, the network is keeping it out.
const seen = new Set()
server.on('connection', (socket) => {
  const from = (socket.remoteAddress || '').replace('::ffff:', '')
  if (from && !seen.has(from)) { seen.add(from); console.log(`  Reached by ${from === ip ? 'this Mac' : from}  (${new Date().toLocaleTimeString()})`) }
})
server.on('error', (err) => { console.log(`\n  Could not start on port ${PORT}: ${err.message}\n`); process.exit(1) })
server.listen(PORT, '0.0.0.0', () => {
  console.log(`
  The headset can reach this Mac over Wi-Fi while this runs.

  1. Put the headset on the same Wi-Fi as this Mac.
  2. In the headset's browser, open:

       https://${ip}:${PORT}/quakes/lab

  3. The browser warns that the connection is not private (the certificate is this Mac's own).
     Choose Advanced, then Proceed. It asks once.

  Stop: Ctrl+C. If the Mac's address changes (another network), run this again and use the new address.
`)
})
