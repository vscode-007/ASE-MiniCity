import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(4500)
// choose a static person (idle/talk/phone) in a clear spot
const p = await page.evaluate(() => {
  const c = window.__mc.city
  const cand = c.people.filter((x) => x.mode === 'idle' || x.mode === 'phone' || x.mode === 'talk')
  cand.sort((a, b) => Math.abs(a.x) - Math.abs(b.x))
  const pick = cand.find((x) => Math.abs(x.x) > 10 && Math.abs(x.x) < 25) ?? cand[0]
  return { x: pick.x, z: pick.z, mode: pick.mode, rot: pick.rot }
})
console.log('person:', JSON.stringify(p))
// camera 5.5m in front of the person (their facing direction), eye 1.6
const dirX = Math.cos(p.rot)
const dirZ = -Math.sin(p.rot)
const camX = p.x + dirX * 5.5
const camZ = p.z + dirZ * 5.5
await page.evaluate(([px, pz, cx, cz]) => {
  window.__mc.store.getState().requestFocus([cx, 1.6, cz], [px, 1.25, pz], 'street')
}, [p.x, p.z, camX, camZ])
await page.waitForTimeout(200)
await page.evaluate(() => window.__mc.stepCamera(900))
await page.waitForTimeout(400)
console.log('cam:', JSON.stringify(await page.evaluate(() => window.__mc.getCamera())))
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(30))
await page.waitForTimeout(250)
await page.screenshot({ path: 'screenshots/person_close.png', timeout: 240000 })
console.log('✓ person_close')
await browser.close()
