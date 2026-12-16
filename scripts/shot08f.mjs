// 08 v7 — Dunbar Galleria (4 people nearby) from 45 m back along the street.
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
  const s = city.buildings.find((b) => b.name === 'Dunbar Galleria')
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
  const along = 44
  const camX = hit.x - hit.dx * along + nx * half * 0.4 * side
  const camZ = hit.z - hit.dz * along + nz * half * 0.4 * side
  const people = city.people.filter((p) => Math.hypot(p.x - s.x, p.z - s.z) < 30).length
  return {
    shop: { x: s.x, z: s.z, name: s.name },
    hit: { axis: hit.dx ? 'x' : 'z', major: hit.major, coord: hit.dx ? hit.z : hit.x },
    peopleNear: people,
    pos: [camX, 2.4, camZ],
    target: [s.x - hit.dx * 4, 3.4, s.z - hit.dz * 4],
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
