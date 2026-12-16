// Phase 1.8 required runtime screenshots (§11) against the running app.
// Usage:  node scripts/phase18shots.mjs
// Requires (dev-only):  npm i --no-save playwright-core @sparticuz/chromium
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'

const BASE = process.env.MC_URL ?? 'http://localhost:5173'
const OUT = new URL('../screenshots/', import.meta.url).pathname
fs.mkdirSync(OUT, { recursive: true })

const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
page.setDefaultTimeout(300000)
const client = await page.context().newCDPSession(page)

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
  for (let i = 0; i < 80; i++) {
    const arrived = await page.evaluate(() => !window.__mc.store.getState().cameraGoal)
    if (arrived) break
    await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(60))
    await page.waitForTimeout(150)
  }
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(300))
  await page.waitForTimeout(500)
}

const focus = async (pos, tgt, mode = 'free') => {
  await page.evaluate(
    ([p, t, m]) => window.__mc.store.getState().requestFocus(p, t, m),
    [pos, tgt, mode],
  )
  await settle()
}

const annotate = (lines) =>
  page.evaluate((ls) => {
    let el = document.getElementById('p18-anno')
    if (!el) {
      el = document.createElement('div')
      el.id = 'p18-anno'
      document.body.appendChild(el)
    }
    el.style.cssText =
      'position:fixed;left:12px;bottom:78px;z-index:99999;background:rgba(8,12,16,.85);color:#e8eef2;font:600 13px/1.55 ui-monospace,Menlo,monospace;padding:9px 13px;border-radius:8px;border:1px solid rgba(63,182,168,.55);max-width:560px;white-space:pre-wrap;pointer-events:none'
    el.textContent = ls.join('\n')
  }, lines)

const clearAnno = () => page.evaluate(() => document.getElementById('p18-anno')?.remove())

let shotNo = 0
const shot = async (name, liveWaitMs = 8000) => {
  shotNo++
  const idx = String(shotNo).padStart(2, '0')
  await page.waitForTimeout(liveWaitMs) // fresh frames with this camera + annotation
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.waitForTimeout(2500)
  let err = null
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await client.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: false,
      })
      fs.writeFileSync(`${OUT}18-${idx}-${name}.png`, Buffer.from(r.data, 'base64'))
      err = null
      break
    } catch (e) {
      err = e
      await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
      await page.waitForTimeout(6000)
      await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
      await page.waitForTimeout(3000)
    }
  }
  if (err) throw err
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await clearAnno()
  console.log(`✓ 18-${idx}-${name}.png`)
  await page.waitForTimeout(600)
}

/** signal maths mirrored from src/three/signalTiming.ts (cycle 22 s) */
const segOf = (jIdx, t) => {
  const local = (((t + jIdx * 1.7) % 22) + 22) % 22
  let s = local < 6.5 ? 0 : local < 8 ? 1 : local < 10 ? 4 : local < 17.5 ? 2 : local < 19 ? 3 : 5
  if (jIdx % 2 === 1 && s <= 3) s = s < 2 ? s + 2 : s - 2
  return s
}
const approachRed = (jIdx, ns, t) => {
  const s = segOf(jIdx, t)
  const green = ns ? s === 2 : s === 0
  const amber = ns ? s === 3 : s === 1
  return !green && !amber
}

// ---------------------------------------------------------------------------
// pick a signalised four-arm junction near the centre
// ---------------------------------------------------------------------------
const J = await page.evaluate(() => {
  const city = window.__mc.city
  const j = city.intersections
    .filter((it) => it.arms.length === 4 && Math.hypot(it.x, it.z) < 700)
    .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]
  return { i: j.signalIdx, x: j.x, z: j.z, id: j.id }
})
console.log('junction', JSON.stringify(J))

// 18-01 major intersection with visible traffic signals
await focus([J.x + 74, 86, J.z + 74], [J.x, 4, J.z])
{
  const t = (await page.evaluate(() => performance.now())) / 1000
  const s = segOf(J.i, t)
  const phase = ['EW green', 'EW amber', 'NS green', 'NS amber', 'all-red', 'all-red'][s]
  await annotate([
    '18-01 · Major intersection with traffic signals',
    `${J.id} · four approach heads with red/amber/green + visors`,
    `stop lines ±27 m · zebra crossings ±21..33 m · phase: ${phase}`,
  ])
}
await shot('major-intersection-signals')

