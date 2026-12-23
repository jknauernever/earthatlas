/**
 * The catalog's layers as left-panel rows (src/components/panel): a switch, a legend and a source for each.
 * One list for every output's page, so the screen view and the dome's presenter panel cannot drift apart.
 */
import { DatasetRow, PanelGroup } from '../components/panel/index.js'
import { byGroup } from './layers/catalog.js'

export default function CatalogRows({ proof, styles: s }) {
  if (!proof?.catalog) return null
  // one wrapper, so a long name can wrap onto a second line here and never run under its switch
  return <div className={s.catalogRows}>{byGroup(proof.catalog).map((g) => (
    <PanelGroup key={g.id} title={g.label}>
      {g.layers.map((l) => (
        <DatasetRow key={l.id} storageKey={`globe.layer.${l.id}`} name={l.name} sub={l.sub} hue={l.hue}
          icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: l.iconSvg }} />}
          on={proof.isOn(l.id)} disabled={proof.isLoading(l.id)} onToggle={() => proof.setLayer(l.id, !proof.isOn(l.id))}
          status={proof.isLoading(l.id) ? <div className={s.status}>Loading…</div> : null}
          legend={(
            <div className={s.legend}>
              {l.legend && <><div className={s.legendBar} style={{ background: l.legend.gradient }} />
                <div className={s.legendScale}>{l.legend.ticks.map((t) => <span key={t}>{t}</span>)}</div></>}
              <div className={s.legendNote}>Source: <a href={l.source.url} target="_blank" rel="noopener noreferrer">{l.source.name}</a></div>
            </div>
          )} />
      ))}
    </PanelGroup>
  ))}</div>
}
