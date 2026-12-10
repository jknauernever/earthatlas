#!/usr/bin/env node
/**
 * npm run dev:vr — one command to see the VR and dome work on this Mac (docs/VR_DOME_TESTING.md).
 *
 * Starts the ordinary Vite dev server on port 5173 and prints the addresses to open. If a dev server is already
 * answering on 5173 it starts nothing and just prints the addresses. The globe viewer needs no Mapbox token and
 * no .env.local. Loads no data: the pages read the public USGS feed in the browser.
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 5173
const BASE = `http://localhost:${PORT}`
const SUBSITE = 'quakes'

function printUrls(note) {
  console.log(`
  EarthAtlas VR and dome, local  ${note}

    Test hub      ${BASE}/${SUBSITE}/lab      start here; every output is a button
    Globe and VR  ${BASE}/${SUBSITE}/vr       the 3D globe; with the VR emulator on, press Enter VR
    Inside view   ${BASE}/${SUBSITE}/vr?view=inside   the Earth all around you, seen from its center
    Dome fisheye  ${BASE}/${SUBSITE}/dome     the circle a dome projector shows, Earth on the dome; press ? for the keys
    Dome preview  ${BASE}/${SUBSITE}/dome?preview=1   that image inside a virtual dome

    Guide: docs/VR_DOME_TESTING.md        Stop the server: Ctrl+C
`)
}

async function alreadyRunning() {
  try {
    const res = await fetch(`${BASE}/${SUBSITE}/lab`, { signal: AbortSignal.timeout(1500) })
    return res.ok
  } catch { return false }
}

if (await alreadyRunning()) {
  printUrls('(a dev server is already running on 5173)')
  process.exit(0)
}

const vite = spawn(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort', '--open', `/${SUBSITE}/lab`],
  { cwd: ROOT, stdio: ['inherit', 'pipe', 'inherit'] })
let announced = false
vite.stdout.on('data', (chunk) => {
  process.stdout.write(chunk)
  if (!announced && /Local:/.test(String(chunk))) { announced = true; printUrls('') }
})
vite.on('exit', (code) => process.exit(code ?? 0))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => vite.kill(sig))
