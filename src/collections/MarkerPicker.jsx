/**
 * Pick a collection's marker: color, shape, size and icon (src/lib/markers.js; icons: src/lib/markerIconLibrary.js, plus the
 * site's own glyphs). value = { pinColor, glyph, shape, size }; a missing part = "same as the collection it's inside"
 * (or the default, for a top-level collection). `inherit` = the marker spec those parts fall back to.
 */
import { useEffect, useMemo, useState } from 'react'
import { SHAPES, SIZES, sizeScale, markerDataUri, loadIconLibrary } from '../lib/markers.js'
import { DOT } from './collections.js'
import n from '../components/panel/NavAdmin.module.css'
import s from './Collections.module.css'

const SWATCHES = ['#d9480f', '#e67700', '#f59f00', '#2b8a3e', '#0c8599', '#1971c2', '#3b5bdb', '#7048e8', '#c2255c', '#e03131', '#495057', '#212529']

export default function MarkerPicker({ value, onChange, glyphs = {}, inherit }) {
  const [lib, setLib] = useState(null)
  const [group, setGroup] = useState(null)
  const [q, setQ] = useState('')
  useEffect(() => { loadIconLibrary().then(setLib) }, [])
  const set = (k, v) => onChange({ ...value, [k]: v ?? undefined })
  const iconOf = (g) => (!g ? inherit.icon : lib?.ICONS[g] ? { d: lib.ICONS[g].d, box: lib.ICON_BOX } : glyphs[g]?.spec || DOT)
  const spec = { shape: value.shape || inherit.shape, color: value.pinColor || inherit.color, icon: iconOf(value.glyph) }
  const size = value.size || inherit.size || 'm'

  const groups = useMemo(() => {
    const out = []
    const own = Object.entries(glyphs)
    if (own.length) out.push({ id: 'site', label: 'This site', icons: own.map(([id, g]) => ({ id, label: g.label, site: g.spec })) })
    for (const g of lib?.GROUPS || []) out.push({ id: g.id, label: g.label, icons: g.icons.map((id) => ({ id, label: lib.ICONS[id].label, d: lib.ICONS[id].d })) })
    return out
  }, [lib, glyphs])
  const query = q.trim().toLowerCase()
  const shown = query
    ? groups.flatMap((g) => g.icons).filter((i, k, all) => i.label.toLowerCase().includes(query) && all.findIndex((x) => x.id === i.id) === k)
    : (groups.find((g) => g.id === group) || groups[0])?.icons || []

  return (
    <div className={s.picker}>
      <div className={s.preview}>
        <img src={markerDataUri(spec)} alt="" height={Math.round(44 * sizeScale(size))} />
        <span className={n.note}>How it looks on the map</span>
      </div>

      <div className={n.field}>Color
        <div className={s.swatches}>
          {SWATCHES.map((c) => (
            <button key={c} type="button" className={`${s.swatch} ${spec.color === c ? s.on : ''}`} style={{ background: c }}
              aria-label={c} aria-pressed={spec.color === c} onClick={() => set('pinColor', c)} />
          ))}
          <label className={s.custom} title="Any color">
            <input type="color" className={n.color} value={spec.color} onChange={(e) => set('pinColor', e.target.value)} aria-label="Any color" />
          </label>
        </div>
      </div>

      <div className={n.field}>Shape
        <div className={s.shapes}>
          {SHAPES.map((sh) => (
            <button key={sh.id} type="button" className={`${s.shape} ${spec.shape === sh.id ? s.on : ''}`} title={sh.label} aria-label={sh.label}
              aria-pressed={spec.shape === sh.id} onClick={() => set('shape', sh.id)}>
              <img src={markerDataUri({ ...spec, shape: sh.id })} alt="" height={26} />
            </button>
          ))}
        </div>
      </div>

      <div className={n.field}>Size <span className={n.note}>(on the map)</span>
        <div className={s.shapes}>
          {SIZES.map((z) => (
            <button key={z.id} type="button" className={`${s.shape} ${s.sizeBtn} ${size === z.id ? s.on : ''}`} aria-pressed={size === z.id} onClick={() => set('size', z.id)}>
              <img src={markerDataUri(spec)} alt="" height={Math.round(26 * z.k)} />
              <span>{z.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className={n.field}>Icon
        <input className={n.input} type="search" placeholder={lib ? `Search ${Object.keys(lib.ICONS).length} icons…` : 'Loading icons…'} value={q} onChange={(e) => setQ(e.target.value)} />
        {!query && (
          <div className={s.groups}>
            {groups.map((g) => (
              <button key={g.id} type="button" className={`${s.chip} ${(group || groups[0]?.id) === g.id ? s.on : ''}`} onClick={() => setGroup(g.id)}>{g.label}</button>
            ))}
          </div>
        )}
        <div className={s.icons}>
          {shown.map((i) => (
            <button key={i.id} type="button" className={`${s.icon} ${value.glyph === i.id ? s.on : ''}`} title={i.label} aria-label={i.label}
              aria-pressed={value.glyph === i.id} onClick={() => set('glyph', i.id)}>
              {i.d
                ? <svg viewBox="0 0 256 256" width="18" height="18" aria-hidden="true"><path d={i.d} fill="currentColor" /></svg>
                : <img src={markerDataUri({ shape: 'circle', color: '#475569', icon: i.site })} alt="" width="20" height="20" />}
            </button>
          ))}
          {query && !shown.length && <span className={n.note}>No icon matches “{q}”.</span>}
        </div>
      </div>

      {(value.pinColor || value.glyph || value.shape || value.size) && (
        <button type="button" className={n.link} onClick={() => onChange({})}>
          {inherit.fromParent ? 'Use the same marker as the collection it’s inside' : 'Back to the default marker'}
        </button>
      )}
    </div>
  )
}