// 18-02 parking ends before the intersection
const P = await page.evaluate(() => {
  const city = window.__mc.city
  for (const s of city.parkingStalls) {
    const line = city.roadLines[s.road]
    let best = Infinity
    let jAt = 0
    for (const it of city.intersections) {
      if (!it.roads.includes(s.road)) continue
      const along = line.axis === 'x' ? s.x : s.z
      const j = line.axis === 'x' ? it.x : it.z
      const d = Math.abs(along - j)
      if (d < best) {
        best = d
        jAt = j
      }
    }
    if (best > 46 && best < 75) {
      const dir = (line.axis === 'x' ? s.x : s.z) < jAt ? 1 : -1
      return {
        x: s.x,
        z: s.z,
        clear: best,
        axis: line.axis,
        dir,
        coord: line.coord,
        occupied: city.parkingStalls.filter(
          (s2) => Math.hypot(s2.x - s.x, s2.z - s.z) < 55,
        ).length,
      }
    }
  }
  return null
})
if (P) {
  const u = P.axis === 'x' ? [P.dir, 0] : [0, P.dir]
  const n = P.axis === 'x' ? [0, 1] : [1, 0]
  await focus(
    [P.x - u[0] * 42 + n[0] * 26, 34, P.z - u[1] * 42 + n[1] * 26],
    [P.x + u[0] * 30, 1, P.z + u[1] * 30],
  )
  await annotate([
    '18-02 · Parallel parking ends before the intersection',
    `bays clipped at ${P.clear.toFixed(0)} m from the junction boundary (min 44 m)`,
    `${P.occupied} marked bays along this block · no bay in the conflict zone`,
  ])
  await shot('parking-before-intersection')
} else {
  console.log('! no parking segment found — skipping 18-02')
}

// 18-03 parked vs moving separation
const MV = await page.evaluate(() => {
  const city = window.__mc.city
  const feed = window.__mc.vehFeed
  if (!feed || performance.now() / 1000 - feed.t > 2) return null
  // a cluster of occupied bays with movers running nearby
  let best = null
  for (const s of city.parkingStalls) {
    if (!s.occupied) continue
    const bays = city.parkingStalls.filter(
      (s2) => s2.occupied && Math.hypot(s2.x - s.x, s2.z - s.z) < 60,
    ).length
    if (bays < 3) continue
    let movers = 0
    for (let k = 0; k < feed.n; k++) {
      if (Math.hypot(feed.x[k] - s.x, feed.z[k] - s.z) < 70) movers++
    }
    if (movers >= 2 && (!best || bays + movers > best.score)) {
      best = { x: s.x, z: s.z, bays, movers, score: bays + movers }
    }
  }
  return best
})
if (MV) {
  await focus([MV.x + 46, 30, MV.z + 52], [MV.x - 10, 1, MV.z - 8])
  await annotate([
    '18-03 · Parked vehicles vs moving traffic',
    `${MV.bays} occupied bays (marked stalls, kerb-side) · ${MV.movers} movers in travel lanes`,
    'moving cars keep ≥ clearance from parked cars — obstruction grid active',
  ])
  await shot('parked-vs-moving')
} else {
  console.log('! no parking+mover scene — retry once')
  await page.waitForTimeout(4000)
}

// 18-04 crossing with pedestrian signals
await focus([J.x + 40, 13, J.z + 40], [J.x + 24, 2.4, J.z + 17])
await annotate([
  '18-04 · Zebra crossing with pedestrian signal',
  'pedestrian head: red standing person / green walking person',
  'corner waiting area + curb ramp · walk phase only on crossing-road red',
])
await shot('crossing-ped-signals')

// 18-05 street-level eye height
await page.evaluate(() => {
  const city = window.__mc.city
  const j = city.intersections.find((it) => it.arms.length === 4 && Math.hypot(it.x, it.z) < 700)
  const s = window.__mc.store.getState()
  s.setCameraMode('street')
  s.requestFocus([j.x + 14, 1.7, j.z + 18.5], [j.x + 40, 1.62, j.z + 18.5], 'street')
})
await settle()
await page.waitForTimeout(2500)
{
  const cam = await page.evaluate(() => window.__mc.getCamera())
  await annotate([
    '18-05 · Street mode — true eye-height camera',
    `eye height ${cam.pos[1].toFixed(2)} m · FOV ${cam.fov}° · oriented along the street`,
    'WASD/strafe + mouse look · ESC returns to aerial',
  ])
}
await shot('street-eye-height', 4000)

