// Mockup: all map editing in one dialog, drawn on the real localhost /shoreline page with its real collections.
// node docs/mockups/edit-dialog-mock.mjs <screen: collections|place> <out.png>
import { createRequire } from 'node:module'
const puppeteer = createRequire(new URL('../../package.json', import.meta.url).pathname)('puppeteer-core')
const [, , screen, out] = process.argv
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage(); await page.setViewport({ width: 1400, height: 860, deviceScaleFactor: 2 })
// 'entry': every dataset off, so the crop used for the dialog's own map is a plain aerial (a single-purpose map)
const OFF = screen === 'entry' ? '&off=kelp%2Ceelgrass%2Cparcels%2Cbuildings%2Cfish%2Cherring%2Cfdoc%2Cfpot%2Cgeology%2Carmor%2Cdocks%2Cbuoys%2Cramps%2Crailway%2Cgroins%2Cpilings&coff=7%2C8' : ''
await page.goto('http://localhost:5173/shoreline?lat=48.5349&lng=-123.0092&z=12.2' + OFF, { waitUntil: 'networkidle2', timeout: 90000 }); await new Promise((r) => setTimeout(r, 14000))
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Close')?.click())
// 'entry': a crop of the real map (around Friday Harbor) stands in for the small map inside the dialog
const mapShot = screen === 'entry' ? await page.screenshot({ type: 'jpeg', quality: 85, encoding: 'base64', clip: { x: 930, y: 440, width: 420, height: 330 } }) : null
await page.evaluate((screen, mapShot) => {
  const F = '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif'
  const btn = (t, primary, extra = '') => `<span style="display:inline-flex;align-items:center;height:34px;padding:0 14px;border-radius:8px;font-size:14px;font-weight:600;${primary ? 'background:#1e293b;color:#fff;border:1px solid #1e293b' : 'background:#fff;color:#111827;border:1px solid #cbd5e1'};${extra}">${t}</span>`
  const d = document.createElement('div')
  if (screen === 'place') {
    d.style.cssText = `position:fixed;left:50%;top:20px;transform:translateX(-50%);z-index:2000;font-family:${F};background:#fff;color:#111827;border-radius:12px;box-shadow:0 10px 36px rgba(0,0,0,.45);padding:12px 14px 12px 18px;display:flex;align-items:center;gap:14px`
    d.innerHTML = `<div><div style="font-size:15px;font-weight:700">Click the map where “TEST Friday Harbor waterfront” belongs</div><div style="font-size:13px;color:#4b5563;margin-top:2px">Drag the pin to adjust. The editor comes back when you’re done.</div></div>${btn('Cancel')}${btn('Use this spot', true)}`
    const pin = document.createElement('div')
    pin.style.cssText = 'position:fixed;left:930px;top:505px;z-index:1999;width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#f59e0b;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.5)'
    document.body.appendChild(pin)
    document.body.appendChild(d); return
  }
  const tab = (t, on) => `<div style="padding:9px 12px;border-radius:8px;font-size:14.5px;font-weight:${on ? 700 : 500};${on ? 'background:#e2e8f0;color:#0f172a' : 'color:#374151'}">${t}</div>`
  const row = (t, sub, on, indent = 0, badge = '') => `<div style="padding:9px 10px 9px ${10 + indent}px;border-radius:8px;${on ? 'background:#eff6ff;box-shadow:inset 3px 0 0 #2563eb' : ''}"><div style="font-size:14px;font-weight:600;color:#111827">${t}${badge}</div><div style="font-size:12.5px;color:#6b7280;margin-top:1px">${sub}</div></div>`
  const entry = (t, photos, last) => `<div style="display:flex;align-items:center;gap:10px;padding:10px 12px;${last ? '' : 'border-bottom:1px solid #e5e7eb'}"><div style="flex:1;font-size:14px;font-weight:600;color:#111827">${t}</div><div style="font-size:13px;color:#6b7280;width:80px">${photos}</div><span style="font-size:13.5px;color:#0369a1;text-decoration:underline">Edit</span></div>`
  const field = (l, v) => `<div style="flex:1"><div style="font-size:13px;font-weight:600;margin-bottom:5px">${l}</div><div style="height:38px;border:1px solid #cbd5e1;border-radius:8px;display:flex;align-items:center;padding:0 10px;font-size:14px;color:#111827">${v}</div></div>`
  const detail = screen !== 'entry' ? null : `
      <div style="flex:1;padding:16px 22px;overflow:hidden">
        <div style="font-size:13.5px;color:#0369a1;text-decoration:underline;margin-bottom:8px">← TEST Nurdle Collection Projects</div>
        <div style="font-size:17px;font-weight:700;margin-bottom:12px">Edit entry</div>
        <div style="display:flex;gap:20px">
          <div style="flex:1;display:flex;flex-direction:column;gap:12px">
            ${field('Title', 'TEST Friday Harbor waterfront')}
            <div><div style="font-size:13px;font-weight:600;margin-bottom:5px">Description</div><div style="height:74px;border:1px solid #cbd5e1;border-radius:8px"></div></div>
            <div><div style="font-size:13px;font-weight:600;margin-bottom:5px">Photos (2)</div><div style="display:flex;gap:8px"><div style="width:64px;height:48px;border-radius:6px;background:#cbd5e1"></div><div style="width:64px;height:48px;border-radius:6px;background:#cbd5e1"></div><div style="width:64px;height:48px;border-radius:6px;border:1.5px dashed #94a3b8;display:flex;align-items:center;justify-content:center;font-size:20px;color:#64748b">+</div></div></div>
            <div><div style="font-size:13px;font-weight:600;margin-bottom:5px">Details</div><span style="font-size:13.5px;color:#0369a1;text-decoration:underline">+ Add a detail line</span></div>
          </div>
          <div style="width:330px">
            <div style="font-size:13px;font-weight:600;margin-bottom:5px">Location</div>
            <div style="height:38px;border:1px solid #cbd5e1;border-radius:8px;display:flex;align-items:center;gap:8px;padding:0 10px;font-size:14px;color:#9ca3af;margin-bottom:8px"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7280" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>Search an address or place…</div>
            <div style="position:relative;height:230px;border-radius:10px;overflow:hidden;border:1px solid #cbd5e1;background:url(data:image/jpeg;base64,${mapShot}) center/cover">
              <div style="position:absolute;left:50%;top:50%;width:26px;height:26px;margin:-30px 0 0 -13px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#2563eb;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.5)"></div>
              <div style="position:absolute;right:8px;top:8px;background:#fff;border-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.35);font-size:18px;font-weight:700;line-height:28px;width:28px;text-align:center">+<div style="border-top:1px solid #e5e7eb">−</div></div>
            </div>
            <div style="font-size:12.5px;color:#6b7280;margin-top:6px">Search above, click a spot, or move the map under the pin.</div>
            <div style="display:flex;gap:8px;margin-top:8px">${field('Latitude', '48.53490')}${field('Longitude', '-123.00920')}</div>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:14px">${btn('Cancel')}${btn('Save entry', true)}</div>
      </div>`
  d.style.cssText = `position:fixed;inset:0;z-index:2000;background:rgba(2,6,23,.55);display:flex;align-items:center;justify-content:center;padding:24px;font-family:${F}`
  d.innerHTML = `
  <div style="background:#fff;color:#111827;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.45);width:1040px;height:680px;display:flex;flex-direction:column;overflow:hidden">
    <div style="display:flex;align-items:center;padding:16px 20px;border-bottom:1px solid #e5e7eb">
      <div style="flex:1"><div style="font-size:19px;font-weight:700">Edit this map</div><div style="font-size:13px;color:#6b7280;margin-top:2px">Salish Sea Explorer: Shoreline Ecosystems · changes reach visitors within about a minute</div></div>
      ${btn('Done', true)}
    </div>
    <div style="flex:1;display:flex;min-height:0">
      <div style="width:170px;padding:14px 10px;border-right:1px solid #e5e7eb;background:#f8fafc;display:flex;flex-direction:column;gap:2px">
        ${tab('Collections', true)}${tab('Map panel')}${tab('People')}${tab('Trash')}
      </div>
      <div style="width:290px;padding:14px 10px;border-right:1px solid #e5e7eb;display:flex;flex-direction:column;gap:2px">
        <div style="font-size:12px;font-weight:700;letter-spacing:.05em;color:#6b7280;padding:0 10px 6px">COLLECTIONS</div>
        ${row('TEST Nurdle Collection Projects', '2 entries · 1 collection inside', true)}
        ${row('TEST Lopez Island sites', '1 entry', false, 18)}
        <div style="margin:10px 10px 0">${btn('+ New collection')}</div>
      </div>
      ${detail || `      <div style="flex:1;padding:18px 22px;overflow:hidden">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px"><div style="flex:1;font-size:17px;font-weight:700">TEST Nurdle Collection Projects</div>${btn('Move up')}${btn('Move down')}${btn('Remove', false, 'color:#b91c1c')}</div>
        <div style="display:flex;gap:14px;margin-bottom:14px">${field('Name', 'TEST Nurdle Collection Projects')}<div style="width:150px"><div style="font-size:13px;font-weight:600;margin-bottom:5px">Marker</div><div style="height:38px;border:1px solid #cbd5e1;border-radius:8px;display:flex;align-items:center;gap:8px;padding:0 10px;font-size:14px"><span style="width:20px;height:20px;border-radius:50%;background:#2563eb;border:2px solid #fff;box-shadow:0 0 0 1px #94a3b8"></span>Change…</div></div></div>
        <div style="display:flex;gap:14px;margin-bottom:18px">${field('Source name', '<span style="color:#9ca3af">Who this data comes from</span>')}${field('Source link', '<span style="color:#9ca3af">https://</span>')}</div>
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px"><div style="flex:1;font-size:15px;font-weight:700">Entries (2)</div>${btn('Import a file…')}${btn('+ Add entry', true)}</div>
        <div style="border:1px solid #e5e7eb;border-radius:10px">
          ${entry('TEST Friday Harbor waterfront', '2 photos')}
          ${entry('TEST QA entry from the editor', '1 photo', true)}
        </div>
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:22px">${btn('Save changes', true, 'opacity:.5')}</div>
      </div>`}
    </div>
  </div>`
  document.body.appendChild(d)
}, screen, mapShot)
await new Promise((r) => setTimeout(r, 800))
await page.screenshot({ path: out, type: 'png' })
await browser.close(); console.log('ok', out)
