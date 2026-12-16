import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 500 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(3000)
const res = await page.evaluate(() => {
  const px = 0, pz = -500
  const statics = []
  const instanced = []
  window.__mc.scene.traverse((o) => {
    if (!o.isMesh || !o.geometry) return
    const m = o.material
    const col = m?.color?.getHexString?.() ?? null
    if (o.isInstancedMesh) {
      instanced.push({ v: o.geometry.attributes.position?.count, n: o.count, col, y: +o.position.y.toFixed(2), name: o.name || '' })
      return
    }
    const geo = o.geometry
    const pos = geo.attributes.position
    if (!pos) return
    const idx = geo.index
    const n = idx ? idx.count : pos.count
    let found = null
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
      if (!(neg && posv)) {
        found = +((pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3).toFixed(3)
        break
      }
    }
    if (found === null) return
    // vertex color sample of first vertex
    const vc = geo.attributes.color
    const vcHex = vc ? [vc.getX(0), vc.getY(0), vc.getZ(0)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('') : null
    statics.push({ y: found, v: pos.count, col, vc: vcHex, tr: !!m?.transparent, vis: o.visible, ro: o.renderOrder })
  })
  statics.sort((a, b) => b.y - a.y)
  return { statics: statics.slice(0, 16), instanced: instanced.slice(0, 30) }
})
console.log(JSON.stringify(res, null, 1))
await browser.close()