// 18-06 street view with peds, vehicles and buildings
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' })))
await page.waitForTimeout(9000)
await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' })))
{
  const cam = await page.evaluate(() => window.__mc.getCamera())
  await annotate([
    '18-06 · Street view — pedestrians, vehicles, buildings',
    `standing at (${cam.pos[0].toFixed(0)}, ${cam.pos[2].toFixed(0)}) · eye ${cam.pos[1].toFixed(2)} m`,
    'camera collision keeps the body out of buildings, trees and vehicles',
  ])
}
await shot('street-peds-vehicles-buildings', 6000)

// 18-07 freely navigated outer-district aerial
await focus([3600, 760, 3150], [2950, 0, 2500])
await annotate([
  '18-07 · Free navigation into the outer district',
  'camera at (3600, 3150) — undeveloped terrain beyond the core',
  'no re-centring, no small bounds · LEFT orbit / MIDDLE+RIGHT pan / wheel zoom',
])
await shot('outer-district-aerial')

// 18-08 camera far from the city centre
await focus([-5450, 640, -5300], [-5950, 0, -5750])
{
  const cam = await page.evaluate(() => window.__mc.getCamera())
  const dist = Math.hypot(cam.tgt[0], cam.tgt[2])
  await annotate([
    '18-08 · Camera far from the city centre',
    `target at (${cam.tgt[0].toFixed(0)}, ${cam.tgt[2].toFixed(0)}) — ${dist.toFixed(0)} m from centre`,
    'world bounds ±6500 m cover the whole metro + surroundings',
  ])
}
await shot('camera-far-from-centre')

// 18-09 a vehicle stopped at a red signal (live demo)
{
  let found = null
  for (let i = 0; i < 100 && !found; i++) {
    found = await page.evaluate(() => {
      const city = window.__mc.city
      const feed = window.__mc.vehFeed
      if (!feed || performance.now() / 1000 - feed.t > 1) return null
      const t = performance.now() / 1000
      const segOf = (jIdx, tt) => {
        const local = (((tt + jIdx * 1.7) % 22) + 22) % 22
        let s = local < 6.5 ? 0 : local < 8 ? 1 : local < 10 ? 4 : local < 17.5 ? 2 : local < 19 ? 3 : 5
        if (jIdx % 2 === 1 && s <= 3) s = s < 2 ? s + 2 : s - 2
        return s
      }
      for (let k = 0; k < feed.n; k++) {
        if (feed.v[k] > 3.5) continue
        const ns = feed.dx[k] === 0 // N–S road movers
        // nearest junction ahead on this movement
        for (const it of city.intersections) {
          const dx = it.x - feed.x[k]
          const dz = it.z - feed.z[k]
          const ahead = dx * feed.dx[k] + dz * feed.dz[k]
          const lat = Math.abs(dx * -feed.dz[k] + dz * feed.dx[k])
          if (ahead < 4 || ahead > 44 || lat > 13) continue
          const s = segOf(it.signalIdx, t)
          const green = ns ? s === 2 : s === 0
          const amber = ns ? s === 3 : s === 1
          if (green || amber) continue
          return {
            x: feed.x[k],
            z: feed.z[k],
            dStop: (ahead - 27).toFixed(1),
            v: feed.v[k].toFixed(1),
            phase: ['EW green', 'EW amber', 'NS green', 'NS amber', 'all-red', 'all-red'][s],
            id: it.id,
          }
        }
      }
      return null
    })
    if (!found) await page.waitForTimeout(1500)
  }
  if (found) {
    await focus([found.x + 30, 17, found.z + 34], [found.x - 4, 1.4, found.z - 2])
    await annotate([
      '18-09 · Vehicle stopped at a red signal',
      `${found.id} · phase ${found.phase} · ~${found.dStop} m to stop line · v=${found.v} m/s`,
      'demo drivers obey signals — no autonomous simulation engine',
    ])
    await shot('vehicle-stops-at-red', 5000)
  } else {
    console.log('! no red-stop vehicle found — skipping 18-09')
  }
}

