import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(4000)
const measure = async (label) => {
  const t = await page.evaluate(() => new Promise((resolve) => {
    const times = []
    let last = performance.now()
    const tick = () => {
      const now = performance.now()
      times.push(Math.round(now - last))
      last = now
      if (times.length >= 5) resolve(times)
      else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }))
  console.log(label, JSON.stringify(t))
}
await page.evaluate(() => { window.__mc.store.getState().setCameraMode('street') })
await page.waitForTimeout(200)
await page.evaluate(() => window.__mc.stepCamera(300))
await page.waitForTimeout(500)
await measure('street-all')
await page.evaluate(() => { window.__mc.store.getState().toggleInhabitants() })
await page.waitForTimeout(300)
await measure('street-no-inh')
await page.evaluate(() => { window.__mc.store.getState().toggleVehicles() })
await page.waitForTimeout(300)
await measure('street-no-inh-no-veh')
await page.evaluate(() => { window.__mc.store.getState().toggleInhabitants(); window.__mc.store.getState().toggleVehicles() })
await browser.close()
