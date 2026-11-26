// Mockup: the importer taking several layers of one file at once (Josh 2026-11-17). Dialog styling copied from
// src/collections/EditDialog.module.css + Collections.module.css (.light). Layer names, counts, columns and the
// sample row are the real ones from friends_restorationprojects.zip.
// node docs/mockups/import-layers-mock.mjs <outDir>
import { createRequire } from 'node:module'
const puppeteer = createRequire(new URL('../../package.json', import.meta.url).pathname)('puppeteer-core')
const out = process.argv[2]
const F = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"
const note = (t, x = '') => `<span style="font-size:13px;color:#6b7280;${x}">${t}</span>`
const btn = (t, kind = 'plain') => `<span style="display:inline-flex;align-items:center;height:${kind === 'small' ? 30 : 36}px;padding:0 ${kind === 'small' ? 12 : 16}px;border-radius:8px;font-size:14px;font-weight:600;white-space:nowrap;${kind === 'primary' ? 'background:#1e293b;color:#fff;border:1px solid #1e293b' : 'background:#fff;color:#111827;border:1px solid #cbd5e1'}">${t}</span>`
const check = (on, off = false) => `<span style="flex-shrink:0;width:16px;height:16px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#fff;${off ? 'background:#f1f5f9;border:1.5px solid #cbd5e1' : on ? 'background:#2563eb;border:1.5px solid #2563eb' : 'background:#fff;border:1.5px solid #94a3b8'}">${on ? '✓' : ''}</span>`
const radio = (on) => `<span style="flex-shrink:0;width:16px;height:16px;border-radius:50%;box-sizing:border-box;border:${on ? '5px solid #2563eb' : '1.5px solid #94a3b8'};background:#fff;display:inline-block"></span>`
const input = (v, w = 250) => `<span style="display:inline-flex;align-items:center;height:32px;width:${w}px;box-sizing:border-box;padding:0 9px;border:1px solid #cbd5e1;border-radius:7px;font-size:13.5px;color:#111827;background:#fff">${v}</span>`
const select = (v, w = 150, warn = false) => `<span style="display:inline-flex;align-items:center;justify-content:space-between;height:32px;width:${w}px;box-sizing:border-box;padding:0 9px;border:${warn ? '2px solid #b91c1c' : '1px solid #cbd5e1'};border-radius:7px;font-size:13.5px;color:#111827;background:#fff">${v}<span style="color:#6b7280;font-size:10px">▼</span></span>`
const steps = (on) => `<div style="display:flex;gap:6px;font-size:13px;margin-bottom:14px">${['File and layers', 'Match fields', 'Check and import'].map((t, i) => `<div style="flex:1;border-top:3px solid ${i + 1 <= on ? '#0284c7' : '#e2e8f0'};padding-top:5px;color:${i + 1 === on ? '#111827' : i + 1 < on ? '#6b7280' : '#9ca3af'};font-weight:${i + 1 === on ? 600 : 400}">${i + 1} · ${t}</div>`).join('')}</div>`
const LAYERS = [
  ['Friends_RestorationProjects', '17 points', 'Restoration Projects', true],
  ['FriendsRestorationProjects_ExportTable', '17 rows, no locations', null, false],
  ['Friends_In_and_OverWaterProjects', '22 points', 'In and Over Water Projects', true],
  ['Friends_RiparianProjects', '1 point', 'Riparian Projects', true],
  ['Friends_ProtectionProjects', '5 points', 'Protection Projects', true],
]
const s1 = `${steps(1)}
  <div style="border:1.5px dashed #94a3b8;border-radius:10px;padding:14px 16px;display:flex;flex-direction:column;gap:5px">
    <div style="font-size:13.5px;color:#374151"><span style="border:1px solid #9ca3af;border-radius:4px;padding:2px 8px;background:#f3f4f6;color:#111">Choose File</span> friends_restorationprojects.zip</div>
    <strong style="font-size:15px">friends_restorationprojects.zip</strong>${note('5 layers found. The file is read here in your browser; only the entries you import are saved.')}</div>
  <div style="display:flex;align-items:baseline;gap:12px;margin:16px 0 8px"><strong style="font-size:14.5px">Which layers?</strong><span style="font-size:13.5px;color:#0369a1;text-decoration:underline">Select all 4 with locations</span><span style="font-size:13.5px;color:#0369a1;text-decoration:underline">Clear</span></div>
  <div style="border:1px solid #e5e7eb;border-radius:10px">
    <div style="display:grid;grid-template-columns:1fr 290px;gap:12px;padding:8px 12px;font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#6b7280;border-bottom:1px solid #e5e7eb"><span>Layer in the file</span><span>Goes into a collection named</span></div>
    ${LAYERS.map(([n, c, name, ok], i) => `<div style="display:grid;grid-template-columns:1fr 290px;gap:12px;align-items:center;padding:9px 12px;${i < 4 ? 'border-bottom:1px solid #f1f5f9;' : ''}${ok ? '' : 'opacity:.55'}">
      <span style="display:flex;align-items:center;gap:9px;font-size:14px">${check(ok, !ok)}<span>${n} ${note(c)}</span></span>
      ${ok ? input(name, 290) : note('can’t be imported: no locations')}</div>`).join('')}
  </div>
  <div style="margin-top:16px;display:flex;flex-direction:column;gap:8px;font-size:14px">
    <strong style="font-size:14.5px">Where do they go?</strong>
    <span style="display:flex;gap:9px;align-items:center">${radio(true)}<span>Each layer becomes its own collection inside <b>Friends Special Data</b></span></span>
    <span style="display:flex;gap:9px;align-items:center">${radio(false)}<span>Put all the entries straight into <b>Friends Special Data</b></span></span>
  </div>
  <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px">${btn('Next: match fields for 4 layers', 'primary')}</div>`