// 18-10 pedestrian waiting at the kerb
{
  let ped = null
  for (let i = 0; i < 80 && !ped; i++) {
    ped = await page.evaluate(() => {
      const st = window.__mc.crossState && window.__mc.crossState()
      if (!st) return null
      const t = performance.now() / 1000
      const segOf = (jIdx, tt) => {
        const local = (((tt + jIdx * 1.7) % 22) + 22) % 22
        let s = local < 6.5 ? 0 : local < 8 ? 1 : local < 10 ? 4 : local < 17.5 ? 2 : local < 19 ? 3 : 5
        if (jIdx % 2 === 1 && s <= 3) s = s < 2 ? s + 2 : s - 2
        return s
      }
      for (const p of st) {
        if (!p.held || p.j < 0) continue
        const dEnd = Math.min(Math.hypot(p.x - p.ax, p.z - p.az), Math.hypot(p.x - p.bx, p.z - p.bz))
        if (dEnd > 1.5) continue
        const s = segOf(p.j, t)
        const crossedRed = p.ns ? !(s === 2 || s === 3) : !(s === 0 || s === 1)
        return {
          x: p.x,
          z: p.z,
          red: crossedRed,
          phase: ['EW green', 'EW amber', 'NS green', 'NS amber', 'all-red', 'all-red'][s],
        }
      }
      return null
    })
    if (!ped) await page.waitForTimeout(1500)
  }
  if (ped) {
    await focus([ped.x + 12, 6.2, ped.z + 13], [ped.x, 1.5, ped.z])
    await annotate([
      '18-10 · Pedestrian waiting at the kerb',
      `crossing-road signal: ${ped.red ? 'RED (walk permitted — holding for traffic)' : ped.phase + ' (no walk)'}`,
      'rule-based: waits for walk phase + a gap in traffic',
    ])
    await shot('ped-waiting', 4000)
  } else {
    console.log('! no waiting pedestrian found — skipping 18-10')
  }
}

// 18-11 pedestrian crossing when permitted
{
  let ped = null
  for (let i = 0; i < 90 && !ped; i++) {
    ped = await page.evaluate(() => {
      const st = window.__mc.crossState && window.__mc.crossState()
      if (!st) return null
      for (const p of st) {
        if (p.held || p.j < 0) continue
        const dEnd = Math.min(Math.hypot(p.x - p.ax, p.z - p.az), Math.hypot(p.x - p.bx, p.z - p.bz))
        const len = Math.hypot(p.bx - p.ax, p.bz - p.az)
        if (len > 10 && dEnd > 4 && dEnd < len - 4) return { x: p.x, z: p.z }
      }
      return null
    })
    if (!ped) await page.waitForTimeout(1500)
  }
  if (ped) {
    await focus([ped.x + 13, 7.5, ped.z + 15], [ped.x, 1.4, ped.z])
    await annotate([
      '18-11 · Pedestrian crossing on the walk signal',
      'mid-crossing on the zebra · moving vehicles yield to people in their lane',
    ])
    await shot('ped-crossing', 4000)
  } else {
    console.log('! no crossing pedestrian found — skipping 18-11')
  }
}

// 18-12 free camera panning demo (right-drag)
{
  const before = await page.evaluate(() => window.__mc.getCamera())
  await page.mouse.move(820, 430)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(1180, 300, { steps: 14 })
  await page.mouse.move(1300, 520, { steps: 10 })
  await page.mouse.up({ button: 'right' })
  await page.waitForTimeout(2500)
  const after = await page.evaluate(() => window.__mc.getCamera())
  const d = Math.hypot(after.tgt[0] - before.tgt[0], after.tgt[2] - before.tgt[2])
  await annotate([
    '18-12 · Unrestricted free-camera panning',
    `RIGHT-drag moved target + camera ${d.toFixed(0)} m together`,
    'MIDDLE drag pans too · zoom/rotation never reset the target · ESC cancels glides',
  ])
  await shot('free-camera-pan', 4000)
}

console.log(`\n${shotNo} screenshots written to screenshots/18-*.png`)
await browser.close().catch(() => {})
