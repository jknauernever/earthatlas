/**
 * A small reader for Mapbox Vector Tiles: the lines of one layer, nothing else.
 *
 * The viewer needs line geometry to stroke onto a tile image, so this skips properties, points and polygons.
 * Format: https://github.com/mapbox/vector-tile-spec (protocol buffers; a tile holds layers, a layer holds
 * features, a feature's geometry is a run of MoveTo / LineTo commands with zigzag deltas).
 *
 *   const { extent, lines } = await readLines(arrayBuffer, 'tracks')
 *   // lines: Int32Array[] of x0, y0, x1, y1, ... in 0..extent, y down
 */

async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function varint(b, p) {
  let v = 0, shift = 0, byte
  do { byte = b[p.i++]; v += (byte & 0x7f) * 2 ** shift; shift += 7 } while (byte >= 0x80)
  return v
}
/** Walk the fields of one message; `on(field, wireType, start, end, value)` sees each one. */
function fields(b, start, end, on) {
  const p = { i: start }
  while (p.i < end) {
    const key = varint(b, p), field = Math.floor(key / 8), wire = key & 7
    if (wire === 0) on(field, wire, 0, 0, varint(b, p))
    else if (wire === 2) { const len = varint(b, p); on(field, wire, p.i, p.i + len, 0); p.i += len }
    else if (wire === 5) p.i += 4
    else if (wire === 1) p.i += 8
    else return                                          // a wire type the spec does not use
  }
}
const text = new TextDecoder()
const zigzag = (n) => (n >>> 1) ^ -(n & 1)

export async function readLines(buffer, layerName) {
  let b = new Uint8Array(buffer)
  if (b.length > 2 && b[0] === 0x1f && b[1] === 0x8b) b = await gunzip(b)
  const out = { extent: 4096, lines: [] }
  fields(b, 0, b.length, (field, wire, ls, le) => {
    if (field !== 3 || wire !== 2) return               // 3 = layer
    let name = ''
    const feats = []
    let extent = 4096
    fields(b, ls, le, (f, w, s, e, v) => {
      if (f === 1 && w === 2) name = text.decode(b.subarray(s, e))
      else if (f === 2 && w === 2) feats.push(s, e)
      else if (f === 5 && w === 0) extent = v
    })
    if (name !== layerName) return
    out.extent = extent
    for (let k = 0; k < feats.length; k += 2) {
      let type = 0, gs = 0, ge = 0
      fields(b, feats[k], feats[k + 1], (f, w, s, e, v) => {
        if (f === 3 && w === 0) type = v
        else if (f === 4 && w === 2) { gs = s; ge = e }
      })
      if (type !== 2 || ge <= gs) continue               // 2 = LINESTRING
      const p = { i: gs }
      let x = 0, y = 0, line = null
      while (p.i < ge) {
        const cmd = varint(b, p), id = cmd & 7
        let count = cmd >>> 3
        if (id === 1) {                                  // MoveTo starts a line
          while (count-- > 0) {
            x += zigzag(varint(b, p)); y += zigzag(varint(b, p))
            if (line && line.length >= 4) out.lines.push(Int32Array.from(line))
            line = [x, y]
          }
        } else if (id === 2) {
          while (count-- > 0) { x += zigzag(varint(b, p)); y += zigzag(varint(b, p)); line.push(x, y) }
        }
      }
      if (line && line.length >= 4) out.lines.push(Int32Array.from(line))
    }
  })
  return out
}
