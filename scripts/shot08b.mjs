// 08 v3 — shopfront row next to a signalised major junction (traffic + people + storefronts).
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
const settle = async (extraMs = 800) => {
  const t0 = Date.now()
  while (Date.now() - t0 < 8000) {
    if (await page.evaluate(() => !window.__mc.store.getState().cameraGoal)) break
    await page.waitForTimeout(200)
  }
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(300))
  if (!(await page.evaluate(() => !window.__mc.store.getState().cameraGoal))) throw new Error('camera did not settle')
  await page.waitForTimeout(extraMs)
}
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const plan = await page.evaluate(() => {
  const city = window.__mc.city
  const majors = city.roadLines.filter((l) => l.major)
  const shops = city.buildings.filter(
    (x) => x.districtId === 'commercial' && /Retail|Shopping|Restaurant|Kiosk|Entertainment|Hotel/.test(x.category),
  )
  // shop nearest to a major×major junction
  let best = null, bestD = Infinity, bestJ = null
  for (const s of shops) {
    for (const a of majors) {
      if (a.axis !== 'z') continue
      for (const b of majors) {
        if (b.axis !== 'x') continue
        const jx = a.coord, jz = b.coord
        if (jx < a.from || jx > a.to || jz < b.from || jz > b.to) continue
        const d = Math.hypot(s.x - jx, s.z - jz)
        if (d < bestD) { bestD = d; best = s; bestJ = { x: jx, z: jz } }
      }
    }
  }
  // camera: 34 m along the z-major from the junction, in the near lane, looking at the shop
  const dir = best.z > bestJ.z ? -1 : 1 // approach from the far side
  const camX = bestJ.x + 5.5 // offset toward the shop side of the median
  const camZ = bestJ.z + 34 * dir
  return {
    shop: { x: best.x, z: best.z, name: best.name, cat: best.category },
    junction: bestJ, dist: bestD.toFixed(1),
    pos: [camX, 2.5, camZ],
    target: [best.x, 3.4, best.z],
  }
})
console.log('plan', JSON.stringify(plan))
await page.evaluate(([p, t]) => window.__mc.store.getState().requestFocus(p, t, 'street'), [plan.pos, plan.target])
await settle()
console.log('cam', JSON.stringify(await page.evaluate(() => window.__mc.getCamera())))
await page.waitForTimeout(26000) // let traffic + crossers drift into frame
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.waitForTimeout(2500)
const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
fs.writeFileSync(`${OUT}15-08-commercial-street.png`, Buffer.from(r.data, 'base64'))
console.log('✓ shot 15-08-commercial-street.png')
await browser.close()
