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
  const plazas = city.roads.filter((r) => r.kind === 'plaza')
  const onTar = (x, z) => asphalt.some((r) => Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2)
  const onPlaza = (x, z) => plazas.some((r) => Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2)
  // vehicles fully off tar (centre not on asphalt), excluding bank-road ribbons (near river)
  const off = []
  for (let i = 0; i < city.vehicles.length; i++) {
    const v = city.vehicles[i]
    if (v.y >= 5) continue
    if (onTar(v.x, v.z)) continue
    off.push({ i, kind: v.kind, parked: !!v.parked, demo: !!v.demo, pos: [Math.round(v.x), Math.round(v.z)], onPlaza: onPlaza(v.x, v.z) })
  }
  // vehicles within 40 m of junction (0,-360)
  const near = []
  for (let i = 0; i < city.vehicles.length; i++) {
    const v = city.vehicles[i]
    if (v.y >= 5) continue
    const d = Math.hypot(v.x - 0, v.z + 360)
    if (d < 40) near.push({ i, kind: v.kind, parked: !!v.parked, demo: !!v.demo, pos: [Math.round(v.x), Math.round(v.z)], rot: +v.rot.toFixed(2), onTar: onTar(v.x, v.z), onPlaza: onPlaza(v.x, v.z), d: Math.round(d) })
  }
  // bank ribbon distance check for off-tar vehicles: distance to nearest bankRoad polyline point
  const bankPts = [...city.bankRoads.flatMap((b) => b.pts), ...city.quayRoad.pts]
  const nearBank = off.filter((o) => bankPts.some(([px, pz]) => Math.hypot(px - o.pos[0], pz - o.pos[1]) < 12))
  return { offCount: off.length, offSample: off.slice(0, 30), offNotBank: off.length - nearBank.length, nearJunction: near }
})
console.log(JSON.stringify(report, null, 1))
await browser.close()
