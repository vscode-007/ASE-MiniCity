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
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const client = await page.context().newCDPSession(page)
// move to street mode at a known spot
await page.evaluate(() => window.__mc.store.getState().requestFocus([690.7, 2, -642.4], [687, 1.5, -636], 'street'))
await page.waitForTimeout(12000)
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(300))
console.log('state', JSON.stringify(await page.evaluate(() => {
  const s = window.__mc.store.getState()
  return { mode: s.cameraMode, sel: s.selectedDistrictId, goal: !!s.cameraGoal }
})))
const r1 = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
fs.writeFileSync('screenshots/surf_true.png', Buffer.from(r1.data, 'base64'))
const r2 = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: false })
fs.writeFileSync('screenshots/surf_false.png', Buffer.from(r2.data, 'base64'))
console.log('done')
await browser.close()
