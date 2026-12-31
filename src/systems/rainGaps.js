/**
 * Radars misread the rain right around themselves. NOAA's totals show it as a small patch of far too much rain: beside the coastal
 * radar near Copalis Beach, WA, 10 inches in 3 days (2026-12-30) where the land around got 1 to 2. The bake blanks only the very
 * worst cells (drop_spikes in scripts/bake-wet-ground.py), which leaves a hole with a ring of bad readings around it. This takes
 * the ring out too. Nothing is put in its place: the map marks the patch as having no good reading.
 */
const MOST_CELLS = 80 // a bigger blank is the edge of radar coverage, not a bad patch
const REACH = 3       // cells the ring may extend past the blank
const FAR = 9         // cells around it that say what is normal there
const TOO_HIGH = 1.5  // times the normal rain

/** Blanks the rings in one frame (bytes = square root of millimeters times q) and returns the patches, as lists of cell numbers. */
export function clearBadPatches(bytes, w, h) {
  const seen = new Uint8Array(bytes.length), patches = []
  for (let k = 0; k < bytes.length; k++) {
    if (bytes[k] || seen[k]) continue
    const cells = [k]
    let edge = false
    seen[k] = 1
    for (let n = 0; n < cells.length; n++) {
      const c = cells[n], x = c % w, y = (c / w) | 0
      if (!x || !y || x === w - 1 || y === h - 1) { edge = true; continue }
      for (const m of [c - 1, c + 1, c - w, c + w]) if (!bytes[m] && !seen[m]) { seen[m] = 1; cells.push(m) }
    }
    if (edge || cells.length > MOST_CELLS) continue
    const xs = cells.map((c) => c % w), ys = cells.map((c) => (c / w) | 0), around = []
    for (let y = Math.max(0, Math.min(...ys) - FAR); y <= Math.min(h - 1, Math.max(...ys) + FAR); y++) {
      for (let x = Math.max(0, Math.min(...xs) - FAR); x <= Math.min(w - 1, Math.max(...xs) + FAR); x++) if (bytes[y * w + x]) around.push(bytes[y * w + x])
    }
    if (!around.length) continue
    const limit = around.sort((a, b) => a - b)[around.length >> 1] * Math.sqrt(TOO_HIGH)
    let front = cells.slice()
    for (let r = 0; r < REACH; r++) {
      const next = []
      for (const c of front) for (const dy of [-w, 0, w]) for (const dx of [-1, 0, 1]) {
        const m = c + dy + dx
        if (bytes[m] > limit) { bytes[m] = 0; seen[m] = 1; next.push(m) }
      }
      cells.push(...next)
      front = next
    }
    patches.push(cells)
  }
  return patches
}

/** The patches' cells carried smoothly across from their edges, only so the outlines around one don't pile up on it. */
export function bridge(g, W, H, holes) {
  const open = new Set(holes)
  while (open.size) {
    const done = []
    for (const k of open) {
      const x = k % W, y = (k / W) | 0
      let s = 0, n = 0
      for (let yy = Math.max(0, y - 1); yy <= Math.min(H - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(W - 1, x + 1); xx++) {
        const m = yy * W + xx
        if (!open.has(m)) { s += g[m]; n++ }
      }
      if (n) done.push([k, s / n])
    }
    if (!done.length) return
    for (const [k, v] of done) { g[k] = v; open.delete(k) }
  }
}
