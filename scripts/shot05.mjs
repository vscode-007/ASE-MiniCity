// Re-capture the major-intersection shot (elevated street-mode framing).
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const OUT = new URL('../screenshots/', import.meta.url).pathname
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.setDefaultTimeout(300000)
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
const client = await page.context().newCDPSession(page)
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const rafs = await page.evaluate(() => new Promise((res) => {
  let n = 0
  setTimeout(() => res(n), 3000)
  const loop = () => { n++; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
}))
console.log('rAF health:', rafs)
if (rafs < 3) { await browser.close(); process.exit(2) }
await page.evaluate(() => window.__mc.store.getState().requestFocus([36, 26, -402], [0, 1.5, -358], 'street'))
const t0 = Date.now()
while (Date.now() - t0 < 8000) {
  if (await page.evaluate(() => !window.__mc.store.getState().cameraGoal)) break
  await page.waitForTimeout(200)
}
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(300))
console.log('cam', JSON.stringify(await page.evaluate(() => window.__mc.getCamera())))
await page.waitForTimeout(8000)
// fromSurface:false forces a renderer readback of the CURRENT state (no stale surface)
const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: false, captureBeyondViewport: false })
fs.writeFileSync(`${OUT}15-05-major-intersection.png`, Buffer.from(r.data, 'base64'))
console.log('✓ shot 15-05-major-intersection.png')
await browser.close()
