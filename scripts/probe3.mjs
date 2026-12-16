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
await page.waitForFunction(() => window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(4000)
const dump = async (label) => {
  const d = await page.evaluate(() => {
    const s = window.__mc.store.getState()
    return { goal: s.cameraGoal, cam: window.__mc.getCamera(), mode: s.cameraMode }
  })
  console.log(label, JSON.stringify(d))
}
await dump('initial')
// pedestrian-height shot on major avenue x=0, looking along it
await page.evaluate(() => {
  window.__mc.store.getState().requestFocus([21, 2.0, -420], [18, 2.6, -300], 'street')
})
await page.waitForTimeout(200)
await dump('after-focus')
await page.evaluate(() => window.__mc.stepCamera(600))
await dump('after-step')
await page.waitForTimeout(500)
await dump('after-frames')
const shot = async (name) => {
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(30))
  await page.waitForTimeout(250)
  await page.screenshot({ path: `screenshots/${name}.png`, timeout: 240000 })
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(300)
  console.log('✓', name)
}
await shot('probe_ped')
await browser.close()
