// Decisive: does the rendered output track camera changes?
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
import crypto from 'node:crypto'
const OUT = '/tmp/ft'
fs.mkdirSync(OUT, { recursive: true })
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
const cdp = await page.context().newCDPSession(page)
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store, null, { timeout: 60000 })
await page.waitForTimeout(9000)
const cap = async (name) => {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  const buf = Buffer.from(r.data, 'base64')
  fs.writeFileSync(`${OUT}/${name}.png`, buf)
  console.log(name, 'md5', crypto.createHash('md5').update(buf).digest('hex').slice(0, 10), 'bytes', buf.length,
    'cam', JSON.stringify(await page.evaluate(() => window.__mc.getCamera())))
}
await cap('C1_overview')
// move to a very different camera
await page.evaluate(() => window.__mc.store.getState().requestFocus([-600, 300, -900], [0, 0, -300], 'free'))
for (let i = 0; i < 60; i++) {
  const goal = await page.evaluate(() => !!window.__mc.store.getState().cameraGoal)
  if (!goal) break
  await page.waitForTimeout(500)
}
await page.waitForTimeout(6000)
await cap('C2_moved')
// ground-level street spot
await page.evaluate(() => window.__mc.store.getState().requestFocus([10, 5.2, -120], [10, 2.4, -60], 'street'))
for (let i = 0; i < 60; i++) {
  const goal = await page.evaluate(() => !!window.__mc.store.getState().cameraGoal)
  if (!goal) break
  await page.waitForTimeout(500)
}
await page.waitForTimeout(6000)
await cap('C3_street')
await browser.close()
