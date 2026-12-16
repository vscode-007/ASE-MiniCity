import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(4000)
console.log(await page.evaluate(() => {
  let n = 0
  window.__mc.scene.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh && o.material && o.geometry.attributes.position?.count === 576) {
      o.material.side = 2 // DoubleSide
      o.material.needsUpdate = true
      n++
    }
    // also marks mesh
    if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position?.count === 87580) {
      o.material.side = 2
      o.material.needsUpdate = true
      n++
    }
  })
  return 'set doubleside on ' + n
}))
await page.evaluate(() => window.__mc.store.getState().requestFocus([0, 240, -500], [0, 0, -500], 'street'))
await page.waitForTimeout(150)
await page.evaluate(() => window.__mc.stepCamera(700))
await page.waitForTimeout(800)
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(20))
await page.waitForTimeout(200)
await page.screenshot({ path: 'screenshots/doubleside.png', timeout: 240000 })
console.log('✓ doubleside')
await browser.close()
