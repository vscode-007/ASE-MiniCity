// Track real movers near junction (0,-360): distance + speed vs signal phase.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib: /tmp/lib'.replace(' ', '') },
})
const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene && window.__mc?.city, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const out = await page.evaluate(async () => {
  const sig = await import('/src/three/signalTiming.ts')
  let veh = null
  window.__mc.scene.traverse((o) => {
    if (!veh && o.isInstancedMesh && o.count > 1000 && (o.name || '').startsWith('veh')) veh = o
  })
  const m = new veh.matrix.constructor()
  const inter = window.__mc.city.intersections
  const jIdx = inter.findIndex((p) => Math.abs(p.x) < 1 && Math.abs(p.z + 360) < 1)
  const JZ = -360
  const read = () => {
    const a = new Float32Array(veh.count * 3)
    for (let i = 0; i < veh.count; i++) {
      veh.getMatrixAt(i, m)
      a[i * 3] = m.elements[12]
      a[i * 3 + 2] = m.elements[14]
    }
    return a
  }
  const rows = []
  let prev = null
  const t0 = performance.now() / 1000
  const tracked = new Set()
  for (let k = 0; k < 40; k++) {
    const cur = read()
    const t = performance.now() / 1000 - t0
    const line = { t: +t.toFixed(1), ew: sig.approachState(jIdx, false, t), ns: sig.approachState(jIdx, true, t), cars: [] }
    for (let i = 0; i < veh.count; i++) {
      const x = cur[i * 3], z = cur[i * 3 + 2]
      const dx = x, dz = z - JZ
      const dist = Math.hypot(dx, dz)
      if (dist > 75) continue
      const speed = prev ? Math.hypot(cur[i * 3] - prev[i * 3], cur[i * 3 + 2] - prev[i * 3 + 2]) : 0
      if (speed > 0.8) tracked.add(i)
      if (!tracked.has(i)) continue
      // arm + distance along arm from centre
      let arm = null, along = 0
      if (Math.abs(dx) < 16 && dz < -18) { arm = 'S'; along = -dz }
      else if (Math.abs(dx) < 16 && dz > 18) { arm = 'N'; along = dz }
      else if (Math.abs(dz) < 16 && dx < -18) { arm = 'W'; along = -dx }
      else if (Math.abs(dz) < 16 && dx > 18) { arm = 'E'; along = dx }
      if (!arm) continue
      line.cars.push({ i, arm, along: +along.toFixed(1), v: +speed.toFixed(1), inBox: Math.abs(dx) < 14 && Math.abs(dz) < 14 })
    }
    rows.push(line)
    prev = cur
    await new Promise((r) => setTimeout(r, 1000))
  }
  return { jIdx, rows }
})
// compact print
for (const r of out.rows) {
  const cars = r.cars.map((c) => `${c.arm}${c.i}:d${c.along},v${c.v}${c.inBox ? ',BOX' : ''}`).join(' ')
  console.log(`t=${r.t} ew=${r.ew} ns=${r.ns} | ${cars}`)
}
await browser.close()
