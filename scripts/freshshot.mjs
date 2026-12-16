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
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store, null, { timeout: 60000 })
await page.waitForTimeout(9000)
console.log('state', JSON.stringify(await page.evaluate(() => {
  const s = window.__mc.store.getState()
  return { mode: s.cameraMode, sel: s.selectedDistrictId, tod: s.timeOfDay, url: location.search }
})))
await page.waitForTimeout(6000)
const client = await page.context().newCDPSession(page)
const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
fs.writeFileSync('screenshots/freshshot.png', Buffer.from(r.data, 'base64'))
console.log('written')
await browser.close()
