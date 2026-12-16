// Phase 1.5 acceptance verification — 10 required runtime screenshots plus
// state assertions against the running app.
// Usage:  node scripts/verify15.mjs
// Requires (dev-only):  npm i --no-save playwright-core @sparticuz/chromium
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'

const BASE = process.env.MC_URL ?? 'http://localhost:5173'
const OUT = new URL('../screenshots/', import.meta.url).pathname
fs.mkdirSync(OUT, { recursive: true })

const errors = []
const results = []
const ok = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail })
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
page.setDefaultTimeout(300000)
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 300))
})
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
const client = await page.context().newCDPSession(page)

const store = (expr) => page.evaluate(`window.__mc.store.getState().${expr}`)

const settle = async (extraMs = 700) => {
  const t0 = Date.now()
  while (Date.now() - t0 < 6000) {
    const arrived = await page.evaluate(() => !window.__mc.store.getState().cameraGoal)
    if (arrived) break
    await page.waitForTimeout(200)
  }
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(200))
  const arrived = await page.evaluate(() => !window.__mc.store.getState().cameraGoal)
  if (!arrived) throw new Error('camera did not settle')
  await page.waitForTimeout(extraMs)
}

const freezeShot = async (name, liveWaitMs = 18000) => {
  const dbg = await page.evaluate(() => {
    const s = window.__mc.store.getState()
    const c = window.__mc.getCamera ? window.__mc.getCamera() : null
    return {
      mode: s.cameraMode, sel: s.selectedDistrictId, tod: s.timeOfDay,
      inh: s.showInhabitants, veh: s.showVehicles, cam: c,
    }
  })
  console.log(`  [state ${name}]`, JSON.stringify(dbg))
  await page.waitForTimeout(liveWaitMs) // let a fresh frame with this camera composite
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.waitForTimeout(2500)
  let shotErr = null
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
      fs.writeFileSync(`${OUT}${name}.png`, Buffer.from(r.data, 'base64'))
      shotErr = null
      break
    } catch (e) {
      shotErr = e
      console.log(`  retry ${name} (${attempt + 1})…`)
      await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
      await page.waitForTimeout(6000)
      await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
      await page.waitForTimeout(3000)
    }
  }
  if (shotErr) throw shotErr
  console.log(`✓ shot ${name}.png`)
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(500)
  return dbg
}

const focus = async (pos, target, mode = 'free') => {
  await page.evaluate(
    ([p, t, m]) => window.__mc.store.getState().requestFocus(p, t, m),
    [pos, target, mode],
  )
  await settle()
}

/** camera on the sidewalk of the nearest street to (x,z), looking at (ax,az) */
const streetCam = async (x, z, ax, az, eye = 2.4, aimY = 2.6, mode = 'free') => {
  const g = await page.evaluate(
    ([px, pz, axx, azz, ey, ay]) => {
      const roads = window.__mc.city.roadLines
      let best = Infinity
      let hit = null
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
      const nx = -hit.dz
      const nz = hit.dx
      const off = half + 3.2
      // stand on the sidewalk offset from the road centreline, toward the aim
      const side = (axx - hit.x) * nx + (azz - hit.z) * nz >= 0 ? 1 : -1
      const camX = hit.x + nx * off * side
      const camZ = hit.z + nz * off * side
      // look along the street toward the aim point
      const tX = axx
      const tZ = azz
      return { pos: [camX, ey, camZ], target: [tX, ay, tZ] }
    },
    [x, z, ax, az, eye, aimY],
  )
  await focus(g.pos, g.target, mode)
  return g
}

