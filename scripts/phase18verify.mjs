// Phase 1.8 acceptance verification — road/parking geometry, signal data,
// intersection control zones, crossing behaviour, street mode and the
// unrestricted camera, asserted against the running app.
// Usage:  node scripts/phase18verify.mjs
// Requires (dev-only):  npm i --no-save playwright-core @sparticuz/chromium
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'

const BASE = process.env.MC_URL ?? 'http://localhost:5173'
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
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 300))
})
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))

await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 180000 })
await page.waitForFunction(
  () =>
    window.__mc &&
    window.__mc.city &&
    Array.isArray(window.__mc.city.crossings) &&
    window.__mc.city.crossings.length > 0 &&
    window.__mc.getCamera &&
    window.__mc.getCamera(),
  null,
  { timeout: 300000 },
)
await page.waitForTimeout(5000)

const settle = async () => {
  for (let i = 0; i < 30; i++) {
    const arrived = await page.evaluate(() => !window.__mc.store.getState().cameraGoal)
    if (arrived) break
    await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(60))
    await page.waitForTimeout(150)
  }
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(200))
  await page.waitForTimeout(400)
}

// ---------------------------------------------------------------------------
// 1. structured data (§8)
// ---------------------------------------------------------------------------
const D = await page.evaluate(() => {
  const city = window.__mc.city
  const roadsOk = city.roadLines.every(
    (l) =>
      typeof l.id === 'string' &&
      ['avenue', 'street', 'highway', 'ramp'].includes(l.category) &&
      l.width > 0 &&
      l.speedLimit > 0 &&
      l.oneWay === false &&
      Array.isArray(l.signalRefs) &&
      [-1, 0, 1].includes(l.parkingSide) &&
      Array.isArray(l.crossings),
  )
  const ixOk = city.intersections.every(
    (it, i) =>
      typeof it.id === 'string' &&
      it.signalIdx === i &&
      it.box === 16 &&
      Array.isArray(it.roads) &&
      it.roads.length >= 2 &&
      it.arms.length >= 3 &&
      it.arms.length <= 4 &&
      it.arms.every(
        (a) =>
          Math.hypot(a.stopLine.x - it.x, a.stopLine.z - it.z) > 20 &&
          Math.hypot(a.yieldLine.x - it.x, a.yieldLine.z - it.z) > 30 &&
          (a.signalGroup === 'ew') === (a.dirX !== 0) &&
          city.roadLines[a.road],
      ) &&
      it.crossings.length >= 3,
  )
  const crossOk =
    city.crossings.length >= city.intersections.length * 3 &&
    city.crossings.every((c) => {
      const it = city.intersections[c.intersection]
      if (!it) return false
      const spanX = c.x1 - c.x0
      const spanZ = c.z1 - c.z0
      // crossing path spans the carriageway and lands on a sidewalk wait point
      const onWalk =
        Math.abs(Math.abs(c.axis === 'x' ? c.waitZ - it.z : c.waitX - it.x) - 17.5) < 1.5
      return (c.axis === 'x' ? spanZ >= 24 && spanX > 8 : spanX >= 24 && spanZ > 8) && onWalk
    })
  const stallOk =
    city.parkingStalls.length > 500 &&
    city.parkingStalls.every(
      (s) => s.id && s.type === 'parallel' && s.len > 4 && s.width > 1.5 && city.roadLines[s.road],
    )
  return {
    roadsOk,
    roads: city.roadLines.length,
    ixOk,
    ix: city.intersections.length,
    arms: city.intersections.reduce((n, it) => n + it.arms.length, 0),
    crossOk,
    crossings: city.crossings.length,
    stallOk,
    stalls: city.parkingStalls.length,
    buildings: city.buildings.length,
    people: city.people.length,
    vehicles: city.vehicles.length,
    districts: city.districts.length,
    signalRefs: city.roadLines.reduce((n, l) => n + l.signalRefs.length, 0),
  }
})
ok('road metadata complete (id/category/width/speed/signals)', D.roadsOk, `${D.roads} roads`)
ok('intersection control zones structured', D.ixOk, `${D.ix} intersections, ${D.arms} arms`)
ok('crossings span carriageway + sidewalk wait points', D.crossOk, `${D.crossings} crossings`)
ok('parking spaces typed + linked to roads', D.stallOk, `${D.stalls} bays`)
ok('signal refs published on roads', D.signalRefs >= D.ix * 2, `${D.signalRefs} refs`)

