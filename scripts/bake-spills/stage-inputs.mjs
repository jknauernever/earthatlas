#!/usr/bin/env node
/**
 * Put one archive of the /spills bake's inputs on Vercel Blob, for the weekly bake in GitHub Actions to download
 * (Josh 2026-11-26: no recurring job may depend on a Mac; the inputs lived only in data/spills and data/national on his Mac).
 * Run by a person, by hand, when the inputs change in a way the weekly bake does not make itself:
 *
 *   tar -C data --zstd -cf /tmp/national.tar.zst national
 *   node --env-file=.env.local scripts/bake-spills/stage-inputs.mjs /tmp/national.tar.zst spills/bake-inputs/v1/national.tar.zst
 *
 * Everything in them is public government data or derived from it. The upload is checked by size afterwards.
 */
import { createReadStream, statSync } from 'node:fs'
import { put } from '@vercel/blob'

const [file, pathname] = process.argv.slice(2)
if (!file || !/^spills\/bake-inputs\/v\d+\/[a-z0-9_.-]+\.tar\.zst$/.test(pathname || '')) { console.error('usage: stage-inputs.mjs FILE spills/bake-inputs/vN/NAME.tar.zst'); process.exit(2) }
if (!process.env.BLOB_READ_WRITE_TOKEN) throw new Error('BLOB_READ_WRITE_TOKEN missing (use --env-file=.env.local)')
const size = statSync(file).size
const t0 = Date.now()
const { url } = await put(pathname, createReadStream(file), { access: 'public', addRandomSuffix: false, allowOverwrite: true,
  contentType: 'application/zstd', multipart: true, cacheControlMaxAge: 60,
  onUploadProgress: ({ percentage }) => { if (process.stdout.isTTY) process.stdout.write(`\r  ${percentage.toFixed(0)}%`) } })
const head = await fetch(`${url}?v=${Date.now()}`, { method: 'HEAD' })
const remote = Number(head.headers.get('content-length'))
if (remote !== size) { console.error(`\n${pathname}: ${remote} bytes on Blob, ${size} here`); process.exit(1) }
console.log(`\n✓ ${url} (${(size / 1e6).toFixed(1)} MB, ${Math.round((Date.now() - t0) / 1000)} s, size verified)`)
