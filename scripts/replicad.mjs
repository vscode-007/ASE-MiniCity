import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.setDefaultTimeout(300000)
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
const client = await page.context().newCDPSession(page) // like verify15d: before goto
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(10000)
const settle = async (extraMs = 800) => {
  const t0 = Date.now()
  while (Date.now() - t0 < 8000) {
    if (await page.evaluate(() => !window.__mc.store.getState().cameraGoal)) break
    await page.waitForTimeout(200)
  }
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(300))
  await page.waitForTimeout(extraMs)
}
await settle(1500)
console.log('state', JSON.stringify(await page.evaluate(() => {
  const s = window.__mc.store.getState()
  return { mode: s.cameraMode, sel: s.selectedDistrictId, goal: !!s.cameraGoal, freeze: s.debugFreeze, cam: window.__mc.getCamera() }
})))
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(50))
await page.waitForTimeout(45000)
const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false, optimizeForSpeed: false })
fs.writeFileSync('screenshots/replica.png', Buffer.from(r.data, 'base64'))
console.log('written')
await browser.close()