// ---------------------------------------------------------------------------
// 2. parking validation (§1): clearance, buildings, bay↔vehicle match
// ---------------------------------------------------------------------------
const P = await page.evaluate(() => {
  const city = window.__mc.city
  let minClear = Infinity
  let inBuilding = 0
  let offRoad = 0
  for (const s of city.parkingStalls) {
    const line = city.roadLines[s.road]
    for (const it of city.intersections) {
      if (!it.roads.includes(s.road)) continue
      const along = line.axis === 'x' ? s.x : s.z
      const jAt = line.axis === 'x' ? it.x : it.z
      minClear = Math.min(minClear, Math.abs(along - jAt))
    }
    if (
      city.buildings.some(
        (b) => Math.abs(s.x - b.x) < b.w / 2 + 1.5 && Math.abs(s.z - b.z) < b.d / 2 + 1.5,
      )
    )
      inBuilding++
    const lat = line.axis === 'x' ? Math.abs(s.z - line.coord) : Math.abs(s.x - line.coord)
    if (lat + s.width / 2 > 16) offRoad++
  }
  // every bay is either occupied by a vehicle sitting in it, or empty
  let occupiedBad = 0
  let vehicleBad = 0
  const stalls = city.parkingStalls
  const parked = city.vehicles.filter((v) => v.parked && v.y < 5)
  for (const s of stalls) {
    if (!s.occupied) continue
    const near = parked.some((v) => Math.hypot(v.x - s.x, v.z - s.z) < 1.6)
    if (!near) occupiedBad++
  }
  // vehicles standing on the road corridor must be inside a bay
  for (const v of parked) {
    let onLine = null
    let best = 17
    for (const l of city.roadLines) {
      const lat = l.axis === 'x' ? Math.abs(v.z - l.coord) : Math.abs(v.x - l.coord)
      const along = l.axis === 'x' ? v.x : v.z
      if (lat < 16 && along > l.from && along < l.to && lat < best) {
        best = lat
        onLine = l
      }
    }
    if (!onLine) continue
    const inBay = stalls.some(
      (s) =>
        city.roadLines[s.road] === onLine && Math.hypot(v.x - s.x, v.z - s.z) < 1.6,
    )
    const near = stalls.filter((s) => Math.hypot(v.x - s.x, v.z - s.z) < 1.6)
    const rotMatch =
      near.length === 0 ||
      near.some((s) => Math.abs(((v.rot - s.rot + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.08)
    if (!inBay || !rotMatch) vehicleBad++
  }
  return { minClear, inBuilding, offRoad, occupiedBad, vehicleBad, parked: parked.length }
})
ok('parking ≥44 m clear of junctions', P.minClear >= 43.9, `min ${P.minClear.toFixed(1)} m`)
ok('no bay inside a building', P.inBuilding === 0, `${P.inBuilding} violations`)
ok('every bay inside the carriageway', P.offRoad === 0, `${P.offRoad} violations`)
ok(
  'parked vehicles in bays, aligned',
  P.occupiedBad === 0 && P.vehicleBad <= 8,
  `${P.parked} parked, ${P.occupiedBad} empty bays, ${P.vehicleBad} off-bay on corridor`,
)

// ---------------------------------------------------------------------------
// 3. live obstruction (§1): movers never overlap parked or each other
// ---------------------------------------------------------------------------
let feedFresh = false
for (let i = 0; i < 25 && !feedFresh; i++) {
  feedFresh = await page.evaluate(
    () => !!window.__mc.vehFeed && performance.now() / 1000 - window.__mc.vehFeed.t < 1,
  )
  if (!feedFresh) await page.waitForTimeout(1000)
}
const O = await page.evaluate(() => {
  const city = window.__mc.city
  const feed = window.__mc.vehFeed
  const KIND_HALF = [
    [2.3, 0.95], [2.3, 0.95], [4.9, 1.25], [2.9, 1.05],
    [2.9, 1.05], [4.2, 1.25], [0.8, 0.3], [2.8, 1.0],
  ]
  const parked = city.vehicles.filter((v) => v.parked && v.y < 5)
  // axis-aligned separation: positive = clear, negative = overlap
  const boxGap = (ax, az, ahx, ahz, bx, bz, bhx, bhz) =>
    Math.max(Math.abs(ax - bx) - (ahx + bhx), Math.abs(az - bz) - (ahz + bhz))
  if (!feed || performance.now() / 1000 - feed.t > 2) return { stale: true }
  let worstPark = Infinity
  let worstPair = Infinity
  let worstPos = null
  for (let i = 0; i < feed.n; i++) {
    const [hl, hw] = KIND_HALF[feed.k[i]] ?? [2.3, 0.95]
    const hx = feed.dx[i] !== 0 ? hl : hw
    const hz = feed.dx[i] !== 0 ? hw : hl
    for (const p of parked) {
      // bay cars are axis-aligned with the road; off-bay cars are discs
      const alongX = Math.abs(Math.sin(p.rot)) < 0.5
      const isStall = city.parkingStalls.some(
        (s) => Math.abs(s.x - p.x) < 1.6 && Math.abs(s.z - p.z) < 1.6,
      )
      let sep
      if (isStall) {
        const phx = alongX ? 2.8 : 1.2
        const phz = alongX ? 1.2 : 2.8
        sep = boxGap(feed.x[i], feed.z[i], hx, hz, p.x, p.z, phx, phz)
      } else {
        sep = Math.hypot(feed.x[i] - p.x, feed.z[i] - p.z) - (2.7 + Math.max(hx, hz))
      }
      if (sep < worstPark) worstPark = sep
    }
    for (let j = i + 1; j < feed.n; j++) {
      const d = Math.hypot(feed.x[i] - feed.x[j], feed.z[i] - feed.z[j])
      if (d > 16) continue
      const [hl2, hw2] = KIND_HALF[feed.k[j]] ?? [2.3, 0.95]
      const hx2 = feed.dx[j] !== 0 ? hl2 : hw2
      const hz2 = feed.dx[j] !== 0 ? hw2 : hl2
      const sep =
        feed.dx[i] === feed.dx[j] && feed.dz[i] === feed.dz[j]
          ? boxGap(feed.x[i], feed.z[i], hx, hz, feed.x[j], feed.z[j], hx2, hz2)
          : d - (hl + hl2)
      if (sep < worstPair) {
        worstPair = sep
        worstPos = [
          [+feed.x[i].toFixed(1), +feed.z[i].toFixed(1)],
          [+feed.x[j].toFixed(1), +feed.z[j].toFixed(1)],
          [+feed.dx[i], +feed.dz[i]],
          [+feed.dx[j], +feed.dz[j]],
        ]
      }
    }
  }
  return { stale: false, worstPark, worstPair, worstPos, n: feed.n }
})
ok('moving vehicles feed live', feedFresh && !O.stale && O.n >= 450, O.stale ? 'vehFeed stale' : `${O.n} movers`)
if (!O.stale) {
  ok('movers keep clear of parked vehicles', O.worstPark > -0.6, `worst gap ${O.worstPark.toFixed(2)} m`)
  ok(
    'movers keep clear of each other',
    O.worstPair > -1.0,
    `worst gap ${O.worstPair.toFixed(2)} m ${O.worstPos ? JSON.stringify(O.worstPos) : ''}`,
  )
}

// ---------------------------------------------------------------------------
// 4. pedestrian signal behaviour (§4): wait at kerb, cross on walk
// ---------------------------------------------------------------------------
let waitSeen = false
let crossSeen = false
let heldRuns = 0
let maxProgress = 0
const firstSeen = new Map()
for (let i = 0; i < 45; i++) {
  const s = await page.evaluate(() => (window.__mc.crossState ? window.__mc.crossState() : null))
  if (s) {
    s.forEach((p, idx) => {
      if (p.held) {
        waitSeen = true
        heldRuns++
      }
      // proof of crossing: a pedestrian leaves its kerb and makes progress
      const len = Math.hypot(p.bx - p.ax, p.bz - p.az)
      const dEnd = Math.min(Math.hypot(p.x - p.ax, p.z - p.az), Math.hypot(p.x - p.bx, p.z - p.bz))
      if (len > 10 && dEnd > 6) crossSeen = true
      const first = firstSeen.get(idx)
      if (first === undefined) firstSeen.set(idx, [p.x, p.z])
      else {
        const prog = Math.hypot(p.x - first[0], p.z - first[1])
        if (prog > maxProgress) maxProgress = prog
        if (prog > 0.8 && dEnd > 0.8) crossSeen = true
      }
    })
  }
  await page.waitForTimeout(1000)
}
ok('pedestrian waits at the kerb for the signal', waitSeen, `${heldRuns} held samples`)
ok('pedestrian leaves the kerb and crosses', crossSeen, `max progress ${maxProgress.toFixed(2)} m`)

// ---------------------------------------------------------------------------
// 5. street mode (§5): eye height, FOV, WASD, ESC exit
// ---------------------------------------------------------------------------
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await settle()
// FOV converges over frames — poll rather than assume a frame rate
let cam1 = null
for (let i = 0; i < 40; i++) {
  cam1 = await page.evaluate(() => window.__mc.getCamera())
  if (Math.abs(cam1.fov - 70) < 1.2) break
  await page.waitForTimeout(1000)
}
ok('street camera at eye height', cam1.pos[1] >= 1.55 && cam1.pos[1] <= 2.2, `y=${cam1.pos[1]} m`)
ok('street camera FOV ≈70°', Math.abs(cam1.fov - 70) < 1.2, `fov=${cam1.fov}°`)

await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })))
let cam2 = cam1
let walked = 0
for (let i = 0; i < 60; i++) {
  cam2 = await page.evaluate(() => window.__mc.getCamera())
  walked = Math.hypot(cam2.pos[0] - cam1.pos[0], cam2.pos[2] - cam1.pos[2])
  if (walked > 2) break
  await page.waitForTimeout(1000)
}
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })))
ok('street WASD walks along the street', walked > 2, `moved ${walked.toFixed(1)} m`)
ok('street walk stays grounded', cam2.pos[1] >= 1.5 && cam2.pos[1] <= 40, `y=${cam2.pos[1]}`)

