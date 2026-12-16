import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.pick, null, { timeout: 60000 })
await page.waitForTimeout(6000)
await page.evaluate(() => window.__mc.store.getState().requestFocus([0, 120, -300], [0, 0, -360], 'street'))
for (let i = 0; i < 100; i++) {
  if (!(await page.evaluate(() => !!window.__mc.store.getState().cameraGoal))) break
  await page.waitForTimeout(300)
}
await page.evaluate(() => window.__mc.stepCamera?.(400))
await page.waitForTimeout(6000)
const out = await page.evaluate(() => {
  const sample = (PX, PZ) => {
    const V = window.__mc.scene.position.constructor
    const all = []
    window.__mc.scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh) return
      const geo = o.geometry
      if (!geo?.attributes?.position) return
      geo.computeBoundingBox()
      const bb = geo.boundingBox
      if (!bb) return
      if (bb.max.x - bb.min.x > 4000) return // skip sky/water shells
      const min = new V(bb.min.x, bb.min.y, bb.min.z).applyMatrix4(o.matrixWorld)
      const max = new V(bb.max.x, bb.max.y, bb.max.z).applyMatrix4(o.matrixWorld)
      if (PX < Math.min(min.x, max.x) || PX > Math.max(min.x, max.x)) return
      if (PZ < Math.min(min.z, max.z) || PZ > Math.max(min.z, max.z)) return
      const pos = geo.attributes.position
      const col = geo.attributes.color
      const idx = geo.index
      const triCount = idx ? idx.count / 3 : pos.count / 3
      const get = (i) => (idx ? idx.getX(i) : i)
      for (let t = 0; t < triCount; t++) {
        const a = get(t * 3), b = get(t * 3 + 1), c = get(t * 3 + 2)
        const ax = pos.getX(a), ay = pos.getY(a), az = pos.getZ(a)
        const bx = pos.getX(b), by = pos.getY(b), bz = pos.getZ(b)
        const cx = pos.getX(c), cy = pos.getY(c), cz = pos.getZ(c)
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz)
        if (Math.abs(d) < 1e-9) continue
        const l1 = ((bz - cz) * (PX - cx) + (cx - bx) * (PZ - cz)) / d
        const l2 = ((cz - az) * (PX - cx) + (ax - cx) * (PZ - cz)) / d
        const l3 = 1 - l1 - l2
        if (l1 < -0.001 || l2 < -0.001 || l3 < -0.001) continue
        const y = l1 * ay + l2 * by + l3 * cy
        let hex = null
        if (col) {
          const r = l1 * col.getX(a) + l2 * col.getX(b) + l3 * col.getX(c)
          const g = l1 * col.getY(a) + l2 * col.getY(b) + l3 * col.getY(c)
          const bl = l1 * col.getZ(a) + l2 * col.getZ(b) + l3 * col.getZ(c)
          hex = '#' + [r, g, bl].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
        }
        all.push({
          meshId: o.id,
          y: +y.toFixed(3),
          color: hex,
          hasMap: !!o.material?.map,
          verts: [
            [+ax.toFixed(1), +ay.toFixed(2), +az.toFixed(1)],
            [+bx.toFixed(1), +by.toFixed(2), +bz.toFixed(1)],
            [+cx.toFixed(1), +cy.toFixed(2), +cz.toFixed(1)],
          ],
        })
      }
    })
    all.sort((a, b) => b.y - a.y)
    return all.slice(0, 3)
  }
  return {
    strip: sample(-10.1, -325.9),
    strip2: sample(-9.5, -310),
    westSidewalk: sample(-18, -320),
    westSidewalk2: sample(-18.5, -305),
    eastSidewalk: sample(18, -320),
    median: sample(0.5, -310),
    southArm: sample(-10, -395),
    farSidewalk: sample(-18, -700),
  }
})
console.log(JSON.stringify(out, null, 1))
await browser.close()
