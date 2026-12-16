import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 500 } })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(3000)
const res = await page.evaluate(() => {
  let asphalt = null
  window.__mc.scene.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position?.count === 576) asphalt = o
  })
  if (!asphalt) return { err: 'no asphalt mesh' }
  const geo = asphalt.geometry
  const pos = geo.attributes.position
  const idx = geo.index
  const triAt = (px, pz) => {
    const n = idx ? idx.count : pos.count
    let hits = 0
    let ys = []
    for (let i = 0; i < n; i += 3) {
      const a = idx ? idx.getX(i) : i
      const b = idx ? idx.getX(i + 1) : i + 1
      const c = idx ? idx.getX(i + 2) : i + 2
      const ax = pos.getX(a), az = pos.getZ(a)
      const bx = pos.getX(b), bz = pos.getZ(b)
      const cx = pos.getX(c), cz = pos.getZ(c)
      const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz)
      const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz)
      const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az)
      const neg = d1 < 0 || d2 < 0 || d3 < 0
      const posv = d1 > 0 || d2 > 0 || d3 > 0
      if (!(neg && posv)) { hits++; ys.push(+((pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3).toFixed(2)) }
    }
    return { hits, ys }
  }
  // avenue x=0 points between E-W roads, minor x=72, E-W z=-650 (between -720/-576?)
  const pts = [
    ['ave0_z540', 0, -540],
    ['ave0_z460', 0, -460],
    ['ave0_z100', 0, -100],
    ['min72_z540', 72, -540],
    ['ew_z650_x100', 100, -650],
    ['ave0_z3000', 0, 300],
  ]
  const out = {}
  for (const [n, x, z] of pts) out[n] = triAt(x, z)
  // dump ALL quads: bbox of each triangle (first 40)
  const quads = []
  const n = idx ? idx.count : pos.count
  for (let i = 0; i < n; i += 3) {
    const a = idx ? idx.getX(i) : i
    const xs = [pos.getX(a), pos.getX(idx ? idx.getX(i + 1) : i + 1), pos.getX(idx ? idx.getX(i + 2) : i + 2)]
    const zs = [pos.getZ(a), pos.getZ(idx ? idx.getX(i + 1) : i + 1), pos.getZ(idx ? idx.getX(i + 2) : i + 2)]
    if (i % 6 === 0) quads.push(`[${Math.min(...xs).toFixed(0)}..${Math.max(...xs).toFixed(0)}]x[${Math.min(...zs).toFixed(0)}..${Math.max(...zs).toFixed(0)}]`)
  }
  out.quads = quads.slice(0, 45)
  return out
})
console.log(JSON.stringify(res, null, 1))
await browser.close()
