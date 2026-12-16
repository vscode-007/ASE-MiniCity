// Final pass: reframe shots 05/06/08/09 from guaranteed-clear positions,
// then run the toggle + keyboard acceptance checks.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const OUT = new URL('../screenshots/', import.meta.url).pathname
const results = []
const ok = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond })
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.setDefaultTimeout(300000)
const errors = []
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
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
const shot = async (name, liveWaitMs = 20000) => {
  await page.waitForTimeout(liveWaitMs)
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.waitForTimeout(2500)
  const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
  fs.writeFileSync(`${OUT}${name}.png`, Buffer.from(r.data, 'base64'))
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(500)
  console.log(`✓ shot ${name}.png`)
}
/** camera standing in the roadway (never inside a building), looking at (x,z) */
const roadCam = (x, z, eye, aimY, laneFrac = 0.35) =>
  page.evaluate(([px, pz, ey, ay, lf]) => {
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
    const off = half * lf * side // inside the carriageway, never in a building
    return { pos: [hit.x + nx * off, ey, hit.z + nz * off], target: [px, ay, pz] }
  }, [x, z, eye, aimY, laneFrac])

await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const rafs = await page.evaluate(() => new Promise((res) => {
  let n = 0
  setTimeout(() => res(n), 3000)
  const loop = () => { n++; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
}))
console.log('rAF health:', rafs)
if (rafs < 3) { console.log('DEAD render loop'); await browser.close(); process.exit(2) }

// 05 — elevated oblique over the signalised junction (street mode allows height)
console.log('— 05 junction —')
await focus([36, 26, -402], [0, 1.5, -358], 'street')
await shot('15-05-major-intersection', 22000)

// 06 — bus stop with the densest group of people
console.log('— 06 bus-stop crowd —')
const stop = await page.evaluate(() => {
  const stops = window.__mc.city.busStops
  const people = window.__mc.city.people
  let best = null, bestN = 0
  for (const s of stops) {
    let n = 0, sx = 0, sz = 0
    for (const p of people) {
      if (Math.hypot(p.x - s.x, p.z - s.z) < 18) { n++; sx += p.x; sz += p.z }
    }
    if (n > bestN) { bestN = n; best = { x: sx / n, z: sz / n, n, sx: s.x, sz: s.z } }
  }
  return best
})
console.log('  stop crowd', JSON.stringify(stop))
{
  const g = await roadCam(stop.x, stop.z, 2.2, 1.5, 0.55)
  await focus(g.pos, g.target, 'street')
  await shot('15-06-street-pedestrians', 22000)
}

// 08 — retail storefront from the roadway
console.log('— 08 storefront —')
const b = await page.evaluate(() => {
  const shops = window.__mc.city.buildings.filter(
    (x) => x.districtId === 'commercial' && (x.category === 'Retail Store' || x.category === 'Restaurant'),
  )
  if (!shops.length) return null
  shops.sort((a, c2) => Math.hypot(a.x, a.z + 200) - Math.hypot(c2.x, c2.z + 200))
  const s = shops[0]
  return { x: s.x, z: s.z, name: s.name, cat: s.category }
})
console.log('  shop', JSON.stringify(b))
if (b) {
  const g = await roadCam(b.x, b.z, 2.4, 3.2, 0.4)
  await focus(g.pos, g.target, 'street')
  await shot('15-08-commercial-street', 22000)
}

// 09 — residential street from the roadway
console.log('— 09 houses —')
const h = await page.evaluate(() => {
  const houses = window.__mc.city.buildings.filter((x) => x.style === 'house')
  let best = null, bestN = 0
  for (let i = 0; i < houses.length; i += 5) {
    const p = houses[i]
    let n = 0, sx = 0, sz = 0
    for (const q of houses) {
      if (Math.abs(q.x - p.x) < 60 && Math.abs(q.z - p.z) < 60) { n++; sx += q.x; sz += q.z }
    }
    if (n > bestN) { bestN = n; best = { x: sx / n, z: sz / n, n } }
  }
  return best
})
console.log('  houses', JSON.stringify(h))
{
  const g = await roadCam(h.x, h.z, 2.3, 2.6, 0.3)
  await focus(g.pos, g.target, 'street')
  await shot('15-09-residential-street', 22000)
}

// ---- acceptance checks: toggles + keyboard --------------------------------
const countInst = (pred) => page.evaluate((src) => {
  // src: 'people' | 'vehicles'
  let found = 0, hidden = 0
  const n = window.__mc.city.people.length
  window.__mc.scene.traverse((o) => {
    if (!o.isInstancedMesh) return
    const match = src === 'people' ? o.count === n : o.name.startsWith('veh-')
    if (!match) return
    found++
    let v = o.visible
    let p = o.parent
    while (p) { if (!p.visible) v = false; p = p.parent }
    if (!v) hidden++
  })
  return { found, hidden }
}, pred)

const pOn = await countInst('people')
await page.evaluate(() => window.__mc.store.getState().toggleInhabitants())
await page.waitForTimeout(500)
const pOff = await countInst('people')
const inhFlag = await page.evaluate(() => window.__mc.store.getState().showInhabitants)
await page.evaluate(() => window.__mc.store.getState().toggleInhabitants())
await page.waitForTimeout(400)
const pBack = await countInst('people')
ok('inhabitants: default visible, toggle hides meshes and restores',
  pOn.found > 0 && pOn.hidden === 0 && inhFlag === false && pOff.hidden === pOff.found && pBack.hidden === 0,
  `on ${pOn.hidden}/${pOn.found} → off ${pOff.hidden}/${pOff.found} → back ${pBack.hidden}/${pBack.found}`)

const vOn = await countInst('vehicles')
await page.evaluate(() => window.__mc.store.getState().toggleVehicles())
await page.waitForTimeout(500)
const vOff = await countInst('vehicles')
const vehFlag = await page.evaluate(() => window.__mc.store.getState().showVehicles)
await page.evaluate(() => window.__mc.store.getState().toggleVehicles())
await page.waitForTimeout(400)
const vBack = await countInst('vehicles')
ok('vehicles: default visible, toggle hides meshes and restores',
  vOn.found > 0 && vOn.hidden === 0 && vehFlag === false && vOff.hidden === vOff.found && vBack.hidden === 0,
  `on ${vOn.hidden}/${vOn.found} → off ${vOff.hidden}/${vOff.found} → back ${vBack.hidden}/${vBack.found}`)

// street mode + WASD/QE with stepCamera during the hold (headless rAF is throttled)
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await settle()
const cam0 = await page.evaluate(() => window.__mc.getCamera())
ok('street mode at pedestrian height', cam0.pos[1] >= 2 && cam0.pos[1] <= 12, `y=${cam0.pos[1]}`)
await page.keyboard.down('KeyW')
await page.waitForTimeout(400)
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(500))
await page.keyboard.up('KeyW')
await page.waitForTimeout(250)
const cam1 = await page.evaluate(() => window.__mc.getCamera())
const moved = Math.hypot(cam1.pos[0] - cam0.pos[0], cam1.pos[2] - cam0.pos[2])
ok('WASD moves the street camera', moved > 1.5, `moved ${moved.toFixed(1)} m`)
await page.keyboard.down('KeyQ')
await page.waitForTimeout(400)
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(400))
await page.keyboard.up('KeyQ')
await page.waitForTimeout(250)
const cam2 = await page.evaluate(() => window.__mc.getCamera())
ok('Q/E changes street camera height', Math.abs(cam2.pos[1] - cam1.pos[1]) > 0.3, `${cam1.pos[1]}→${cam2.pos[1]}`)

ok('no console/page errors', errors.length === 0, errors.length ? errors.slice(0, 3).join(' | ') : 'clean')

const pass = results.filter((r) => r.pass).length
console.log(`\n== ${pass}/${results.length} checks passed ==`)
if (pass !== results.length) console.log('FAILED:', results.filter((r) => !r.pass).map((r) => r.name).join(', '))
await browser.close()
process.exit(pass === results.length ? 0 : 1)
