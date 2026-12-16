/**
 * A website's own popup, as a picture for the headset's card and the dome's tag.
 *
 * Neither can show HTML, so the website's popup is laid out off screen, exactly as the website builds it (its HTML
 * and its own `mount`, which wires tabs, lists and the little map), and painted by the clip recorder's HTML painter
 * (lib/clipDomLayer.js). The card shown is the website's, not a second copy of it.
 */
const WIDTH = 512        // CSS px the popup is laid out at

export function createSiteCard(onChange) {
  let site = null        // { id, host, root, off, layer, els }

  function drop() {
    if (!site) return
    try { if (typeof site.off === 'function') site.off() } catch { /* the card's own cleanup */ }
    site.layer?.dispose(); site.host.remove(); site = null
  }

  /** The laid-out popup for a reading card, or null when the card has no website HTML. `ready` once it can paint. */
  function of(f) {
    const sec = f?.reading ? f.sections?.[0] : null
    if (!sec?.html) { drop(); return null }
    if (site?.id === f.id) return site
    drop()
    const host = document.createElement('div')
    host.setAttribute('aria-hidden', 'true')
    host.style.cssText = `position:fixed;left:-30000px;top:0;width:${WIDTH}px;pointer-events:none;`
    const root = document.createElement('div')
    root.className = 'ea-site-card ea-vr-card'
    root.style.cssText = `background:#fff;color:#111827;padding:14px;box-sizing:border-box;width:${WIDTH}px;`
    root.innerHTML = sec.html
    host.appendChild(root); document.body.appendChild(host)
    let off = null
    try { off = sec.mount?.(root) } catch { /* the card still shows without its tabs wired */ }
    const mine = site = { id: f.id, host, root, off, layer: null, els: [], get ready() { return !!this.layer } }
    import('../../lib/clipDomLayer.js')
      .then((m) => { if (site === mine) { mine.layer = m.createDomLayer(host, '.ea-vr-card'); onChange?.() } })
      .catch(() => {})
    return site
  }

  /** The popup's height in picture pixels at `k` picture pixels to a CSS pixel. */
  const height = (k = 2) => (site ? Math.ceil(site.root.offsetHeight * k) : 0)

  /**
   * Paint the popup into `ctx` from picture row `fromY`, `k` pixels to a CSS pixel. Returns what can be pressed:
   * [{ id, x, y, w, h }] in picture pixels of the whole popup; id is `choose:n` for a "What's here" row, else `dom:n`.
   */
  function paint(ctx, k = 2, fromY = 0) {
    if (!site?.layer) return []
    try { site.layer.draw(ctx, site.host, 0, fromY / k, k) } catch { /* drawn again on the next pass */ }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1
    const hr = site.host.getBoundingClientRect()
    site.els = [...site.root.querySelectorAll('button, [role="tab"], [data-fp-pick]')].filter((e) => e.offsetParent)
    return site.els.map((e, n) => {
      const r = e.getBoundingClientRect()
      return { id: e.dataset.fpPick != null ? `choose:${e.dataset.fpPick}` : `dom:${n}`, x: (r.left - hr.left) * k, y: (r.top - hr.top) * k, w: r.width * k, h: r.height * k }
    })
  }

  /** Press one of the popup's own tabs or buttons (`dom:n`). */
  function press(id) { site?.els?.[Number(id.slice(4))]?.click(); onChange?.(); setTimeout(() => onChange?.(), 250) }

  return { of, drop, paint, press, height, get on() { return !!site } }
}
