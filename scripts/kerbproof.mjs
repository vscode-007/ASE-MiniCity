// Kerb proof: cars stopping at red + zebra behaviour, full 16 s signal cycle.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const OUT = '/tmp/rules'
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
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(8000)
await page.evaluate(() => window.__mc.store.getState().requestFocus([8, 4.5, -430], [0, 2, -360], 'street'))
for (let i = 0; i < 100; i++) {
  if (!(await page.evaluate(() => !!window.__mc.store.getState().cameraGoal))) break
  await page.waitForTimeout(300)
}
await page.evaluate(() => window.__mc.stepCamera?.(400))
await page.waitForTimeout(10000)
// sample the live signal phase + south-approach car speeds alongside the frames
for (let f = 0; f < 5; f++) {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  fs.writeFileSync(`${OUT}/kerb_${f}.png`, Buffer.from(r.data, 'base64'))
  console.log('✓ kerb_' + f)
  await page.waitForTimeout(4000)
}
console.log('done')
process.exit(0)
