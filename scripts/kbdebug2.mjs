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
// install an event spy
await page.evaluate(() => {
  window.__keysSeen = []
  window.addEventListener('keydown', (e) => window.__keysSeen.push(e.code))
})
// freeze/unfreeze cycle like a shot
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.waitForTimeout(1500)
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
await page.waitForTimeout(1500)
const rafs = await page.evaluate(() => new Promise((res) => { let n = 0; setTimeout(() => res(n), 2000); const l = () => { n++; requestAnimationFrame(l) }; requestAnimationFrame(l) }))
console.log('rAFs after freeze cycle:', rafs)
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await page.waitForTimeout(400)
await page.evaluate(() => window.__mc.stepCamera(400))
const c0 = await page.evaluate(() => window.__mc.getCamera())
await page.keyboard.down('KeyW')
await page.waitForTimeout(3000)
const cMid = await page.evaluate(() => window.__mc.getCamera())
await page.keyboard.up('KeyW')
console.log('keysSeen:', await page.evaluate(() => window.__keysSeen))
console.log('move during 3s hold (real frames only):', Math.hypot(cMid.pos[0]-c0.pos[0], cMid.pos[2]-c0.pos[2]).toFixed(2), 'y', c0.pos[1], '→', cMid.pos[1])
await browser.close()
