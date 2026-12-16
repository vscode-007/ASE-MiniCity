import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 500 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store, null, { timeout: 60000 })
await page.waitForTimeout(6000)
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await page.waitForTimeout(500)
await page.evaluate(() => window.__mc.stepCamera(400))
console.log('focus?', await page.evaluate(() => document.hasFocus()), 'active:', await page.evaluate(() => document.activeElement?.tagName))
const c0 = await page.evaluate(() => window.__mc.getCamera())
// synthetic keydown
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })))
await page.waitForTimeout(150)
await page.evaluate(() => window.__mc.stepCamera(600))
const c1 = await page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })); return window.__mc.getCamera() })
console.log('synthetic move:', Math.hypot(c1.pos[0]-c0.pos[0], c1.pos[2]-c0.pos[2]).toFixed(2))
// playwright keydown
const d0 = await page.evaluate(() => window.__mc.getCamera())
await page.keyboard.down('KeyW')
await page.waitForTimeout(300)
await page.evaluate(() => window.__mc.stepCamera(600))
await page.keyboard.up('KeyW')
const d1 = await page.evaluate(() => window.__mc.getCamera())
console.log('pw move:', Math.hypot(d1.pos[0]-d0.pos[0], d1.pos[2]-d0.pos[2]).toFixed(2))
// count real frames during 2s
const rafs = await page.evaluate(() => new Promise((res) => { let n=0; setTimeout(()=>res(n),2000); const l=()=>{n++;requestAnimationFrame(l)}; requestAnimationFrame(l) }))
console.log('rAFs in 2s:', rafs)
await browser.close()
