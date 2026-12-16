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
  const bankPts = [...city.bankRoads.flatMap((b) => b.pts), ...city.quayRoad.pts]
  const nearBank = (x, z) => bankPts.some(([px, pz]) => Math.hypot(px - x, pz - z) < 14)
  const off34 = []
  for (let i = 0; i < city.vehicles.length; i++) {
    const v = city.vehicles[i]
    if (v.y >= 5 || onTar(v.x, v.z) || nearBank(v.x, v.z)) continue
    off34.push({ i, kind: v.kind, parked: !!v.parked, demo: !!v.demo, pos: [Math.round(v.x), Math.round(v.z)], rot: +v.rot.toFixed(2) })
  }
  // corner box SE of junction (0,-360)
  const box = []
  for (let i = 0; i < city.vehicles.length; i++) {
    const v = city.vehicles[i]
    if (v.y >= 5) continue
    if (v.x > 8 && v.x < 70 && v.z > -430 && v.z < -330) box.push({ i, kind: v.kind, parked: !!v.parked, demo: !!v.demo, pos: [Math.round(v.x), Math.round(v.z)], rot: +v.rot.toFixed(2), onTar: onTar(v.x, v.z) })
  }
  // what road lines exist near the corner box?
  const linesNear = city.roadLines.filter((l) => (l.axis === 'x' ? Math.abs(l.coord + 385) < 40 : Math.abs(l.coord - 35) < 40)).map((l) => ({ axis: l.axis, coord: l.coord, from: l.from, to: l.to, major: l.major }))
  return { off34, box, linesNear }
})
console.log(JSON.stringify(report, null, 1))
await browser.close()
