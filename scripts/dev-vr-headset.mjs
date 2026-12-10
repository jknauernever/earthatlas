#!/usr/bin/env node
/**
 * npm run dev:vr:headset — open this Mac's dev server in a Quest over a USB cable (docs/VR_DOME_TESTING.md).
 *
 * Tells the headset that its own `localhost:5173` is this Mac's port 5173 (`adb reverse`). The headset's browser
 * treats localhost as a secure address, so VR starts there, and nothing is pushed or put on the public internet.
 * Run it again after the cable is unplugged or the headset restarts. It starts no server: run `npm run dev:vr` too.
 *
 * Needs, once: Android platform tools (`brew install --cask android-platform-tools`) and developer mode on the
 * headset, with "Allow USB debugging" accepted inside it.
 */
import { spawnSync } from 'node:child_process'

const PORT = 5173
const run = (args) => spawnSync('adb', args, { encoding: 'utf8' })

const version = run(['version'])
if (version.error) {
  console.log(`
  adb is not installed. Install it once:

    brew install --cask android-platform-tools

  Then run this again.
`)
  process.exit(1)
}

const listed = run(['devices']).stdout.split('\n').slice(1).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2)
const ready = listed.filter((p) => p[1] === 'device')
if (!ready.length) {
  const waiting = listed.some((p) => p[1] === 'unauthorized')
  console.log(waiting ? `
  The headset is connected but has not allowed this Mac yet.
  Put it on and accept "Allow USB debugging", then run this again.
` : `
  No headset found. Check that:
    - the USB cable is plugged in at both ends (a data cable, not charge-only)
    - developer mode is on for the headset (Meta Horizon phone app: Devices, Headset settings, Developer mode)
  Then run this again.
`)
  process.exit(1)
}

const out = run(['reverse', `tcp:${PORT}`, `tcp:${PORT}`])
if (out.status !== 0) { console.log(`\n  adb reverse failed: ${(out.stderr || out.stdout).trim()}\n`); process.exit(1) }

let serving = false
try { serving = (await fetch(`http://localhost:${PORT}/quakes/lab`, { signal: AbortSignal.timeout(1500) })).ok } catch { /* not running */ }
console.log(`
  The headset can now reach this Mac.

  In the headset's browser, open:   http://localhost:${PORT}/quakes/lab

  ${serving ? 'The dev server is running.' : 'The dev server is NOT running yet: start it with  npm run dev:vr'}
  Run this again after unplugging the cable or restarting the headset.
`)
