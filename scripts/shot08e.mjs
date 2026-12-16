// 08 v6 — storefront with the most people around it, framed across the street.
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
  const people = city.people
  const shops = city.buildings.filter(
    (x) => x.districtId === 'commercial' && /Retail|Shopping|Restaurant|Kiosk|Entertainment|Hotel/.test(x.category),
  )
  let best = null, bestN = -1
  for (const s of shops) {
    let n = 0, px = 0, pz = 0
    for (const p of people) {
      if (Math.hypot(p.x - s.x, p.z - s.z) < 28) { n++; px += p.x; pz += p.z }
    }
    if (n > bestN) { bestN = n; best = { s, n, px: px / Math.max(n, 1), pz: pz / Math.max(n, 1) } }
  }
  const s = best.s
  const roads = city.roadLines
  let bd = Infinity, hit = null
  for (const l of roads) {
    if (l.axis === 'x') {
      const cx = Math.max(l.from, Math.min(l.to, s.x))
      const d = Math.hypot(cx - s.x, l.coord - s.z)
      if (d < bd) { bd = d; hit = { x: cx, z: l.coord, dx: 1, dz: 0, major: l.major } }
    } else {
      const cz = Math.max(l.from, Math.min(l.to, s.z))
      const d = Math.hypot(s.x - l.coord, cz - s.z)
      if (d < bd) { bd = d; hit = { x: l.coord, z: cz, dx: 0, dz: 1, major: l.major } }
    }
  }
  const half = hit.major ? 16 : 7
  const nx = -hit.dz, nz = hit.dx
  const side = (s.x - hit.x) * nx + (s.z - hit.z) * nz >= 0 ? 1 : -1
  // stand in the roadway between camera and shop so people+shop both face us
  const off = half * 0.45 * side
  const camX = hit.x + nx * off
  const camZ = hit.z + nz * off
  return {
    shop: { x: s.x, z: s.z, name: s.name, cat: s.category },
    peopleNear: best.n,
    pos: [camX, 2.4, camZ],
    target: [s.x, 3.2, s.z],
  }
})
console.log('plan', JSON.stringify(plan))
await page.evaluate(([p, t]) => window.__mc.store.getState().requestFocus(p, t, 'street'), [plan.pos, plan.target])
await settle()
console.log('cam', JSON.stringify(await page.evaluate(() => window.__mc.getCamera())))
await page.waitForTimeout(26000)
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.waitForTimeout(2500)
const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
fs.writeFileSync(`${OUT}15-08-commercial-street.png`, Buffer.from(r.data, 'base64'))
console.log('✓ shot 15-08-commercial-street.png')
await browser.close()
