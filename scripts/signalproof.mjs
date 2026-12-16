// Numeric proof: cars hold at red (speed ~0 at a stop line) while traffic elsewhere moves.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const out = await page.evaluate(async () => {
  // locate the vehicle instanced mesh
  let veh = null
  window.__mc.scene.traverse((o) => {
    if (!veh && o.isInstancedMesh && o.count > 1000 && (o.name || '').startsWith('veh')) veh = o
  })
  if (!veh) {
    // fall back: any big instanced mesh that moves
    window.__mc.scene.traverse((o) => {
      if (!veh && o.isInstancedMesh && o.count > 1000) veh = o
    })
  }
  if (!veh) return { error: 'vehicle mesh not found' }
  const m = new veh.matrix.constructor() // THREE.Matrix4 (veh.matrix is one)
  const read = () => {
    const arr = new Float32Array(veh.count * 3)
    for (let i = 0; i < veh.count; i++) {
      veh.getMatrixAt(i, m)
      // position = translation column
      arr[i * 3] = m.elements[12]
      arr[i * 3 + 1] = m.elements[13]
      arr[i * 3 + 2] = m.elements[14]
    }
    return arr
  }
  const samples = []
  const T = 44 // seconds (~3 signal cycles)
  const dt = 1.0
  let prev = null
  for (let t = 0; t <= T; t += dt) {
    const cur = read()
    if (prev) {
      const speeds = new Array(veh.count)
      for (let i = 0; i < veh.count; i++) {
        const dx = cur[i * 3] - prev[i * 3]
        const dz = cur[i * 3 + 2] - prev[i * 3 + 2]
        speeds[i] = Math.hypot(dx, dz) / dt
      }
      samples.push({ t, pos: cur, speeds })
    }
    prev = cur
    await new Promise((r) => setTimeout(r, dt * 1000))
  }
  // --- analysis: junction (0,-360), approaches within 70 m ---
  const JX = 0, JZ = -360
  const inBox = (x, z, hw, hd) => Math.abs(x - JX) <= hw && Math.abs(z - JZ) <= hd
  // per-vehicle: max speed overall (mover vs parked), stopped-time in an approach zone
  const report = { movers: 0, parked: 0, redHoldCandidates: [], greenMovers: [], crossers: [] }
  for (let i = 0; i < veh.count; i++) {
    let maxV = 0
    for (const s of samples) maxV = Math.max(maxV, s.speeds[i])
    const x0 = samples[0].pos[i * 3], z0 = samples[0].pos[i * 3 + 2]
    const nearJ = Math.abs(x0 - JX) < 90 && Math.abs(z0 - JZ) < 90
    if (maxV < 0.05) { report.parked++; continue }
    report.movers++
    if (!nearJ) continue
    // approach zones: 4 arms, 4..70 m from junction edge, on the carriageway
    const southArm = Math.abs(x0 - JX) < 16 && z0 < JZ - 20 && z0 > JZ - 75 // approaching northbound
    const northArm = Math.abs(x0 - JX) < 16 && z0 > JZ + 20 && z0 < JZ + 75
    const westArm = Math.abs(z0 - JZ) < 16 && x0 < JX - 20 && x0 > JX - 75
    const eastArm = Math.abs(z0 - JZ) < 16 && x0 > JX + 20 && x0 < JX + 75
    if (!(southArm || northArm || westArm || eastArm)) continue
    // stopped stretch: consecutive samples with speed < 0.15 while in the zone
    let run = 0, bestRun = 0, everStopped = false
    for (const s of samples) {
      const x = s.pos[i * 3], z = s.pos[i * 3 + 2]
      const inZone =
        (southArm && Math.abs(x - JX) < 16 && z < JZ - 20 && z > JZ - 75) ||
        (northArm && Math.abs(x - JX) < 16 && z > JZ + 20 && z < JZ + 75) ||
        (westArm && Math.abs(z - JZ) < 16 && x < JX - 20 && x > JX - 75) ||
        (eastArm && Math.abs(z - JZ) < 16 && x > JX + 20 && x < JX + 75)
      if (inZone && s.speeds[i] < 0.15) { run++; everStopped = true } else run = 0
      bestRun = Math.max(bestRun, run)
    }
    // final position vs stop line (34 m from centre): did it stop short of the box?
    const last = samples[samples.length - 1]
    const lx = last.pos[i * 3], lz = last.pos[i * 3 + 2]
    const arm = southArm ? 'S' : northArm ? 'N' : westArm ? 'W' : 'E'
    const along = arm === 'S' ? JZ - lz : arm === 'N' ? lz - JZ : arm === 'W' ? JX - lx : lx - JX // positive = distance from centre toward the approach end
    if (everStopped && bestRun >= 2) {
      report.redHoldCandidates.push({ i, arm, stoppedSec: bestRun, distFromStopLine: +(along + 34).toFixed(1) })
    } else if (maxV > 1 && along > 14 && along < 80) {
      report.greenMovers.push({ i, arm, maxV: +maxV.toFixed(1), along: +along.toFixed(1) })
    }
  }
  // junction crossers: movers that enter the box (|x|<14 && |z|<14) at any sample
  for (let i = 0; i < veh.count; i++) {
    for (const s of samples) {
      if (Math.abs(s.pos[i * 3] - JX) < 14 && Math.abs(s.pos[i * 3 + 2] - JZ) < 14 && s.speeds[i] > 0.5) {
        report.crossers.push(i)
        break
      }
    }
  }
  report.crossers = [...new Set(report.crossers)]
  report.samples = samples.length
  return report
})
console.log(JSON.stringify(out, null, 1))
await browser.close()
