import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[c]', m.type(), m.text().slice(0, 300)) })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(4000)
// isolate: hide every root child except the roads group; inside roads, keep ONLY asphalt
console.log(await page.evaluate(() => {
  let roads = null
  let asphalt = null
  for (const c of window.__mc.scene.children) {
    let has576 = false
    c.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position?.count === 576) { has576 = true; asphalt = o } })
    let anyMesh = false
    c.traverse((o) => { if (o.isMesh) anyMesh = true })
    if (anyMesh) c.visible = has576 ? true : false
    if (has576) roads = c
  }
  if (!roads || !asphalt) return 'not found'
  const hidden = []
  roads.traverse((o) => {
    if (o.isMesh && o !== asphalt) { o.visible = false; hidden.push(o.geometry.attributes.position?.count) }
  })
  // fresh mesh with same geometry + fresh standard material
  const MeshCtor = asphalt.constructor
  const MatCtor = asphalt.material.constructor
  const fresh = new MeshCtor(asphalt.geometry, new MatCtor({ color: 0xff2200 }))
  fresh.frustumCulled = false
  fresh.position.y = 0.4
  window.__mc.scene.add(fresh)
  return JSON.stringify({ roadsIdx: window.__mc.scene.children.indexOf(roads), hidden, asphaltVisible: asphalt.visible })
}))
await page.evaluate(() => window.__mc.store.getState().requestFocus([0, 240, -500], [0, 0, -500], 'street'))
await page.waitForTimeout(150)
await page.evaluate(() => window.__mc.stepCamera(700))
await page.waitForTimeout(700)
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(20))
await page.waitForTimeout(200)
await page.screenshot({ path: 'screenshots/inner.png', timeout: 240000 })
console.log('✓ inner')
await browser.close()
