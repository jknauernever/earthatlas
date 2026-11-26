// Mockup of the authenticator-code step as a centered dialog, drawn on the real localhost /shoreline page.
// node docs/mockups/unlock-dialog-mock.mjs <width> <height> <out.png> [error]
import { createRequire } from 'node:module'
const puppeteer = createRequire(new URL('../../package.json', import.meta.url).pathname)('puppeteer-core')
const [, , w, h, out, error] = process.argv
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage(); await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 2 })
await page.goto('http://localhost:5173/shoreline', { waitUntil: 'networkidle2', timeout: 90000 }); await new Promise((r) => setTimeout(r, 5000))
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Close')?.click())
await page.evaluate((error) => {
  const d = document.createElement('div')
  d.style.cssText = 'position:fixed;inset:0;z-index:2000;background:rgba(2,6,23,.55);display:flex;align-items:center;justify-content:center;padding:16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif'
  d.innerHTML = `
  <div style="background:#fff;color:#111827;border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.45);width:100%;max-width:380px;padding:24px 24px 20px;box-sizing:border-box">
    <div style="font-size:19px;font-weight:700;margin-bottom:6px">Enter your code to start editing</div>
    <div style="font-size:14.5px;line-height:1.45;color:#4b5563;margin-bottom:16px">Open your authenticator app and type the 6-digit code for EarthAtlas. Editing stays open for a while, then asks again.</div>
    <label style="display:block;font-size:13.5px;font-weight:600;margin-bottom:6px">6-digit code</label>
    <div style="height:52px;border:2px solid ${error ? '#b91c1c' : '#0f172a'};border-radius:10px;display:flex;align-items:center;justify-content:center;font:600 26px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.35em;padding-left:.35em;box-shadow:0 0 0 3px ${error ? 'rgba(185,28,28,.18)' : 'rgba(56,189,248,.45)'}">${error ? '' : '482<span style="display:inline-block;width:2px;height:28px;background:#0f172a;margin-left:2px"></span>'}</div>
    ${error ? '<div style="color:#b91c1c;font-size:13.5px;margin-top:8px">That code didn’t work. Codes change every 30 seconds; try the newest one.</div>' : ''}
    <div style="display:flex;gap:10px;margin-top:18px">
      <div style="flex:1;height:42px;border-radius:9px;background:#fff;border:1px solid #cbd5e1;color:#111827;font-size:15px;font-weight:600;display:flex;align-items:center;justify-content:center">Not now</div>
      <div style="flex:1.4;height:42px;border-radius:9px;background:#1e293b;color:#fff;font-size:15px;font-weight:600;display:flex;align-items:center;justify-content:center;opacity:.5">Start editing</div>
    </div>
    <div style="font-size:13px;color:#6b7280;margin-top:14px;text-align:center">Lost your phone? <span style="color:#0369a1;text-decoration:underline">Use a backup code</span></div>
  </div>`
  document.body.appendChild(d)
}, error)
await new Promise((r) => setTimeout(r, 800))
await page.screenshot({ path: out, type: 'png' })
await browser.close(); console.log('ok', out)
