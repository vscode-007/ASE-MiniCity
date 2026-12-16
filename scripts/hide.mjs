import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(4000)
await page.evaluate(() => window.__mc.store.getState().requestFocus([0, 240, -500], [0, 0, -500], 'street'))
await page.waitForTimeout(150)
await page.evaluate(() => window.__mc.stepCamera(700))
await page.waitForTimeout(300)
const tag = async (name) => {
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(20))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `screenshots/${name}.png`, timeout: 240000 })
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(300)
  console.log('✓', name)
}
const setHidden = async (count, vis) => page.evaluate(([c, v]) => {
  let n = 0
  window.__mc.scene.traverse((o) => {
    if (o.isMesh && o.geometry?.attributes?.position?.count === c && !o.isInstancedMesh) {
      o.visible = v
      n++
    }
  })
  return n
}, [count, vis])
const settle = (ms) => page.waitForTimeout(ms)
console.log('terrain hidden:', await setHidden(134689, false))
await settle(700)
await tag('hide_terrain')
console.log('terrain restored:', await setHidden(134689, true))
await settle(500)
console.log('road hidden:', await setHidden(576, false))
await settle(700)
await tag('hide_road')
console.log('road restored:', await setHidden(576, true))
await settle(500)
console.log('marks hidden:', await setHidden(87580, false))
await settle(700)
await tag('hide_marks')
console.log('marks restored:', await setHidden(87580, true))
await settle(500)
console.log('walk hidden:', await setHidden(6080, false))
await settle(700)
await tag('hide_walk')
console.log('walk restored:', await setHidden(6080, true))
await browser.close()
