/**
 * Get a photo ready to upload to a collection entry (docs/COLLECTIONS_PLAN.md §3), all in the browser:
 *   1. read the day it was taken and where (JPEG camera data: EXIF DateTimeOriginal + GPS) — offered to the editor,
 *      never uploaded inside the photo
 *   2. shrink it to ≤ 1600 px and re-encode it (WebP; JPEG where the browser can't make WebP, e.g. Safari), which
 *      drops all camera data, location included
 * Returns { blob, type, width, height, takenOn ('YYYY-MM-DD' | null), gps ({ lat, lon } | null), previewUrl }.
 */
const MAX = 1600

export async function preparePhoto(file) {
  const meta = await readExif(file).catch(() => ({}))
  let bmp
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch {
    throw new Error(`“${file.name}” couldn’t be opened here. Use a JPEG, PNG or WebP photo (on an iPhone, sharing the photo usually converts it).`)
  }
  const k = Math.min(1, MAX / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  c.getContext('2d').drawImage(bmp, 0, 0, w, h)
  bmp.close?.()
  let blob = await new Promise((res) => c.toBlob(res, 'image/webp', 0.82))
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85))
  if (!blob) throw new Error(`“${file.name}” couldn’t be converted. Please try another photo.`)
  return { blob, type: blob.type, width: w, height: h, takenOn: meta.takenOn || null, gps: meta.gps || null, previewUrl: URL.createObjectURL(blob) }
}

// ---- a minimal EXIF reader: JPEG APP1 → TIFF → IFD0 → Exif IFD (DateTimeOriginal) + GPS IFD ----

async function readExif(file) {
  const buf = new DataView(await file.slice(0, 256 * 1024).arrayBuffer())
  if (buf.getUint16(0) !== 0xffd8) return {}
  let o = 2
  while (o + 4 < buf.byteLength) {
    const marker = buf.getUint16(o), len = buf.getUint16(o + 2)
    if (marker === 0xffe1 && buf.getUint32(o + 4) === 0x45786966) return parseTiff(buf, o + 10)  // "Exif"
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break
    o += 2 + len
  }
  return {}
}

function parseTiff(v, t) {
  const le = v.getUint16(t) === 0x4949
  const u16 = (p) => v.getUint16(p, le), u32 = (p) => v.getUint32(p, le)
  const entries = (ifd) => {
    const out = {}
    if (!ifd || t + ifd + 2 > v.byteLength) return out
    const n = u16(t + ifd)
    for (let i = 0; i < n; i++) {
      const e = t + ifd + 2 + i * 12
      if (e + 12 > v.byteLength) break
      out[u16(e)] = { type: u16(e + 2), count: u32(e + 4), at: e + 8 }
    }
    return out
  }
  const valueAt = (en) => {
    const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 }[en.type] || 1
    return en.count * size > 4 ? t + u32(en.at) : en.at
  }
  const ascii = (en) => { const p = valueAt(en); let s = ''; for (let i = 0; i < en.count - 1 && p + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(p + i)); return s }
  const rationals = (en) => { const p = valueAt(en); return Array.from({ length: en.count }, (_, i) => u32(p + i * 8) / (u32(p + i * 8 + 4) || 1)) }

  const ifd0 = entries(u32(t + 4))
  const out = {}
  const exif = ifd0[0x8769] ? entries(u32(ifd0[0x8769].at)) : {}
  const dt = exif[0x9003] || exif[0x9004] || ifd0[0x0132]
  const m = dt && /^(\d{4}):(\d{2}):(\d{2})/.exec(ascii(dt))
  if (m && m[1] !== '0000') out.takenOn = `${m[1]}-${m[2]}-${m[3]}`
  const gps = ifd0[0x8825] ? entries(u32(ifd0[0x8825].at)) : {}
  if (gps[2] && gps[4]) {
    const dms = (en) => { const [d, mi, s] = rationals(en); return d + (mi || 0) / 60 + (s || 0) / 3600 }
    let lat = dms(gps[2]), lon = dms(gps[4])
    if (gps[1] && ascii({ ...gps[1], count: 2 }) === 'S') lat = -lat
    if (gps[3] && ascii({ ...gps[3], count: 2 }) === 'W') lon = -lon
    if (Number.isFinite(lat) && Number.isFinite(lon) && (lat || lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.gps = { lat: +lat.toFixed(6), lon: +lon.toFixed(6) }
  }
  return out
}
