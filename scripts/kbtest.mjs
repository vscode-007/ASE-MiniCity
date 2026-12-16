import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 500 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store, null, { timeout: 60000 })
await page.waitForTimeout(4000)
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await page.waitForTimeout(300)
await page.evaluate(() => window.__mc.stepCamera(400))
await page.waitForTimeout(300)
const st0 = await page.evaluate(() => ({
  freeze: window.__mc.store.getState().debugFreeze,
  mode: window.__mc.store.getState().cameraMode,
  cam: window.__mc.getCamera(),
  goal: !!window.__mc.store.getState().cameraGoal,
}))
console.log('before', JSON.stringify(st0))
// people mesh inventory
const inv = await page.evaluate(() => {
  const n = window.__mc.city.people.length
  const found = []
  window.__mc.scene.traverse((o) => {
    if (o.isInstancedMesh && o.count === n) found.push({ v: o.geometry.attributes.position.count, n: o.count, vis: o.visible })
  })
  return { peopleN: n, found }
})
console.log('people meshes', JSON.stringify(inv))
// manual keydown + step
await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }))
})
await page.waitForTimeout(200)
await page.evaluate(() => window.__mc.stepCamera(600))
await page.waitForTimeout(200)
const st1 = await page.evaluate(() => {
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }))
  return { cam: window.__mc.getCamera() }
})
console.log('after manual keydown+step', JSON.stringify(st1))
// playwright keyboard
await page.keyboard.down('KeyW')
await page.waitForTimeout(400)
await page.evaluate(() => window.__mc.stepCamera(600))
await page.keyboard.up('KeyW')
await page.waitForTimeout(150)
console.log('after pw keyboard', JSON.stringify(await page.evaluate(() => window.__mc.getCamera())))
await browser.close()
