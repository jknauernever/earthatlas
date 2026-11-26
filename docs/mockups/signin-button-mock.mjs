// Mockup of the signed-out "Sign in" button, drawn on the real localhost /shoreline page (signed out, no cookies).
// It adds the same html class the signed-in avatar uses, so the right-edge controls move down exactly as they would.
// node docs/mockups/signin-button-mock.mjs <variant: icon|label> <width> <height> <out.png> [clip]
import { createRequire } from 'node:module'
const puppeteer = createRequire(new URL('../../package.json', import.meta.url).pathname)('puppeteer-core')
const [, , variant, w, h, out, clip] = process.argv
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', protocolTimeout: 240000,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage(); await page.setViewport({ width: +w, height: +h, deviceScaleFactor: 2 })
await page.goto('http://localhost:5173/shoreline', { waitUntil: 'networkidle2', timeout: 90000 }); await new Promise((r) => setTimeout(r, 5000))
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Close')?.click())
await page.evaluate((variant) => {
  document.documentElement.classList.add('ea-signed-in')
  const a = document.createElement('a')
  a.href = '#'; a.setAttribute('aria-label', 'Sign in'); a.title = 'Sign in'
  const person = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>'
  a.innerHTML = variant === 'label' ? `${person}<span>Sign in</span>` : person
  a.style.cssText = `position:fixed;top:8px;right:8px;z-index:1000;height:36px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:6px;
    ${variant === 'label' ? 'padding:0 14px 0 10px;border-radius:18px;' : 'width:36px;border-radius:50%;'}
    background:#fff;color:#0f172a;border:2px solid rgba(255,255,255,.9);box-shadow:0 1px 4px rgba(0,0,0,.35);text-decoration:none;
    font:600 14px -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;`
  document.body.appendChild(a)
}, variant)
await new Promise((r) => setTimeout(r, 1200))
const c = clip ? clip.split(',').map(Number) : null
await page.screenshot({ path: out, type: 'png', ...(c ? { clip: { x: c[0], y: c[1], width: c[2], height: c[3] } } : {}) })
await browser.close(); console.log('ok', out)
