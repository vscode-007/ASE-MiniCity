// City-wide: do cars cross junction boxes on green? What phase is (0,-360) in?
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
await page.waitForFunction(() => window.__mc?.scene && window.__mc?.city, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const out = await page.evaluate(async () => {
  const sig = await import('/src/three/signalTiming.ts')
  let veh = null
  window.__mc.scene.traverse((o) => {
    if (!veh && o.isInstancedMesh && o.count > 1000 && (o.name || '').startsWith('veh')) veh = o
  })
  if (!veh) return { error: 'no veh mesh' }
  const m = new veh.matrix.constructor()
  const read = () => {
    const arr = new Float32Array(veh.count * 3)
    for (let i = 0; i < veh.count; i++) {
      veh.getMatrixAt(i, m)
      arr[i * 3] = m.elements[12]
      arr[i * 3 + 2] = m.elements[14]
    }
    return arr
  }
  const inter = window.__mc.city.intersections || []
  const j0 = inter.findIndex((p) => Math.abs(p.x) < 1 && Math.abs(p.z + 360) < 1)
  const samples = []
  let prev = null
  const T = 34
  for (let t = 0; t <= T; t += 1) {
    const cur = read()
    if (prev) {
      const speeds = new Float32Array(veh.count)
      for (let i = 0; i < veh.count; i++) {
        speeds[i] = Math.hypot(cur[i * 3] - prev[i * 3], cur[i * 3 + 2] - prev[i * 3 + 2])
      }
      samples.push({ t, pos: cur, speeds })
    }
    prev = cur
    await new Promise((r) => setTimeout(r, 1000))
  }
  // crossings at ANY junction (boxes from intersections, ±14)
  const crossIds = new Set()
  const perJ = new Map()
  for (const s of samples) {
    for (let i = 0; i < veh.count; i++) {
      if (s.speeds[i] < 0.5) continue
      const x = s.pos[i * 3], z = s.pos[i * 3 + 2]
      for (let j = 0; j < inter.length; j++) {
        if (Math.abs(x - inter[j].x) < 14 && Math.abs(z - inter[j].z) < 14) {
          crossIds.add(i)
          perJ.set(j, (perJ.get(j) || 0) + 1)
          break
        }
      }
    }
  }
  // phase trace for junction j0 (sampled each second)
  const phases = []
  const t0 = performance.now() / 1000
  for (let k = 0; k < 18; k++) {
    const t = performance.now() / 1000 - t0
    phases.push({
      s: +t.toFixed(1),
      ew: sig.approachState(j0, false, t),
      ns: sig.approachState(j0, true, t),
    })
    await new Promise((r) => setTimeout(r, 1000))
  }
  // approach queue distances for j0: nearest car per arm each second (final + min)
  const armStats = { S: [], N: [], W: [], E: [] }
  for (const s of samples) {
    const best = { S: 1e9, N: 1e9, W: 1e9, E: 1e9 }
    for (let i = 0; i < veh.count; i++) {
      const x = s.pos[i * 3], z = s.pos[i * 3 + 2]
      const dx = x - 0, dz = z + 360
      if (Math.abs(dx) < 16 && dz < -20 && dz > -80) best.S = Math.min(best.S, -dz) // south of centre
      if (Math.abs(dx) < 16 && dz > 20 && dz < 80) best.N = Math.min(best.N, dz)
      if (Math.abs(dz) < 16 && dx < -20 && dx > -80) best.W = Math.min(best.W, -dx)
      if (Math.abs(dz) < 16 && dx > 20 && dx < 80) best.E = Math.min(best.E, dx)
    }
    armStats.S.push(+best.S.toFixed(0)); armStats.N.push(+best.N.toFixed(0))
    armStats.W.push(+best.W.toFixed(0)); armStats.E.push(+best.E.toFixed(0))
  }
  return {
    junctionIndex: j0,
    totalIntersections: inter.length,
    crossers: crossIds.size,
    perJunctionCrossSamples: [...perJ.entries()].slice(0, 15),
    phaseTrace: phases,
    approachDistFromCentre: armStats,
    samples: samples.length,
  }
})
console.log(JSON.stringify(out, null, 1))
await browser.close()
