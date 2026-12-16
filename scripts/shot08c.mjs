// 08 v4 — down-street framing like the successful residential shot.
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
  // busiest commercial street: most shopfronts along one road line
  const shops = city.buildings.filter(
    (x) => x.districtId === 'commercial' && /Retail|Shopping|Restaurant|Kiosk|Entertainment|Hotel/.test(x.category),
  )
  const lines = city.roadLines
  let best = null, bestScore = -1
  for (const l of lines) {
    const near = shops.filter((s) => {
      if (l.axis === 'x') return Math.abs(s.z - l.coord) < 34 && s.x >= l.from - 20 && s.x <= l.to + 20
      return Math.abs(s.x - l.coord) < 34 && s.z >= l.from - 20 && s.z <= l.to + 20
    })
    if (near.length > bestScore) { bestScore = near.length; best = { line: l, near } }
  }
  const { line, near } = best
  // centroid of the shop row
  const cx = near.reduce((a, s) => a + s.x, 0) / near.length
  const cz = near.reduce((a, s) => a + s.z, 0) / near.length
  // camera 46 m back along the road from the centroid, in the near lane
  const half = line.major ? 16 : 7
  const nx = line.axis === 'x' ? 0 : 1
  const nz = line.axis === 'x' ? 1 : 0
  const side = (cx - (line.axis === 'x' ? line.coord : line.coord)) !== 0 ? 1 : 1
  const along = 46
  const dx = line.axis === 'x' ? 1 : 0
  const dz = line.axis === 'x' ? 0 : 1
  const camX = cx - dx * along + nx * half * 0.3 * side
  const camZ = cz - dz * along + nz * half * 0.3 * side
  return {
    shops: near.length, sample: near[0]?.name,
    pos: [camX, 2.4, camZ],
    target: [cx + dx * 8, 3.0, cz + dz * 8],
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
