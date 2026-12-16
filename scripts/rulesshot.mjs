// Verify: junction geometry (no bands/medians through it) + signal obedience.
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
const settle = async (pos, tgt, mode) => {
  await page.evaluate(([p, t, m]) => window.__mc.store.getState().requestFocus(p, t, m), [pos, tgt, mode])
  for (let i = 0; i < 100; i++) {
    if (!(await page.evaluate(() => !!window.__mc.store.getState().cameraGoal))) break
    await page.waitForTimeout(300)
  }
  await page.evaluate(() => window.__mc.stepCamera?.(400))
  await page.waitForTimeout(10000)
}
const cap = async (name) => {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.data, 'base64'))
  console.log('✓', name)
}
// topdown over junction (0,-360): geometry check + 4 frames over ~7 s of signal cycle
await settle([0, 120, -300], [0, 0, -360], 'street')
for (let f = 0; f < 4; f++) {
  await cap(`top_${f}`)
  await page.waitForTimeout(2200)
}
// kerb view from the south arm: cars approaching / stopping at the crossing
await settle([8, 4.5, -430], [0, 2, -360], 'street')
for (let f = 0; f < 3; f++) {
  await cap(`kerb_${f}`)
  await page.waitForTimeout(2600)
}
console.log('done')
process.exit(0)
