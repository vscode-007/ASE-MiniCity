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
  const pts = [
    ['avenue-x0-z-620', 0, -620],
    ['avenue-x0-z-500', 0, -500],
    ['ew-road-z-360', -100, -360],
    ['minor-x72-z-500', 72, -500],
  ]
  const out = {}
  const meshes = []
  window.__mc.scene.traverse((o) => {
    if (o.isMesh && o.geometry && !o.isInstancedMesh) {
      o.geometry.computeBoundingBox()
      const bb = o.geometry.boundingBox
      if (bb) meshes.push({ o, bb })
    }
  })
  for (const [name, x, z] of pts) {
    out[name] = meshes
      .filter(({ bb }) => x >= bb.min.x - 0.01 && x <= bb.max.x + 0.01 && z >= bb.min.z - 0.01 && z <= bb.max.z + 0.01 && 0.17 >= bb.min.y && bb.max.y < 6)
      .map(({ o, bb }) => ({
        n: o.name || '(unnamed)',
        mat: o.material?.color?.getHexString?.() ?? '?',
        map: !!o.material?.map,
        y: [+bb.min.y.toFixed(3), +bb.max.y.toFixed(3)],
        v: o.geometry.attributes.position?.count,
        x: [+bb.min.x.toFixed(0), +bb.max.x.toFixed(0)],
        z: [+bb.min.z.toFixed(0), +bb.max.z.toFixed(0)],
      }))
  }
  return out
})
console.log(JSON.stringify(res, null, 1))
await browser.close()
