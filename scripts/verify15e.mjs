// Final retake of shots 05-09: rAF health check + live-frame wait before capture.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const OUT = new URL('../screenshots/', import.meta.url).pathname

const launch = async () => {
  const browser = await pw.launch({
    executablePath: await sparticuz.executablePath(),
    args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
    headless: true,
    env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.setDefaultTimeout(300000)
  page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
  await page.waitForTimeout(8000)
  // rAF health: this launch must actually render
  const rafs = await page.evaluate(() => new Promise((res) => {
    let n = 0
    setTimeout(() => res(n), 3000)
    const loop = () => { n++; requestAnimationFrame(loop) }
    requestAnimationFrame(loop)
  }))
  console.log('rAF health:', rafs, rafs >= 3 ? 'OK' : 'DEAD — abort')
  if (rafs < 3) { await browser.close(); process.exit(2) }
  return { browser, page }
}
let { browser, page } = await launch()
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
// live-wait so a fresh frame with the new camera composites, then freeze+capture
const shot = async (name, liveWaitMs) => {
  await page.waitForTimeout(liveWaitMs)
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.waitForTimeout(2500)
  let err = null
  for (let a = 0; a < 3; a++) {
    try {
      const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
      fs.writeFileSync(`${OUT}${name}.png`, Buffer.from(r.data, 'base64'))
      err = null
      break
    } catch (e) {
      err = e
      console.log(`  retry ${name}: ${String(e).slice(0, 80)}`)
      await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
      await page.waitForTimeout(8000)
      await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
      await page.waitForTimeout(3000)
    }
  }
  if (err) throw err
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(500)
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

// 05 — interior junction (free mode, far target — no clamps)
console.log('— 05 intersection —')
await focus([72, 46, -438], [0, 2, -356], 'free')
await shot('15-05-major-intersection', 20000)

// 06 — street among people cluster
console.log('— 06 cluster —')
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
await shot('15-06-street-pedestrians', 25000)

// 07 — zebra: aim across the junction so the bars fill the frame
console.log('— 07 zebra —')
const j7 = await page.evaluate(() => {
  const cross = window.__mc.city.people.filter((p) => p.mode === 'cross')
  if (!cross.length) return null
  // junction of two majors nearest the most central crosser
  const majors = window.__mc.city.roadLines.filter((l) => l.major)
  const p0 = cross[Math.floor(cross.length / 2)]
  let best = null, bestD = Infinity
  for (const a of majors) {
    if (a.axis !== 'z') continue
    for (const b of majors) {
      if (b.axis !== 'x') continue
      const d = Math.hypot(a.coord - p0.x, b.coord - p0.z)
      if (d < bestD) { bestD = d; best = { x: a.coord, z: b.coord } }
    }
  }
  const near = cross.filter((p) => Math.hypot(p.x - best.x, p.z - best.z) < 45)
  return { ...best, crossers: near.length, sample: near[0] ?? p0 }
})
console.log('  zebra junction', JSON.stringify(j7))
if (j7) {
  await focus([j7.x + 15, 2.6, j7.z - 15], [j7.x - 4, 1.1, j7.z + 4], 'street')
  await shot('15-07-zebra-crossing', 25000)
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
  await shot('15-08-commercial-street', 25000)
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
  await shot('15-09-residential-street', 25000)
}

console.log('done')
await browser.close()
