// Mockup (Josh 2026-11-19): a web link held in an entry's details shown as a labeled link button in the popup, and the
// importer choice that makes one. Drawn on the real localhost page: the real popup / importer are opened and only the
// proposed bits are injected into the page for the picture. Nothing is saved or imported.
// node docs/mockups/link-button-mock.mjs <cookie.json> <outDir>
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
const puppeteer = createRequire('/Users/jknauer/Projects/earthatlas/package.json')('puppeteer-core')
const [, , cookieFile, outDir] = process.argv
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const shot = async (page, sel) => { const el = await page.$(sel); return Buffer.from(await el.screenshot({ type: 'png' })).toString('base64') }
try {
  // ---- 1. popup, signed out: now vs proposed ----
  const page = await browser.newPage(); await page.setViewport({ width: 1300, height: 1000, deviceScaleFactor: 2 })
  await page.goto('http://localhost:5173/shoreline?entry=15', { waitUntil: 'networkidle2', timeout: 90000 }); await wait(9000)
  await page.evaluate(() => document.activeElement?.blur())
  const now = await shot(page, '.mapboxgl-popup-content')
  const mk = (variant) => page.evaluate((variant) => {
    const p = document.querySelector('.fp'), row = [...p.querySelectorAll('.fp-table tr')].find((r) => r.cells[0].textContent === 'Link' || r.cells[0].textContent === 'Project page')
    p.querySelector('[data-mock]')?.remove()
    if (variant === 'A') {
      row.remove()
      const d = document.createElement('div'); d.dataset.mock = '1'; d.style.margin = '2px 0 4px'
      d.innerHTML = '<a class="fp-btn" href="#" style="font-size:12.5px;padding:6px 12px">Project page on sanjuans.org &#8599;</a>'
      p.querySelector('.fp-details').before(d)
    } else {
      row.cells[0].textContent = 'Project page'
      row.cells[1].innerHTML = '<a href="#">sanjuans.org &#8599;</a>'
    }
  }, variant)
  await mk('B'); const b = await shot(page, '.mapboxgl-popup-content')
  await mk('A'); const a = await shot(page, '.mapboxgl-popup-content')
  await page.close()

  // ---- 2. importer match step (test admin; nothing imported) ----
  const pairs = JSON.parse(readFileSync(cookieFile, 'utf8'))
  const p2 = await browser.newPage(); await p2.setViewport({ width: 1400, height: 1000, deviceScaleFactor: 2 })
  await p2.evaluateOnNewDocument(() => { try { localStorage.setItem('ea.admin', '1') } catch {} })
  await p2.setCookie(...[...pairs, 'earthatlas.signed_in=1'].map((p) => { const i = p.indexOf('='); return { name: p.slice(0, i), value: p.slice(i + 1), domain: 'localhost', path: '/' } }))
  const click = (txt, sel = 'button') => p2.evaluate((txt, sel) => { const el = [...document.querySelectorAll(sel)].find((b) => b.textContent.trim().startsWith(txt) && b.offsetParent !== null && !b.disabled); el?.click(); return !!el }, txt, sel)
  await p2.goto('http://localhost:5173/shoreline', { waitUntil: 'networkidle2', timeout: 90000 }); await wait(4000)
  await click('Close'); await wait(400); await click('Edit this map'); await wait(5000)
  await click('TEST Nurdle', '[class*=collRow]'); await wait(500); await click('Import a file…'); await wait(2500)
  const input = await p2.waitForSelector('[aria-label="Import entries"] input[type=file]', { timeout: 30000 })
  await input.uploadFile('/Users/jknauer/Downloads/friends_restorationprojects.zip'); await wait(12000)
  await p2.evaluate(() => [...document.querySelectorAll('[aria-label="Layers in the file"] label')].find((x) => x.textContent.trim().startsWith('Friends_RestorationProjects')).querySelector('input').click()); await wait(300)
  console.log('to match:', await click('Next: match fields')); await wait(7000)
  console.log('injected:', await p2.evaluate(() => {
    const sel = document.querySelector('select[aria-label="Where LINK goes"]'); if (!sel) return false
    const o = document.createElement('option'); o.value = 'link'; o.textContent = 'Link button'; sel.insertBefore(o, sel.options[3]); sel.value = 'link'
    const lab = document.querySelector('input[aria-label="Label for LINK"]'); lab.setAttribute('value', 'Project page'); lab.value = 'Project page'
    const note = document.createElement('span'); note.textContent = 'web links in all 17'; note.style.cssText = 'font-size:12px;color:#6b7280;white-space:nowrap'
    lab.after(note)
    sel.closest('[class*=mapRow]').scrollIntoView({ block: 'center' }); return true
  })); await wait(400)
  const imp = Buffer.from(await p2.screenshot({ type: 'png' })).toString('base64')
  await p2.close()

  // ---- 3. one sheet ----
  const F = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif"
  const card = (t, sub, img, w) => `<div style="display:flex;flex-direction:column;gap:8px"><div style="font-size:15px;font-weight:700;color:#111827">${t}</div><div style="font-size:12.5px;color:#6b7280;max-width:${w}px;min-height:34px">${sub}</div><img src="data:image/png;base64,${img}" style="width:${w}px;border-radius:10px;box-shadow:0 2px 14px rgba(0,0,0,.22)"></div>`
  const sheet = await browser.newPage(); await sheet.setViewport({ width: 1180, height: 800, deviceScaleFactor: 2 })
  await sheet.setContent(`<body style="margin:0;padding:28px;background:#e5e7eb;font-family:${F}">
    <div style="font-size:19px;font-weight:700;margin-bottom:4px">Web links in an entry's details</div>
    <div style="font-size:13px;color:#4b5563;margin-bottom:20px">Mud Bay (Restoration Projects), as a visitor sees it. Real popup; only the link is changed.</div>
    <div style="display:flex;gap:28px;align-items:flex-start">
      ${card('Now', 'The full web address, as a row in the Details table.', now, 340)}
      ${card('A. Link button (recommended)', 'Says what it is and where it goes; sits right under the description. Leaves the Details table.', a, 340)}
      ${card('B. Named link in the table', 'Stays a Details row; the address is replaced by the site name.', b, 340)}
    </div></body>`)
  await sheet.screenshot({ path: `${outDir}/link-button-1-popup.png`, fullPage: true })
  await sheet.setContent(`<body style="margin:0;padding:28px;background:#e5e7eb;font-family:${F}">
    <div style="font-size:19px;font-weight:700;margin-bottom:4px">Importer, step 2: a column of web links</div>
    <div style="font-size:13px;color:#4b5563;margin-bottom:20px">New “Link button” choice, picked for you when every value in the column is a web address. The label is the button's wording.</div>
    <img src="data:image/png;base64,${imp}" style="width:1000px;border-radius:10px;box-shadow:0 2px 14px rgba(0,0,0,.22)"></body>`)
  await sheet.screenshot({ path: `${outDir}/link-button-2-importer.png`, fullPage: true })
} catch (e) { console.log('FAIL', e.message) }
await browser.close()
