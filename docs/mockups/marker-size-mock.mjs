// Mockup (Josh 2026-11-19): a Size choice in the collection marker picker. Drawn on the real localhost editor: the
// real picker is opened and only the proposed "Size" row (and three sample markers on the map) are injected for the
// picture. Nothing is saved.
// node docs/mockups/marker-size-mock.mjs <cookie.json> <outDir>
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const puppeteer = createRequire('/Users/jknauer/Projects/earthatlas/package.json')('puppeteer-core')
const [, , cookieFile, outDir] = process.argv
const pairs = JSON.parse(readFileSync(cookieFile, 'utf8'))
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage(); await page.setViewport({ width: 1400, height: 1000, deviceScaleFactor: 2 })
await page.evaluateOnNewDocument(() => { try { localStorage.setItem('ea.admin', '1') } catch {} })
await page.setCookie(...[...pairs, 'earthatlas.signed_in=1'].map((p) => { const i = p.indexOf('='); return { name: p.slice(0, i), value: p.slice(i + 1), domain: 'localhost', path: '/' } }))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const click = (txt, sel = 'button') => page.evaluate((txt, sel) => { const el = [...document.querySelectorAll(sel)].find((b) => b.textContent.trim().startsWith(txt) && b.offsetParent !== null && !b.disabled); el?.click(); return !!el }, txt, sel)
const b64 = async (clip) => Buffer.from(await page.screenshot({ type: 'png', clip })).toString('base64')
try {
  await page.goto('http://localhost:5173/shoreline', { waitUntil: 'networkidle2', timeout: 90000 }); await wait(5000)
  await click('Close'); await wait(400)
  // three sizes on the real map, using the Friends Projects marker from the panel
  const mapClip = await page.evaluate(() => {
    const src = [...document.querySelectorAll('img')].find((i) => i.src.startsWith('data:image/svg') && i.closest('[class*=panel]') && /Friends Projects/.test(i.parentElement?.parentElement?.textContent || ''))?.src
      || [...document.querySelectorAll('img')].filter((i) => i.src.startsWith('data:image/svg')).pop().src
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:560px;top:330px;width:560px;height:230px;z-index:5;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif'
    host.innerHTML = [['Small', 20, 70], ['Medium (today)', 26, 270], ['Large', 35, 470]].map(([t, h, x]) => {
      const dots = [[0, 60], [38, 96], [-30, 110]].map(([dx, dy]) => `<img src="${src}" style="position:absolute;left:${x + dx}px;top:${dy}px;height:${h}px;transform:translate(-50%,-100%);filter:drop-shadow(0 1px 2px rgba(0,0,0,.5))">`).join('')
      return `${dots}<div style="position:absolute;left:${x}px;top:170px;transform:translateX(-50%);background:rgba(15,23,42,.85);color:#fff;font-size:13px;font-weight:600;padding:3px 10px;border-radius:999px;white-space:nowrap">${t}</div>`
    }).join('')
    document.body.appendChild(host); window.__mock = host
    return { x: 540, y: 300, width: 600, height: 280 }
  }); await wait(400)
  const map = await b64(mapClip)
  await page.evaluate(() => window.__mock.remove())
  // the picker
  await click('Edit this map'); await wait(5000)
  await click('TEST Nurdle', '[class*=collRow]'); await wait(700)
  console.log('settings tab:', await click('Name, marker', '[role=tab], button')); await wait(1500)
  const clip = await page.evaluate(() => {
    const picker = document.querySelector('[class*=picker]'); if (!picker) return null
    const shapeField = [...picker.children].find((f) => f.textContent.trim().startsWith('Shape'))
    const src = picker.querySelector('[class*=preview] img').src
    const btnClass = shapeField.querySelector('button:not([aria-pressed="true"])').className, onClass = shapeField.querySelector('button[aria-pressed="true"]').className
    const f = document.createElement('div'); f.className = shapeField.className; f.textContent = 'Size'
    const row = document.createElement('div'); row.className = shapeField.querySelector('div').className; row.style.alignItems = 'stretch'
    row.innerHTML = [['Small', 20], ['Medium', 26], ['Large', 35]].map(([t, h], i) => `<button type="button" class="${i === 1 ? onClass : btnClass}" style="width:auto;height:auto;padding:6px 14px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px;min-width:74px"><img src="${src}" height="${h}" alt=""><span style="font-size:12.5px;font-weight:${i === 1 ? 700 : 500};color:#111827">${t}</span></button>`).join('')
    f.appendChild(row); shapeField.after(f)
    f.scrollIntoView({ block: 'center' })
    const r = picker.getBoundingClientRect(), fr = f.getBoundingClientRect()
    return { x: r.x - 16, y: Math.max(0, fr.y - 250), width: r.width + 32, height: 430 }
  }); await wait(500)
  console.log('picker clip:', JSON.stringify(clip))
  const pick = await b64(clip)
  const F = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"
  const sheet = await browser.newPage(); await sheet.setViewport({ width: 1340, height: 560, deviceScaleFactor: 2 })
  await sheet.setContent(`<body style="margin:0;padding:28px;background:#e5e7eb;font-family:${F}">
    <div style="font-size:19px;font-weight:700;margin-bottom:4px">Marker size for a collection</div>
    <div style="font-size:13px;color:#4b5563;margin-bottom:20px">A “Size” row in the marker picker, under Shape. Real editor and map; only the Size row and the sample markers are drawn in.</div>
    <div style="display:flex;gap:28px;align-items:flex-start">
      <div><div style="font-size:15px;font-weight:700;margin-bottom:8px">In the editor</div><img src="data:image/png;base64,${pick}" style="width:${Math.round(clip.width)}px;border-radius:10px;box-shadow:0 2px 14px rgba(0,0,0,.22)"></div>
      <div><div style="font-size:15px;font-weight:700;margin-bottom:8px">On the map</div><img src="data:image/png;base64,${map}" style="width:600px;border-radius:10px;box-shadow:0 2px 14px rgba(0,0,0,.22)"></div>
    </div></body>`)
  await sheet.screenshot({ path: `${outDir}/marker-size-1-mock.png`, fullPage: true })
} catch (e) { console.log('FAIL', e.message) }
await browser.close()
