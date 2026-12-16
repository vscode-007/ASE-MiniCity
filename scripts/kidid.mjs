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
const info = await page.evaluate(() => {
  return window.__mc.scene.children.map((c, i) => {
    const verts = []
    const mats = new Set()
    let inst = 0
    c.traverse((o) => {
      if (o.isMesh) {
        if (o.isInstancedMesh) { inst++; return }
        verts.push(o.geometry.attributes.position?.count ?? 0)
        if (o.material?.color) mats.add(o.material.color.getHexString())
      }
    })
    if (verts.length === 0 && inst === 0) return null
    return { i, type: c.type, verts: verts.slice(0, 8), inst, mats: [...mats].slice(0, 6) }
  }).filter(Boolean)
})
console.log(JSON.stringify(info, null, 1))
await browser.close()
