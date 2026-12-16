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
await page.waitForTimeout(4500)
const res = await page.evaluate(() => {
  const out = []
  window.__mc.scene.traverse((o) => {
    if (!o.isInstancedMesh) return
    const n = o.count
    // list everything
    // sample first instance matrix
    const m = o.instanceMatrix.array
    const px = m[12], py = m[13], pz = m[14]
    out.push({
      name: o.name || '(unnamed)',
      v: o.geometry.attributes.position?.count,
      n,
      i0: [+px.toFixed(1), +py.toFixed(1), +pz.toFixed(1)],
      visible: o.visible,
      parentVis: o.parent?.visible,
      matCol: o.material?.color?.getHexString?.(),
      frustum: o.frustumCulled,
      hasColor: !!o.instanceColor,
    })
  })
  // people-specific: look for unnamed instanced with v ~ torso-ish and n == people length
  const people = window.__mc.city.people.length
  return { people, meshes: out.slice(0, 120) }
})
console.log(JSON.stringify(res, null, 1))
await browser.close()
