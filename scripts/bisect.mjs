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
const n = await page.evaluate(() => window.__mc.scene.children.length)
console.log('children:', n)
// hide all root children that contain meshes
console.log('hid all:', await page.evaluate(() => {
  let h = 0
  for (const c of window.__mc.scene.children) {
    let m = 0
    c.traverse((o) => { if (o.isMesh) m++ })
    if (m > 0) { c.visible = false; h++ }
  }
  return h
}))
const shot = async (name) => {
  await page.waitForTimeout(500)
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(20))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `screenshots/${name}.png`, timeout: 240000 })
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(250)
}
await shot('bisect_none')
// show one at a time; log center pixel via readback done offline
for (let i = 0; i < n; i++) {
  const hasMesh = await page.evaluate((idx) => {
    const c = window.__mc.scene.children[idx]
    let m = 0
    c.traverse((o) => { if (o.isMesh) m++ })
    if (m === 0) return false
    c.visible = true
    return true
  }, i)
  if (!hasMesh) continue
  await shot(`bisect_k${i}`)
  await page.evaluate((idx) => { window.__mc.scene.children[idx].visible = false }, i)
  console.log('shot child', i)
}
await browser.close()
