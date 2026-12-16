// Audit: which vehicles (static or along their demo path) sit off the tarred asphalt?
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
  const asphalt = city.roads.filter((r) => r.kind === 'street' || r.kind === 'avenue')
  // car footprint: half-length 2.6 (bus 5.2), half-width 1.1
  const onTar = (x, z, hl, hw, rot) => {
    // sample 5 points: centre + 4 footprint corners (rot = yaw, forward +X)
    const c = Math.cos(rot), s = Math.sin(rot)
    const pts = [[0, 0]]
    for (const [lx, lz] of [[hl, hw], [hl, -hw], [-hl, hw], [-hl, -hw]]) pts.push([lx, lz])
    for (const [lx, lz] of pts) {
      const px = x + lx * c - lz * s
      const pz = z + lx * s + lz * c
      let ok = false
      for (const r of asphalt) {
        if (Math.abs(px - r.x) <= r.w / 2 && Math.abs(pz - r.z) <= r.d / 2) { ok = true; break }
      }
      if (!ok) return false
    }
    return true
  }
  const hlFor = (k) => (k === 'bus' ? 5.2 : k === 'truck' ? 4.4 : k === 'emergency' ? 3.2 : k === 'minibus' ? 3.2 : k === 'van' ? 2.8 : k === 'motorcycle' ? 1.1 : 2.6)
  const bad = []
  for (let i = 0; i < city.vehicles.length; i++) {
    const v = city.vehicles[i]
    if (v.y >= 5) continue // elevated highway deck handled separately
    const hl = hlFor(v.kind)
    if (v.demo) {
      const l = city.roadLines[v.demo.lineIdx]
      // sample the whole path
      const badT = []
      for (let t = l.from + 14; t <= l.to - 14; t += 8) {
        const x = l.axis === 'x' ? t : l.coord + (v.z - l.coord)
        const z = l.axis === 'x' ? l.coord + (v.z - l.coord) : t
        const yaw = l.axis === 'x' ? (v.demo.dir > 0 ? 0 : Math.PI) : (v.demo.dir > 0 ? -Math.PI / 2 : Math.PI / 2)
        if (!onTar(x, z, hl, 1.1, yaw)) badT.push(Math.round(t))
      }
      if (badT.length) bad.push({ i, kind: v.kind, demo: true, line: v.demo.lineIdx, offSamples: badT.length, first: badT[0], last: badT[badT.length - 1], pos: [Math.round(v.x), Math.round(v.z)] })
    } else {
      if (!onTar(v.x, v.z, hl, 1.1, v.rot)) bad.push({ i, kind: v.kind, demo: false, parked: !!v.parked, pos: [Math.round(v.x), Math.round(v.z)], y: v.y })
    }
  }
  // highway deck audit: deck half width 13
  const hwBad = []
  for (let i = 0; i < city.vehicles.length; i++) {
    const v = city.vehicles[i]
    if (v.y < 5) continue
    const vertical = Math.abs(v.x - 140) < 40
    const off = vertical ? Math.abs(v.x - 140) : Math.abs(v.z - 880)
    if (off > 13) hwBad.push({ i, pos: [Math.round(v.x), Math.round(v.z)], off: Math.round(off) })
  }
  return { total: city.vehicles.length, badCount: bad.length, bad: bad.slice(0, 40), hwBad: hwBad.slice(0, 20), hwBadCount: hwBad.length }
})
console.log(JSON.stringify(report, null, 1))
await browser.close()