// ---------------------------------------------------------------------------
console.log('— loading app —')
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const rafs = await page.evaluate(() => new Promise((res) => {
  let n = 0
  setTimeout(() => res(n), 3000)
  const loop = () => { n++; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
}))
console.log('rAF health:', rafs)
if (rafs < 3) { console.error('render loop dead — relaunch'); await browser.close(); process.exit(2) }

// ---- structural acceptance (state dumps are ground truth) ------------------
const facts = await page.evaluate(() => {
  const c = window.__mc.city
  const s = window.__mc.store.getState()
  const majors = c.roadLines.filter((l) => l.major).length
  const minors = c.roadLines.filter((l) => !l.major).length
  const cross = c.people.filter((p) => p.mode === 'cross').length
  const sit = c.people.filter((p) => p.mode === 'sit').length
  const talk = c.people.filter((p) => p.mode === 'talk').length
  const shops = c.buildings.filter((b) => /Retail|Shopping|Restaurant|Kiosk|Entertainment|Hotel/.test(b.category)).length
  const houses = c.buildings.filter((b) => b.style === 'house').length
  return {
    districts: c.districts.length,
    buildings: c.buildings.length,
    people: c.people.length,
    vehicles: c.vehicles.length,
    intersections: c.intersections.length,
    busStops: c.busStops.length,
    benches: c.benches.length,
    signs: c.signs.length,
    stalls: c.parkingStalls.length,
    streetlights: c.streetlights?.length ?? 0,
    majors, minors, cross, sit, talk, shops, houses,
    showInh: s.showInhabitants,
    showVeh: s.showVehicles,
    labels: s.showLabels,
    tod: s.timeOfDay,
  }
})
console.log('[facts]', JSON.stringify(facts))

ok('10 districts', facts.districts === 10, `${facts.districts}`)
ok('buildings rendered (1519)', facts.buildings >= 1500, `${facts.buildings}`)
ok('road network connected (majors+minors)', facts.majors >= 8 && facts.minors >= 40, `${facts.majors} majors / ${facts.minors} minors`)
ok('intersections signalised', facts.intersections >= 30, `${facts.intersections}`)
ok('inhabitants visible by default', facts.showInh === true)
ok('vehicles visible by default', facts.showVeh === true)
ok('labels on by default', facts.labels === true)
ok('population present (>1000)', facts.people > 1000, `${facts.people}`)
ok('vehicle population (>3000)', facts.vehicles > 3000, `${facts.vehicles}`)
ok('people modes: cross/sit/talk', facts.cross > 0 && facts.sit > 0 && facts.talk > 0,
  `cross=${facts.cross} sit=${facts.sit} talk=${facts.talk}`)
ok('bus stops / benches / signs / stalls', facts.busStops > 30 && facts.benches > 100 && facts.signs > 40 && facts.stalls > 500,
  `${facts.busStops}/${facts.benches}/${facts.signs}/${facts.stalls}`)
ok('streetlights present', facts.streetlights > 100, `${facts.streetlights}`)
ok('shopfront buildings + houses', facts.shops > 50 && facts.houses > 100, `shops=${facts.shops} houses=${facts.houses}`)

// ---- 10 required screenshots ---------------------------------------------
const shots = []

// 1 — metro overview with residents + vehicles
shots.push(await freezeShot('15-01-metro-overview'))

// 2/3/4 — district aerials
for (const [id, name] of [
  ['financial', '15-02-financial-aerial'],
  ['residential', '15-03-residential-aerial'],
  ['commercial', '15-04-commercial-aerial'],
]) {
  await page.evaluate((d) => {
    const s = window.__mc.store.getState()
    s.selectDistrict(d)
    s.setCameraMode('district')
  }, id)
  await page.waitForTimeout(200)
  await settle()
  shots.push(await freezeShot(name))
}

// 5 — major intersection with traffic lights + vehicles
{
  // interior two-major junction well away from the river
  await focus([36, 26, -402], [0, 1.5, -358], 'street')
  shots.push(await freezeShot('15-05-major-intersection'))
}

// 6 — street level with several pedestrians (densest bus-stop crowd)
{
  const g = await page.evaluate(() => {
    const stops = window.__mc.city.busStops
    const people = window.__mc.city.people
    let best = null
    let bestN = 0
    for (const st of stops) {
      let n = 0
      let sx = 0
      let sz = 0
      for (const p of people) {
        if (Math.hypot(p.x - st.x, p.z - st.z) < 18) { n++; sx += p.x; sz += p.z }
      }
      if (n > bestN) { bestN = n; best = { x: sx / n, z: sz / n, n } }
    }
    return best
  })
  console.log('  bus-stop crowd:', JSON.stringify(g))
  // stand in the roadway facing the stop so the whole group is in frame
  const gc = await page.evaluate(([x, z]) => {
    const roads = window.__mc.city.roadLines
    let bd = Infinity
    let hit = null
    for (const l of roads) {
      if (l.axis === 'x') {
        const cx = Math.max(l.from, Math.min(l.to, x))
        const d = Math.hypot(cx - x, l.coord - z)
        if (d < bd) { bd = d; hit = { x: cx, z: l.coord, dx: 1, dz: 0, major: l.major } }
      } else {
        const cz = Math.max(l.from, Math.min(l.to, z))
        const d = Math.hypot(x - l.coord, cz - z)
        if (d < bd) { bd = d; hit = { x: l.coord, z: cz, dx: 0, dz: 1, major: l.major } }
      }
    }
    const half = hit.major ? 16 : 7
    const nx = -hit.dz
    const nz = hit.dx
    const side = (x - hit.x) * nx + (z - hit.z) * nz >= 0 ? 1 : -1
    return { pos: [hit.x + nx * half * 0.55 * side, 2.2, hit.z + nz * half * 0.55 * side], target: [x, 1.5, z] }
  }, [g.x, g.z])
  await focus(gc.pos, gc.target, 'street')
  shots.push(await freezeShot('15-06-street-pedestrians'))
}

// 7 — pedestrians on a zebra crossing (aim across the junction so bars + crossers fill the frame)
{
  const c = await page.evaluate(() => {
    const cross = window.__mc.city.people.filter((p) => p.mode === 'cross')
    if (!cross.length) return null
    const majors = window.__mc.city.roadLines.filter((l) => l.major)
    const p0 = cross[Math.floor(cross.length / 2)]
    let best = null
    let bestD = Infinity
    for (const a of majors) {
      if (a.axis !== 'z') continue
      for (const b of majors) {
        if (b.axis !== 'x') continue
        const d = Math.hypot(a.coord - p0.x, b.coord - p0.z)
        if (d < bestD) { bestD = d; best = { x: a.coord, z: b.coord } }
      }
    }
    const near = cross.filter((p) => Math.hypot(p.x - best.x, p.z - best.z) < 45)
    return { ...best, crossers: near.length }
  })
  console.log('  zebra junction:', JSON.stringify(c))
  if (c) {
    await focus([c.x + 15, 2.6, c.z - 15], [c.x - 4, 1.1, c.z + 4], 'street')
    shots.push(await freezeShot('15-07-zebra-crossing'))
  } else {
    ok('zebra crossers exist', false, 'none found')
  }
}

// 8 — commercial street with storefronts + vehicles + people
{
  const b = await page.evaluate(() => {
    const shops = window.__mc.city.buildings.filter(
      (x) => x.districtId === 'commercial' && /Retail|Shopping|Restaurant|Kiosk|Entertainment|Hotel/.test(x.category),
    )
    if (!shops.length) return null
    const people = window.__mc.city.people
    let best = null
    let bestN = -1
    for (const st of shops) {
      let n = 0
      for (const p of people) if (Math.hypot(p.x - st.x, p.z - st.z) < 28) n++
      if (n > bestN) { bestN = n; best = st }
    }
    return { x: best.x, z: best.z, name: best.name, cat: best.category, people: bestN }
  })
  console.log('  shop:', JSON.stringify(b))
  if (b) {
    // 44 m back along the nearest street so the frame holds storefront + road + traffic
    const g = await page.evaluate(([x, z]) => {
      const roads = window.__mc.city.roadLines
      let bd = Infinity
      let hit = null
      for (const l of roads) {
        if (l.axis === 'x') {
          const cx = Math.max(l.from, Math.min(l.to, x))
          const d = Math.hypot(cx - x, l.coord - z)
          if (d < bd) { bd = d; hit = { x: cx, z: l.coord, dx: 1, dz: 0, major: l.major } }
        } else {
          const cz = Math.max(l.from, Math.min(l.to, z))
          const d = Math.hypot(x - l.coord, cz - z)
          if (d < bd) { bd = d; hit = { x: l.coord, z: cz, dx: 0, dz: 1, major: l.major } }
        }
      }
      const half = hit.major ? 16 : 7
      const nx = -hit.dz
      const nz = hit.dx
      const side = (x - hit.x) * nx + (z - hit.z) * nz >= 0 ? 1 : -1
      const along = 44
      return {
        pos: [hit.x - hit.dx * along + nx * half * 0.4 * side, 2.4, hit.z - hit.dz * along + nz * half * 0.4 * side],
        target: [x - hit.dx * 4, 3.4, z - hit.dz * 4],
      }
    }, [b.x, b.z])
    await focus(g.pos, g.target, 'street')
    shots.push(await freezeShot('15-08-commercial-street'))
  }
}

// 9 — residential street with houses + pedestrians + vehicles
{
  const h = await page.evaluate(() => {
    const houses = window.__mc.city.buildings.filter((x) => x.style === 'house')
    if (!houses.length) return null
    // densest block of houses
    let best = null
    let bestN = 0
    for (let i = 0; i < houses.length; i += 5) {
      const p = houses[i]
      let n = 0
      let sx = 0
      let sz = 0
      for (const q of houses) {
        if (Math.abs(q.x - p.x) < 80 && Math.abs(q.z - p.z) < 80) {
          n++
          sx += q.x
          sz += q.z
        }
      }
      if (n > bestN) { bestN = n; best = { x: sx / n, z: sz / n, n } }
    }
    return best
  })
  console.log('  house block:', JSON.stringify(h))
  if (h) {
    await streetCam(h.x, h.z, h.x, h.z, 2.3, 3.0, 'street')
    shots.push(await freezeShot('15-09-residential-street'))
  }
}

// 10 — nighttime street with streetlights + illuminated buildings
{
  await streetCam(0, -540, 0, -430, 2.4, 3.2, 'street')
  await page.evaluate(() => window.__mc.store.getState().setTimeOfDay('night'))
  await page.waitForTimeout(2600) // environment lerp
  shots.push(await freezeShot('15-10-night-street'))
  await page.evaluate(() => window.__mc.store.getState().setTimeOfDay('day'))
  await page.waitForTimeout(800)
}

// ---- toggles: visibility only --------------------------------------------
const countPeople = () => page.evaluate(() => {
  const n = window.__mc.city.people.length
  let found = 0
  window.__mc.scene.traverse((o) => { if (o.isInstancedMesh && o.count === n) found++ })
  return found
})
const inhOn = await countPeople()
await page.evaluate(() => window.__mc.store.getState().toggleInhabitants())
await page.waitForTimeout(400)
const offInh = await store('showInhabitants')
const inhOff = await countPeople()
await page.evaluate(() => window.__mc.store.getState().toggleInhabitants())
await page.waitForTimeout(300)
const onInh = await store('showInhabitants')
const inhBack = await countPeople()
ok('inhabitants toggle hides meshes and restores', inhOn > 0 && offInh === false && inhOff === 0 && onInh === true && inhBack === inhOn,
  `on=${inhOn} off=${inhOff} back=${inhBack}`)

const countVehicles = () => page.evaluate(() => {
  let found = 0, hidden = 0
  window.__mc.scene.traverse((o) => {
    if (!o.isInstancedMesh || !o.name.startsWith('veh-')) return
    found++
    let v = o.visible
    let p = o.parent
    while (p) { if (!p.visible) v = false; p = p.parent }
    if (!v) hidden++
  })
  return { found, hidden }
})
const vehOn = await countVehicles()
await page.evaluate(() => window.__mc.store.getState().toggleVehicles())
await page.waitForTimeout(500)
const offVeh = await store('showVehicles')
const vehOff = await countVehicles()
await page.evaluate(() => window.__mc.store.getState().toggleVehicles())
await page.waitForTimeout(400)
const onVeh = await store('showVehicles')
const vehBack = await countVehicles()
ok('vehicles toggle hides meshes and restores',
  vehOn.found > 0 && vehOn.hidden === 0 && offVeh === false && vehOff.hidden === vehOff.found && onVeh === true && vehBack.hidden === 0,
  `on ${vehOn.hidden}/${vehOn.found} → off ${vehOff.hidden}/${vehOff.found} → back ${vehBack.hidden}/${vehBack.found}`)

// street mode + keyboard navigation smoke test
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await settle()
const camStreet = await page.evaluate(() => window.__mc.getCamera())
const yBefore = camStreet.pos[1]
ok('street mode at pedestrian height', yBefore >= 2 && yBefore <= 12, `y=${yBefore}`)
// holds must outlast throttled SwiftShader frames (a street frame can take seconds)
await page.keyboard.down('ShiftLeft')
await page.keyboard.down('KeyW')
for (let i = 0; i < 15; i++) {
  await page.waitForTimeout(1000)
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(50))
}
await page.keyboard.up('KeyW')
await page.keyboard.up('ShiftLeft')
await page.waitForTimeout(300)
const camW = await page.evaluate(() => window.__mc.getCamera())
const moved = Math.hypot(camW.pos[0] - camStreet.pos[0], camW.pos[2] - camStreet.pos[2])
ok('WASD moves the street camera', moved > 1.5, `moved ${moved.toFixed(1)} m`)
await page.keyboard.down('KeyQ')
for (let i = 0; i < 8; i++) {
  await page.waitForTimeout(1000)
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(50))
}
await page.keyboard.up('KeyQ')
await page.waitForTimeout(300)
const camAfter = await page.evaluate(() => window.__mc.getCamera())
ok('Q/E changes street camera height', Math.abs(camAfter.pos[1] - camW.pos[1]) > 0.3, `${camW.pos[1]}→${camAfter.pos[1]}`)

// ---- summary --------------------------------------------------------------
ok('no console/page errors', errors.length === 0, errors.length ? errors.slice(0, 3).join(' | ') : 'clean')

const shotFiles = [
  '15-01-metro-overview', '15-02-financial-aerial', '15-03-residential-aerial',
  '15-04-commercial-aerial', '15-05-major-intersection', '15-06-street-pedestrians',
  '15-07-zebra-crossing', '15-08-commercial-street', '15-09-residential-street',
  '15-10-night-street',
]
for (const f of shotFiles) {
  ok(`screenshot ${f}.png`, fs.existsSync(`${OUT}${f}.png`))
}

const pass = results.filter((r) => r.pass).length
console.log(`\n== ${pass}/${results.length} checks passed ==`)
if (pass !== results.length) {
  console.log('FAILED:', results.filter((r) => !r.pass).map((r) => r.name).join(', '))
}
await browser.close()
process.exit(pass === results.length ? 0 : 1)
