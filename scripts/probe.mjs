// Quick visual probe: console errors + 2 screenshots (overview + street).
import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'

const OUT = 'screenshots'
fs.mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [
    ...sparticuz.args,
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
  ],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 300))
})
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))

await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(4500)

const state = await page.evaluate(() => {
  const s = window.__mc.store.getState()
  const c = window.__mc.getCamera?.()
  const city = window.__mc.city
  return {
    cam: c,
    mode: s.cameraMode,
    showInh: s.showInhabitants,
    showVeh: s.showVehicles,
    buildings: city.buildings?.length,
    people: city.people?.length,
    vehicles: city.vehicles?.length,
    intersections: city.intersections?.length,
    busStops: city.busStops?.length,
    benches: city.benches?.length,
    signs: city.signs?.length,
    stalls: city.parkingStalls?.length,
    night: s.timeOfDay ?? s.dayNight ?? '?',
  }
})
console.log('[state]', JSON.stringify(state))

const shot = async (name) => {
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(30))
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 240000 })
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(300)
  console.log(`✓ ${name}.png`)
}
await shot('probe_overview')

// street mode
await page.evaluate(() => {
  const s = window.__mc.store.getState()
  s.setCameraMode('street')
})
await page.waitForTimeout(300)
await page.evaluate(() => window.__mc.stepCamera(240))
await page.waitForTimeout(1200)
const cam2 = await page.evaluate(() => window.__mc.getCamera())
console.log('[street cam]', JSON.stringify(cam2))
await shot('probe_street')

// move closer to the ground: press E a few frames via keyboard events
await page.evaluate(() => {
  const s = window.__mc.store.getState()
  // request a tighter street goal: pan target closer
  const c = window.__mc.getCamera()
  void s
  void c
})
console.log('[errors]', errors.length ? errors.slice(0, 12).join(' | ') : 'none')
await browser.close()
