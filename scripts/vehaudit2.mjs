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
  const onTar = (x, z) => asphalt.some((r) => Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2)
  // group demo vehicles by line; check line midpoint lateral coverage
  const lineBad = new Map()
  const staticBad = []
  for (let i = 0; i < city.vehicles.length; i++) {
    const v = city.vehicles[i]
    if (v.y >= 5) continue
    if (v.demo) {
      const l = city.roadLines[v.demo.lineIdx]
      const lane = l.axis === 'x' ? v.z - l.coord : v.x - l.coord
      // check 3 points on the line with this lane
      let bad = 0, n = 0
      for (const f of [0.25, 0.5, 0.75]) {
        const t = l.from + (l.to - l.from) * f
        const x = l.axis === 'x' ? t : l.coord + lane
        const z = l.axis === 'x' ? l.coord + lane : t
        n++; if (!onTar(x, z)) bad++
      }
      if (bad) lineBad.set(v.demo.lineIdx, (lineBad.get(v.demo.lineIdx) ?? 0) + 1)
    } else {
      if (!onTar(v.x, v.z)) staticBad.push({ i, kind: v.kind, parked: !!v.parked, pos: [Math.round(v.x), Math.round(v.z)] })
    }
  }
  const lineInfo = [...lineBad.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([li, n]) => {
    const l = city.roadLines[li]
    return { li, n, axis: l.axis, coord: l.coord, from: l.from, to: l.to, major: l.major }
  })
  // for the worst line, find the nearest asphalt rect to its coord
  if (lineInfo.length) {
    const l = city.roadLines[lineInfo[0].li]
    const near = asphalt
      .map((r) => ({ r, d: Math.abs((l.axis === 'x' ? r.z : r.x) - l.coord) }))
      .sort((a, b) => a.d - b.d).slice(0, 4)
    lineInfo[0].nearestAsphalt = near.map(({ r, d }) => ({ d: +d.toFixed(1), kind: r.kind, x: r.x, z: r.z, w: r.w, d: r.d }))
  }
  // static offenders: what's under them? nearest road rect of any kind
  const staticSummary = staticBad.slice(0, 30).map((s) => {
    let best = null
    for (const r of city.roads) {
      const dx = Math.max(0, Math.abs(s.pos[0] - r.x) - r.w / 2)
      const dz = Math.max(0, Math.abs(s.pos[1] - r.z) - r.d / 2)
      const dist = Math.hypot(dx, dz)
      if (!best || dist < best.dist) best = { dist: +dist.toFixed(1), kind: r.kind, y: r.y }
    }
    return { ...s, nearest: best }
  })
  return { lineBadCount: lineBad.size, lineInfo, staticBadCount: staticBad.length, staticSummary }
})
console.log(JSON.stringify(report, null, 1))
await browser.close()
