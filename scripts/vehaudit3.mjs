import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.city, null, { timeout: 60000 })
const report = await page.evaluate(() => {
  const city = window.__mc.city
  const plazas = city.roads.filter((r) => r.kind === 'plaza')
  const asphalt = city.roads.filter((r) => r.kind === 'street' || r.kind === 'avenue')
  const hlFor = (k) => (k === 'bus' ? 5.0 : k === 'truck' ? 4.2 : k === 'emergency' ? 3.0 : k === 'minibus' ? 3.0 : k === 'van' ? 2.6 : k === 'motorcycle' ? 1.0 : 2.4)
  const corners = (x, z, hl, hw, rot) => {
    const c = Math.cos(rot), s = Math.sin(rot)
    return [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]].map(([lx, lz]) => [x + lx * c - lz * s, z + lx * s + lz * c])
  }
  const hitsRect = (pts, r) => pts.some(([px, pz]) => Math.abs(px - r.x) <= r.w / 2 && Math.abs(pz - r.z) <= r.d / 2)
  const onTarFoot = (pts) => pts.every(([px, pz]) => asphalt.some((r) => Math.abs(px - r.x) <= r.w / 2 && Math.abs(pz - r.z) <= r.d / 2))
  const offenders = []
  for (let i = 0; i < city.vehicles.length; i++) {
    const v = city.vehicles[i]
    if (v.y >= 5) continue
    const pts = corners(v.x, v.z, hlFor(v.kind), 1.05, v.rot)
    const onPlaza = plazas.filter((r) => hitsRect(pts, r))
    if (onPlaza.length) {
      offenders.push({ i, kind: v.kind, parked: !!v.parked, demo: !!v.demo, pos: [Math.round(v.x), Math.round(v.z)], plazas: onPlaza.length, fullyOnTar: onTarFoot(pts) })
    }
  }
  // also: demo movers whose FUTURE path footprint hits a plaza (sample coarse)
  const moverPathOffenders = []
  for (const v of city.vehicles) {
    if (!v.demo || v.y >= 5) continue
    const l = city.roadLines[v.demo.lineIdx]
    const lane = l.axis === 'x' ? v.z - l.coord : v.x - l.coord
    const yaw = l.axis === 'x' ? (v.demo.dir > 0 ? 0 : Math.PI) : (v.demo.dir > 0 ? -Math.PI / 2 : Math.PI / 2)
    let hit = 0
    for (let t = l.from + 14; t <= l.to - 14; t += 4) {
      const x = l.axis === 'x' ? t : l.coord + lane
      const z = l.axis === 'x' ? l.coord + lane : t
      const pts = corners(x, z, hlFor(v.kind), 1.05, yaw)
      if (plazas.some((r) => hitsRect(pts, r))) hit++
    }
    if (hit > 0) moverPathOffenders.push({ kind: v.kind, line: v.demo.lineIdx, lane: +lane.toFixed(1), hitSamples: hit, pos: [Math.round(v.x), Math.round(v.z)] })
  }
  return { staticOffenders: offenders.length, sample: offenders.slice(0, 25), moverPathOffenders: moverPathOffenders.length, moverSample: moverPathOffenders.slice(0, 25) }
})
console.log(JSON.stringify(report, null, 1))
await browser.close()
