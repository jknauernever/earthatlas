/**
 * A subsite's published collections as rows in its left panel (the one panel standard): one DatasetRow per top-level
 * collection; collections nested inside it are on/off lines under it (a turndown once there are more than four),
 * with a third level indented under its parent. (i) holds the collection's own description.
 *
 * Props: tree (useCollections().tree), off (Set of collection ids turned off), onToggle(id), look ('list' to match a
 * list-look panel such as /shoreline), storagePrefix (turndown memory, e.g. 'shoreline.col'), zoom (the map's zoom:
 * a collection the map is zoomed out past says "shows from zoom N", like a zoom-limited dataset).
 */
import { DatasetRow, LegendToggleRow, LegendTurndown } from '../components/panel/index.js'
import { markerDataUri } from '../lib/markers.js'
import { renderLightMarkdown } from './lightMarkdown.js'
import { zoomGate } from './collections.js'

const Pin = ({ c, size = 18 }) => <img src={markerDataUri(c.pin)} alt="" width={c.pin.shape === 'pin' ? Math.round(size * 24 / 26) : size} height={size} style={{ display: 'inline-block', verticalAlign: -3 }} />
// Hidden collections (present only while someone is editing) are never listed in the panel
const live = (c) => c.children.filter((k) => !k.hidden)
const count = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`

/** One top-level collection as a panel row (pages that mix collections among their datasets draw these one by one). */
export function CollectionRow({ c, off, onToggle, look, storagePrefix = 'col', zoom }) {
  const gate = (k) => (zoom == null ? null : zoomGate(k, zoom))
  const line = (k, depth) => (
    <div key={k.id} style={depth ? { paddingLeft: depth * 14 } : undefined}>
      <LegendToggleRow on={!off.has(k.id)} onToggle={() => onToggle(k.id)} swatch={<Pin c={k} size={15} />}><span style={{ marginLeft: 5 }}>{`${k.name} (${k.total})${gate(k) && !gate(c) ? ` · ${gate(k)}` : ''}`}</span></LegendToggleRow>
      {live(k).map((x) => line(x, depth + 1))}
    </div>
  )
  const kids = live(c).map((k) => line(k, 0))
  const legend = !kids.length ? undefined
    : kids.length > 4
      ? <LegendTurndown storageKey={`${storagePrefix}.${c.id}.legend`} label={`Inside this collection (${live(c).filter((k) => !off.has(k.id)).length} of ${kids.length})`} flush>{kids}</LegendTurndown>
      : <div>{kids}</div>
  return (
    <DatasetRow look={look} storageKey={`${storagePrefix}.${c.id}`} name={c.name} hue={c.pin.color} icon={<Pin c={c} />}
      sub={gate(c) || (look === 'list' ? undefined : count(c.total))} on={!off.has(c.id)} onToggle={() => onToggle(c.id)} legend={legend}
      info={c.descriptionMd ? <span dangerouslySetInnerHTML={{ __html: renderLightMarkdown(c.descriptionMd) }} /> : undefined} />
  )
}

export default function CollectionRows({ tree, ...rest }) {
  if (!tree?.roots.length) return null
  return tree.roots.filter((c) => !c.hidden).map((c) => <CollectionRow key={c.id} c={c} {...rest} />)
}
