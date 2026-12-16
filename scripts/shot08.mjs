// 08 storefront — down-street perspective so the frame includes road + people + shopfronts.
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
  const shops = window.__mc.city.buildings.filter(
    (x) => x.districtId === 'commercial' && /Retail|Shopping|Restaurant|Kiosk|Entertainment|Hotel/.test(x.category),
  )
  const pref = shops.filter((x) => x.category === 'Retail Store' || x.category === 'Restaurant')
  const pool = pref.length ? pref : shops
  // pick a shop close to a major road (busy frontage), mid-list for variety
  pool.sort((a, b) => Math.abs(a.x) + Math.abs(a.z + 200) - (Math.abs(b.x) + Math.abs(b.z + 200)))
  const s = pool[Math.min(3, pool.length - 1)]
  // nearest road
  const roads = window.__mc.city.roadLines
  let best = Infinity, hit = null
  for (const l of roads) {
    if (l.axis === 'x') {
      const cx = Math.max(l.from, Math.min(l.to, s.x))
      const d = Math.hypot(cx - s.x, l.coord - s.z)
      if (d < best) { best = d; hit = { x: cx, z: l.coord, dx: 1, dz: 0, major: l.major, from: l.from, to: l.to } }
    } else {
      const cz = Math.max(l.from, Math.min(l.to, s.z))
      const d = Math.hypot(s.x - l.coord, cz - s.z)
      if (d < best) { best = d; hit = { x: l.coord, z: cz, dx: 0, dz: 1, major: l.major, from: l.from, to: l.to } }
    }
  }
  const half = hit.major ? 16 : 7
  const nx = -hit.dz, nz = hit.dx
  const side = (s.x - hit.x) * nx + (s.z - hit.z) * nz >= 0 ? 1 : -1
  // stand 36 m back ALONG the road, in the near lane, looking at the shop
  const along = 36
  const back = -1 // look back toward the shop
  const camX = hit.x + hit.dx * along * back + nx * half * 0.35 * side
  const camZ = hit.z + hit.dz * along * back + nz * half * 0.35 * side
  return {
    shop: { x: s.x, z: s.z, name: s.name, cat: s.category, prefCount: pref.length },
    pos: [camX, 2.4, camZ],
    target: [s.x, 3.2, s.z],
  }
})
console.log('plan', JSON.stringify(plan))
await page.evaluate(([p, t]) => window.__mc.store.getState().requestFocus(p, t, 'street'), [plan.pos, plan.target])
await settle()
const cam = await page.evaluate(() => window.__mc.getCamera())
console.log('cam', JSON.stringify(cam.pos))
await page.waitForTimeout(22000)
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.waitForTimeout(2500)
const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
fs.writeFileSync(`${OUT}15-08-commercial-street.png`, Buffer.from(r.data, 'base64'))
console.log('✓ shot 15-08-commercial-street.png')
await browser.close()
