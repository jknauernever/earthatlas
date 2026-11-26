/**
 * Fetch one photo from a public web address for the entry editor's "add a photo from a web address"
 * (lib/content/collections.js fetchWebPhoto → src/collections/EntryEditor.jsx). The bytes go back to the editor's
 * browser, which resizes and re-encodes them like any chosen file (photoPrep.js); nothing is stored here.
 *
 * Because a signed-in editor names the address, the fetch is fenced in:
 *   - http/https on the standard ports only, no user:password in the address
 *   - every host (each redirect hop too) must resolve only to public internet addresses, and the connection is
 *     pinned to the address that was checked (no second DNS answer)
 *   - at most 4 redirects, 15 s, 4 MB, and the bytes must really be a JPEG / PNG / WebP / GIF / AVIF image
 */
import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'

// 4 MB: a Vercel function can send back at most ~4.5 MB, and these bytes return to the editor's browser
const MAX_BYTES = 4 * 1024 * 1024, TIMEOUT_MS = 15_000, MAX_HOPS = 4

export class WebPhotoError extends Error {}
const no = (msg) => new WebPhotoError(msg)

const PRIVATE = new BlockList()
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) PRIVATE.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2002::', 16]]) PRIVATE.addSubnet(net, bits, 'ipv6')
const isPrivate = (address, family) => PRIVATE.check(address, family === 6 ? 'ipv6' : 'ipv4')

function parse(raw) {
  let u
  try { u = new URL(String(raw || '').trim()) } catch { throw no('That doesn’t look like a web address. It should start with https://') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw no('The address should start with https://')
  if (u.username || u.password || (u.port && u.port !== (u.protocol === 'https:' ? '443' : '80'))) throw no('That kind of web address can’t be used here.')
  return u
}

/** One request, connected only to an address that passed the check. → { status, headers, body (Buffer) } */
async function getOnce(u) {
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const addrs = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => [])
  if (!addrs.length) throw no(`Couldn’t find the website “${u.hostname}”. Check the address.`)
  if (addrs.some((a) => isPrivate(a.address, a.family))) throw no('That address isn’t on the public web.')
  const pin = addrs[0]
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request(u, {
      method: 'GET', timeout: TIMEOUT_MS,
      headers: { 'user-agent': 'EarthAtlas photo fetch (+https://earthatlas.org)', accept: 'image/avif,image/webp,image/*,*/*;q=0.5' },
      lookup: (_h, o, cb) => (o?.all ? cb(null, [{ address: pin.address, family: pin.family }]) : cb(null, pin.address, pin.family)),
    }, (res) => {
      const redirect = [301, 302, 303, 307, 308].includes(res.statusCode)
      if (redirect || res.statusCode !== 200) { res.resume(); resolve({ status: res.statusCode, headers: res.headers, body: null }); return }
      if (Number(res.headers['content-length']) > MAX_BYTES) { req.destroy(); reject(no('That photo is over 4 MB, too large to bring in from the web. Download it and add it as a file instead.')); return }
      const parts = []; let size = 0
      res.on('data', (c) => { size += c.length; if (size > MAX_BYTES) { req.destroy(); reject(no('That photo is over 4 MB, too large to bring in from the web. Download it and add it as a file instead.')) } else parts.push(c) })
      res.on('end', () => resolve({ status: 200, headers: res.headers, body: Buffer.concat(parts) }))
      res.on('error', () => reject(no('The download was cut short. Please try again.')))
    })
    req.on('timeout', () => { req.destroy(); reject(no('That website took too long to answer.')) })
    req.on('error', (e) => reject(e instanceof WebPhotoError ? e : no(`Couldn’t reach “${u.hostname}”.`)))
    req.end()
  })
}

/** The image type from its first bytes, or null. */
function sniff(b) {
  if (b.length < 12) return null
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.readUInt32BE(0) === 0x89504e47) return 'image/png'
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp'
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif'
  if (b.toString('latin1', 4, 8) === 'ftyp' && /^(avif|avis)$/.test(b.toString('latin1', 8, 12))) return 'image/avif'
  return null
}

/** → { buf, type, host } or throws WebPhotoError with a message for the editor. */
export async function fetchPublicPhoto(raw) {
  let u = parse(raw)
  for (let hop = 0; ; hop++) {
    const r = await getOnce(u)
    if (r.status === 200) {
      const type = sniff(r.body)
      if (type) return { buf: r.body, type, host: u.hostname.replace(/^www\./, '') }
      if (/text\/html/i.test(r.headers['content-type'] || '')) {
        throw no('That address opens a web page, not a photo. Open the photo by itself (right-click it → “Open image in new tab”), then copy that address. If the page asks you to sign in, download the photo and add it as a file instead.')
      }
      throw no('That address isn’t a photo this can read (JPEG, PNG, WebP, GIF or AVIF).')
    }
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
      if (hop >= MAX_HOPS) throw no('That address redirects too many times.')
      u = parse(new URL(r.headers.location, u).href)
      continue
    }
    if (r.status === 401 || r.status === 403) throw no('That website won’t hand the photo over without a sign-in. Download it and add it as a file instead.')
    if (r.status === 404 || r.status === 410) throw no('No photo at that address (the website says it’s not there).')
    throw no(`The website answered with an error (${r.status}).`)
  }
}
