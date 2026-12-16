// Top-down + kerb views of a major junction to inspect paving/zebra/cars.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const OUT = '/tmp/junc'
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
const settle = async (pos, tgt, mode) => {
  await page.evaluate(([p, t, m]) => window.__mc.store.getState().requestFocus(p, t, m), [pos, tgt, mode])
  for (let i = 0; i < 100; i++) {
    if (!(await page.evaluate(() => !!window.__mc.store.getState().cameraGoal))) break
    await page.waitForTimeout(300)
  }
  await page.evaluate(() => window.__mc.stepCamera?.(400))
  await page.waitForTimeout(12000)
}
const cap = async (name) => {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64'))
  console.log('✓', name, JSON.stringify(await page.evaluate(() => window.__mc.getCamera())))
}
// 1) top-down over major junction (0,-360)
await settle([0, 120, -300], [0, 0, -360], 'street')
await cap('topdown')
// 2) kerb view at junction south arm
await settle([10, 4, -420], [0, 1.5, -360], 'street')
await cap('kerb')
await browser.close()
