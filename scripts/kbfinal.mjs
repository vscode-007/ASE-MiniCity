import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.setDefaultTimeout(300000)
const errors = []
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
const ok = (name, cond, detail = '') => console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(7000)
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await page.waitForTimeout(500)
await page.evaluate(() => window.__mc.stepCamera(500))
const c0 = await page.evaluate(() => window.__mc.getCamera())
ok('street mode at pedestrian height', c0.pos[1] >= 2 && c0.pos[1] <= 12, `y=${c0.pos[1]}`)
// Shift+W sprint for 14s — several throttled frames must accumulate
await page.keyboard.down('ShiftLeft')
await page.keyboard.down('KeyW')
for (let i = 0; i < 14; i++) {
  await page.waitForTimeout(1000)
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(50))
}
await page.keyboard.up('KeyW')
await page.keyboard.up('ShiftLeft')
await page.waitForTimeout(400)
const c1 = await page.evaluate(() => window.__mc.getCamera())
const moved = Math.hypot(c1.pos[0] - c0.pos[0], c1.pos[2] - c0.pos[2])
ok('WASD (+Shift sprint) moves the street camera', moved > 1.5, `moved ${moved.toFixed(1)} m`)
// Q for 12s
await page.keyboard.down('KeyQ')
for (let i = 0; i < 12; i++) {
  await page.waitForTimeout(1000)
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(50))
}
await page.keyboard.up('KeyQ')
await page.waitForTimeout(400)
const c2 = await page.evaluate(() => window.__mc.getCamera())
ok('Q/E changes street camera height', Math.abs(c2.pos[1] - c1.pos[1]) > 0.3, `${c1.pos[1]}→${c2.pos[1]}`)
ok('no console/page errors', errors.length === 0, errors.length ? errors.slice(0, 3).join(' | ') : 'clean')
await browser.close()
