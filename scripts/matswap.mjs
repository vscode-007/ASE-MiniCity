import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.type(), m.text().slice(0, 400)) })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(4000)
await page.evaluate(() => window.__mc.store.getState().requestFocus([0, 240, -500], [0, 0, -500], 'street'))
await page.waitForTimeout(150)
await page.evaluate(() => window.__mc.stepCamera(700))
await page.waitForTimeout(300)
// swap asphalt material for a basic red one
console.log('swap:', await page.evaluate(() => {
  let hit = null
  window.__mc.scene.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position?.count === 576) hit = o
  })
  if (!hit) return 'not found'
  const info = {
    visible: hit.visible,
    frustumCulled: hit.frustumCulled,
    matType: hit.material.type,
    hasMap: !!hit.material.map,
    mapReady: hit.material.map ? { image: !!hit.material.map.image, version: hit.material.map.version, needsUpdate: hit.material.map.needsUpdate } : null,
    geoIndex: !!hit.geometry.index,
    drawRange: hit.geometry.drawRange.count,
    bsphere: hit.geometry.boundingSphere ? hit.geometry.boundingSphere.radius : 'uncomputed',
    parentVisible: hit.parent?.visible,
    renderOrder: hit.renderOrder,
  }
  info.bsCenter = hit.geometry.boundingSphere.center.toArray().map((x) => +x.toFixed(1))
  // force no cull + red + no map
  hit.frustumCulled = false
  hit.material = Object.assign(Object.create(Object.getPrototypeOf(hit.material)), hit.material)
  hit.material.map = null
  hit.material.vertexColors = false
  hit.material.color.set(0xff0000)
  hit.material.needsUpdate = true
  return info
}))
await page.waitForTimeout(600)
const shot = async (name) => {
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(20))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `screenshots/${name}.png`, timeout: 240000 })
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(300)
  console.log('✓', name)
}
await shot('matswap')
await browser.close()