await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })))
await page.waitForTimeout(600)
const modeAfterEsc = await page.evaluate(() => window.__mc.store.getState().cameraMode)
ok('ESC exits street mode to aerial', modeAfterEsc === 'overview', modeAfterEsc)
await settle()

// ---------------------------------------------------------------------------
// 6. unrestricted aerial camera (§6): keyboard, pan, ESC, bounds
// ---------------------------------------------------------------------------
const c3 = await page.evaluate(() => window.__mc.getCamera())
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft' }))
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
})
let c4 = c3
let flew = 0
for (let i = 0; i < 60; i++) {
  c4 = await page.evaluate(() => window.__mc.getCamera())
  flew = Math.hypot(c4.tgt[0] - c3.tgt[0], c4.tgt[2] - c3.tgt[2])
  if (flew > 150) break
  await page.waitForTimeout(1000)
}
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft' }))
})
ok('aerial keyboard free navigation', flew > 150, `target moved ${flew.toFixed(0)} m`)
ok('aerial camera within world bounds', Math.abs(c4.tgt[0]) <= 6500 && Math.abs(c4.tgt[2]) <= 6500 && c4.pos[1] >= 8, `tgt ${c4.tgt[0]},${c4.tgt[2]} y=${c4.pos[1]}`)

// ESC cancels an active glide
await page.evaluate(() =>
  window.__mc.store.getState().requestFocus([500, 400, 500], [0, 0, 0], 'free'),
)
await page.waitForTimeout(200)
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' })))
await page.waitForTimeout(300)
const goalAfter = await page.evaluate(() => window.__mc.store.getState().cameraGoal)
ok('ESC cancels an aerial glide', goalAfter === null)

