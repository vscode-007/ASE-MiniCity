// Retake shots 01/05/06/07/08/09 using CDP Page.captureScreenshot
// (Playwright's screenshot helper stalls on the throttled rAF loop).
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
const focus = async (pos, target, mode) => {
  await page.evaluate(([p, t, m]) => window.__mc.store.getState().requestFocus(p, t, m), [pos, target, mode])
  await settle()
  const cam = await page.evaluate(() => window.__mc.getCamera())
  const d = Math.hypot(cam.pos[0] - pos[0], cam.pos[1] - pos[1], cam.pos[2] - pos[2])
  console.log(`  cam ${JSON.stringify(cam.pos)} Δ${d.toFixed(1)}m`)
}
const cdpShot = async (name, frameWaitMs = 12000) => {
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(50))
  await page.waitForTimeout(frameWaitMs) // let the final frame composite
  let err = null
  for (let a = 0; a < 3; a++) {
    try {
      const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false, optimizeForSpeed: false })
      fs.writeFileSync(`${OUT}${name}.png`, Buffer.from(r.data, 'base64'))
      err = null
      break
    } catch (e) {
      err = e
      console.log(`  retry ${name} (${a + 1}): ${String(e).slice(0, 100)}`)
      await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
      await page.waitForTimeout(4000)
      await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
      await page.waitForTimeout(frameWaitMs)
    }
  }
  if (err) throw err
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(600)
  console.log(`✓ shot ${name}.png`)
}
const nearestStreetCam = (x, z, eye, aimY) =>
  page.evaluate(([px, pz, ey, ay]) => {
    const roads = window.__mc.city.roadLines
    let best = Infinity, hit = null
    for (const l of roads) {
      if (l.axis === 'x') {
        const cx = Math.max(l.from, Math.min(l.to, px))
        const d = Math.hypot(cx - px, l.coord - pz)
        if (d < best) { best = d; hit = { x: cx, z: l.coord, dx: 1, dz: 0, major: l.major } }
      } else {
        const cz = Math.max(l.from, Math.min(l.to, pz))
        const d = Math.hypot(px - l.coord, cz - pz)
        if (d < best) { best = d; hit = { x: l.coord, z: cz, dx: 0, dz: 1, major: l.major } }
      }
    }
    const half = hit.major ? 16 : 7
    const nx = -hit.dz, nz = hit.dx
    const side = (px - hit.x) * nx + (pz - hit.z) * nz >= 0 ? 1 : -1
    const off = half + 3.4
    return { pos: [hit.x + nx * off * side, ey, hit.z + nz * off * side], target: [px, ay, pz] }
  }, [x, z, eye, aimY])

await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(10000) // full environment settle before any capture

// 01 — overview
console.log('— 01 overview —')
await settle(1500)
await cdpShot('15-01-metro-overview', 45000)

// 05 — interior junction, district mode
console.log('— 05 intersection —')
await focus([72, 46, -438], [0, 2, -356], 'district')
await cdpShot('15-05-major-intersection', 30000)

// 06 — street among people cluster
console.log('— 06 people cluster —')
const g = await page.evaluate(() => {
  const people = window.__mc.city.people
  let best = null, bestN = 0
  for (let i = 0; i < people.length; i += 7) {
    const p = people[i]
    if (p.mode === 'cross') continue
    let n = 0, sx = 0, sz = 0
    for (const q of people) {
      if (Math.abs(q.x - p.x) < 30 && Math.abs(q.z - p.z) < 30) { n++; sx += q.x; sz += q.z }
    }
    if (n > bestN) { bestN = n; best = { x: sx / n, z: sz / n, n } }
  }
  return best
})
console.log('  cluster', JSON.stringify(g))
await focus([g.x + 3, 2.0, g.z - 10], [g.x, 1.5, g.z + 4], 'street')
await cdpShot('15-06-street-pedestrians', 18000)

// 07 — zebra crossing
console.log('— 07 zebra —')
const c = await page.evaluate(() => {
  const cross = window.__mc.city.people.filter((p) => p.mode === 'cross')
  if (!cross.length) return null
  const groups = new Map()
  for (const p of cross) {
    const key = `${Math.round(p.x / 40)}:${Math.round(p.z / 40)}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(p)
  }
  let bestK = null, bestN = 0
  for (const [k, v] of groups) if (v.length > bestN) { bestN = v.length; bestK = k }
  const list = groups.get(bestK)
  return {
    x: list.reduce((a, p) => a + p.x, 0) / list.length,
    z: list.reduce((a, p) => a + p.z, 0) / list.length,
    n: list.length,
  }
})
console.log('  crossing', JSON.stringify(c))
if (c) {
  await focus([c.x + 7, 2.2, c.z - 7], [c.x, 1.2, c.z], 'street')
  await cdpShot('15-07-zebra-crossing', 18000)
}

// 08 — commercial storefront
console.log('— 08 commercial —')
const b = await page.evaluate(() => {
  const shops = window.__mc.city.buildings.filter(
    (x) => x.districtId === 'commercial' && /Retail|Shopping|Restaurant|Kiosk/.test(x.category),
  )
  shops.sort((a, c2) => Math.hypot(a.x, a.z + 200) - Math.hypot(c2.x, c2.z + 200))
  const s = shops[0]
  return { x: s.x, z: s.z, name: s.name, cat: s.category }
})
console.log('  shop', JSON.stringify(b))
{
  const g2 = await nearestStreetCam(b.x, b.z, 2.3, 3.4)
  await focus(g2.pos, g2.target, 'street')
  await cdpShot('15-08-commercial-street', 18000)
}

// 09 — residential street
console.log('— 09 residential —')
const h = await page.evaluate(() => {
  const houses = window.__mc.city.buildings.filter((x) => x.style === 'house')
  let best = null, bestN = 0
  for (let i = 0; i < houses.length; i += 5) {
    const p = houses[i]
    let n = 0, sx = 0, sz = 0
    for (const q of houses) {
      if (Math.abs(q.x - p.x) < 80 && Math.abs(q.z - p.z) < 80) { n++; sx += q.x; sz += q.z }
    }
    if (n > bestN) { bestN = n; best = { x: sx / n, z: sz / n, n } }
  }
  return best
})
console.log('  house block', JSON.stringify(h))
{
  const g3 = await nearestStreetCam(h.x, h.z, 2.3, 3.2)
  await focus(g3.pos, g3.target, 'street')
  await cdpShot('15-09-residential-street', 18000)
}

console.log('done')
await browser.close()