const tabRow = (n, sub, state, on) => `<div style="padding:9px 10px;border-radius:8px;${on ? 'background:#eff6ff;box-shadow:inset 3px 0 0 #2563eb' : ''}"><div style="font-size:13.5px;font-weight:600;color:#111827">${n}</div><div style="font-size:12.5px;margin-top:2px;color:${state === 'ok' ? '#15803d' : '#b45309'}">${state === 'ok' ? '✓ ' : '● '}${sub}</div></div>`
const mrow = (k, v, to, extra = '', auto = false, warn = false) => `<div style="display:grid;grid-template-columns:24% 26% 1fr;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid #f1f5f9;font-size:13.5px"><span style="font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#374151">${k}</span><span style="color:#6b7280">${v}</span><span style="display:flex;gap:6px;align-items:center">${select(to, 150, warn)}${extra}${auto ? '<span style="font-size:11px;color:#15803d">matched by name</span>' : ''}</span></div>`
const s2 = `${steps(2)}
  <div style="display:flex;gap:18px">
    <div style="width:230px;flex-shrink:0;display:flex;flex-direction:column;gap:2px">
      <div style="font-size:11px;font-weight:700;letter-spacing:.05em;color:#6b7280;text-transform:uppercase;padding:0 10px 6px">4 layers</div>
      ${tabRow('Restoration Projects', '17 points · fields matched', 'ok')}
      ${tabRow('In and Over Water Projects', '22 points · needs a title', 'warn', true)}
      ${tabRow('Riparian Projects', '1 point · fields matched', 'ok')}
      ${tabRow('Protection Projects', '5 points · fields matched', 'ok')}
    </div>
    <div style="flex:1;min-width:0">
      <div style="font-size:15px;font-weight:700">In and Over Water Projects ${note('Friends_In_and_OverWaterProjects · 22 points · 6 columns', 'font-weight:400')}</div>
      <div style="font-size:13px;color:#6b7280;margin:4px 0 8px">Where each column goes. We matched the obvious ones; check them.</div>
      <div style="display:grid;grid-template-columns:24% 26% 1fr;gap:8px;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#6b7280;font-weight:600;padding-bottom:5px;border-bottom:1px solid #e5e7eb"><span>Column</span><span>First value</span><span>Goes to</span></div>
      ${mrow('ISLAND', 'Lopez', 'Detail line', input('Island', 110))}
      ${mrow('OWNER', 'Kimmich', 'Not imported', '', false, true)}
      ${mrow('HABITAT_TYPE', 'Eelgrass Restoration', 'Detail line', input('Habitat type', 110))}
      ${mrow('PROJECT_TYPE', 'Mooring Buoy Upgrade', 'Detail line', input('Project type', 110))}
      ${mrow('DESCRIPTION', '<i>empty</i>', 'Description', '', true)}
      ${mrow('AMOUNT', '1', 'Detail line', input('Amount', 110))}
      <div style="font-size:13.5px;color:#b91c1c;margin-top:10px">This layer has no NAME column. Pick the column that holds each entry’s title.</div>
      <div style="display:flex;gap:8px;justify-content:space-between;align-items:center;margin-top:16px">${btn('Back', 'small')}<span style="display:flex;gap:10px;align-items:center">${note('1 of 4 layers still needs a title')}${btn('Next: check 45 entries', 'primary').replace('background:#1e293b', 'opacity:.45;background:#1e293b')}</span></div>
    </div>
  </div>`
