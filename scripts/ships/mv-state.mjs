#!/usr/bin/env node
/**
 * The weekly Metro Vancouver check's cache, as one file (lib/ships/mvRefresh.js): the runner has no disk of its own between runs.
 *   node scripts/ships/mv-state.mjs unpack <bundle.json.gz>   write each document's cache file (scripts/ships/facilities/cache/mv-….json)
 *   node scripts/ships/mv-state.mjs pack <bundle.json.gz>     the cache files of every document our data names → one bundle
 *   … pack <bundle.json.gz> --base <old bundle> --changed <last.json>   the old bundle with only the documents the check found
 *       CHANGED IN PLACE (last.json's `changed`) replaced from the cache. Used by the weekly run: an unchanged scan keeps the text it
 *       was first read with, so a newer OCR reading the same file slightly differently never makes a new evidence version.
 * Text only: the PDFs themselves are not kept (the check re-downloads a document to compare it, and reads a changed one afresh).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadFacilityData } from '../../lib/ships/facilities.js'
import { mvCacheName } from '../../lib/ships/metroVancouver.js'
import { mvNamedUrls, packMvBundle, readMvBundle } from '../../lib/ships/mvRefresh.js'

const CACHE = 'scripts/ships/facilities/cache'
const [cmd, file] = process.argv.slice(2)
const opt = (n) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
if (!['pack', 'unpack'].includes(cmd) || !file) { console.error('usage: mv-state.mjs pack|unpack <bundle.json.gz>'); process.exit(2) }
const data = await loadFacilityData()
if (cmd === 'unpack') {
  const docs = readMvBundle(await readFile(file), data)
  await mkdir(CACHE, { recursive: true })
  for (const [url, d] of docs) await writeFile(path.join(CACHE, `${mvCacheName(url)}.json`), JSON.stringify(d))
  console.log(`unpacked ${docs.size} documents into ${CACHE}`)
} else {
  let docs = new Map(), urls = mvNamedUrls(data)
  const missing = []
  if (opt('base')) {
    if (!opt('changed')) { console.error('--base needs --changed <last.json>'); process.exit(2) }
    docs = readMvBundle(await readFile(opt('base')), data)
    urls = new Set(JSON.parse(await readFile(opt('changed'), 'utf8')).changed.map((x) => x.url).filter((u) => urls.has(u)))
  }
  for (const url of urls) {
    try { docs.set(url, JSON.parse(await readFile(path.join(CACHE, `${mvCacheName(url)}.json`), 'utf8'))) } catch { missing.push(url) }
  }
  const gz = packMvBundle(docs)
  await writeFile(file, gz)
  readMvBundle(gz, data)   // what we wrote must read back
  console.log(`packed ${docs.size} documents (${(gz.length / 1e6).toFixed(2)} MB)${missing.length ? `; not in the cache: ${missing.length}` : ''}`)
  for (const u of missing) console.log(`  missing ${u}`)
}