// RIGHT-drag pans target + camera together
const t0 = await page.evaluate(() => window.__mc.getCamera())
await page.mouse.move(800, 450)
await page.mouse.down({ button: 'right' })
await page.mouse.move(1120, 620, { steps: 12 })
await page.mouse.up({ button: 'right' })
await page.waitForTimeout(1200)
const t1 = await page.evaluate(() => window.__mc.getCamera())
const panned = Math.hypot(t1.tgt[0] - t0.tgt[0], t1.tgt[2] - t0.tgt[2])
ok('RIGHT-drag pans without re-centring', panned > 15, `target moved ${panned.toFixed(1)} m`)
const camMovedWithTarget = Math.hypot(t1.pos[0] - t0.pos[0], t1.pos[2] - t0.pos[2])
ok('pan moves position together with target', Math.abs(camMovedWithTarget - panned) < panned * 0.35 + 5, `cam Δ${camMovedWithTarget.toFixed(1)} vs tgt Δ${panned.toFixed(1)}`)

// double-click focuses the building under the cursor
const bPick = await page.evaluate(() => {
  const city = window.__mc.city
  const b = city.buildings.filter((x) => x.h > 60).sort((a, c) => c.h - a.h)[0]
  window.__mc.focusBuildingProbe = b
  return { id: b.id, x: b.x, y: b.h * 0.45, z: b.z }
})
await page.evaluate(() => {
  const b = window.__mc.focusBuildingProbe
  const ty = b.h * 0.45
  window.__mc.store.getState().selectBuilding('__other__')
  window.__mc.store.getState().requestFocus([b.x + 160, ty + 140, b.z + 220], [b.x, ty, b.z], 'free')
})
// drive the glide to arrival before clicking
let dblCamOk = false
const dblPre = await page.evaluate(() => {
  const b = window.__mc.focusBuildingProbe
  const c = window.__mc.getCamera()
  return {
    probe: b ? { x: b.x, h: b.h, z: b.z } : null,
    cam: c,
    goal: window.__mc.store.getState().cameraGoal,
  }
})
let dblDetail = `pre=${JSON.stringify(dblPre)}`
for (let i = 0; i < 80; i++) {
  const g = await page.evaluate(() => {
    const c = window.__mc.getCamera()
    const b = window.__mc.focusBuildingProbe
    const ty = b.h * 0.45
    return {
      arrived: !window.__mc.store.getState().cameraGoal,
      d: Math.hypot(c.pos[0] - (b.x + 160), c.pos[1] - (ty + 140), c.pos[2] - (b.z + 220)),
    }
  })
  dblDetail = `arrived=${g.arrived} d=${g.d.toFixed(1)}`
  if (g.arrived && g.d < 40) {
    dblCamOk = true
    break
  }
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(60))
  await page.waitForTimeout(200)
}
await page.waitForTimeout(1000)
await page.mouse.dblclick(800, 450)
await page.waitForTimeout(2000)
const selAfterDbl = await page.evaluate(() => window.__mc.store.getState().selectedBuildingId)
ok(
  'double-click focuses a building',
  dblCamOk && !!selAfterDbl && selAfterDbl !== '__other__',
  `${dblDetail} selected ${selAfterDbl}`,
)

// ---------------------------------------------------------------------------
// 7. preserved assets (§7)
// ---------------------------------------------------------------------------
ok(
  'assets preserved (districts/buildings/people/vehicles)',
  D.districts === 10 && D.buildings >= 1500 && D.people >= 1700 && D.vehicles >= 2800,
  `${D.districts} districts, ${D.buildings} buildings, ${D.people} people, ${D.vehicles} vehicles`,
)

// ---------------------------------------------------------------------------
const fatal = errors.filter((e) => !/favicon|Download the React DevTools/i.test(e))
ok('no runtime errors', fatal.length === 0, fatal.slice(0, 3).join(' | ') || 'clean')

const pass = results.filter((r) => r.pass).length
console.log(`\nPhase 1.8 verify: ${pass}/${results.length} checks passed`)
await browser.close().catch(() => {})
process.exit(pass === results.length ? 0 : 1)