const sum = (n, c, into) => `<div style="display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid #f1f5f9;font-size:14px"><span style="flex:1;font-weight:600">${into}</span>${note(n)}<span style="width:90px;text-align:right">${c}</span></div>`
const s3 = `${steps(3)}
  <div style="background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:10px 12px;font-size:13.5px;display:flex;flex-direction:column;gap:4px">
    <strong>What happens</strong>
    <span>✓ 45 new entries from 4 layers</span>
    <span>✓ 4 new collections inside <b>Friends Special Data</b>, one per layer, all hidden</span>
    <span>✓ Everything stays hidden until you add it to the map</span>
    <span>✓ Undo moves the whole import, all 4 layers, to the Trash in one step</span>
  </div>
  <div style="border:1px solid #e5e7eb;border-radius:10px;margin-top:12px">
    <div style="display:flex;gap:10px;padding:8px 12px;font-size:11px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:#6b7280;border-bottom:1px solid #e5e7eb"><span style="flex:1">New collection</span><span>From layer</span><span style="width:90px;text-align:right">Entries</span></div>
    ${sum('Friends_RestorationProjects', '17', 'Restoration Projects')}${sum('Friends_In_and_OverWaterProjects', '22', 'In and Over Water Projects')}${sum('Friends_RiparianProjects', '1', 'Riparian Projects')}${sum('Friends_ProtectionProjects', '5', 'Protection Projects').replace('border-bottom:1px solid #f1f5f9;', '')}
  </div>
  <div style="font-size:13px;color:#6b7280;margin-top:10px">Entries need a photo before visitors see them; until then they show “needs a photo” in the Entries list.</div>
  <div style="display:flex;gap:8px;justify-content:space-between;margin-top:16px">${btn('Back', 'small')}${btn('Import 45 entries', 'primary')}</div>`
const tab = (t, on) => `<div style="padding:9px 12px;border-radius:8px;font-size:14.5px;font-weight:${on ? 700 : 400};${on ? 'background:#e2e8f0;color:#0f172a' : 'color:#374151'}">${t}</div>`
const html = (body, label) => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#334155;font-family:${F};padding:26px 24px 24px">
  <div style="color:#e2e8f0;font-size:15px;font-weight:600;margin-bottom:12px">${label}</div>
  <div style="width:1080px;background:#fff;color:#111827;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.45);overflow:hidden">
    <div style="display:flex;align-items:center;padding:14px 20px;border-bottom:1px solid #e5e7eb"><div style="flex:1"><div style="font-size:19px;font-weight:700">Edit this map</div><div style="font-size:13px;color:#6b7280;margin-top:2px">Salish Sea Explorer: Shoreline Ecosystems · changes reach visitors within about a minute</div></div>${btn('Done', 'primary')}</div>
    <div style="display:flex"><div style="width:168px;flex-shrink:0;padding:14px 10px;border-right:1px solid #e5e7eb;background:#f8fafc;display:flex;flex-direction:column;gap:2px">${tab('Collections', true)}${tab('Map panel')}${tab('People')}${tab('Trash')}</div>
      <div style="flex:1;padding:18px 22px 22px;min-width:0"><div style="font-size:13.5px;color:#0369a1;text-decoration:underline;margin-bottom:8px">← Friends Special Data</div>
        <div style="font-size:17px;font-weight:700;margin-bottom:12px">Import entries ${note('into Friends Special Data', 'font-weight:400')}</div>${body}</div></div></div></body>`
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' })
const page = await browser.newPage(); await page.setViewport({ width: 1128, height: 400, deviceScaleFactor: 2 })
for (const [name, body, label] of [['1-layers', s1, 'Mockup 1 of 3 · Step 1: tick the layers you want'], ['2-match', s2, 'Mockup 2 of 3 · Step 2: match fields, one layer at a time'], ['3-check', s3, 'Mockup 3 of 3 · Step 3: one check, one import']]) {
  await page.setContent(html(body, label))
  await page.screenshot({ path: `${out}/import-layers-${name}.png`, fullPage: true })
}
await browser.close()
