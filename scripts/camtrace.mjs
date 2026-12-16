import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(7000)
console.log('boot', JSON.stringify(await page.evaluate(() => window.__mc.getCamera())))
await page.evaluate(() => window.__mc.store.getState().requestFocus([36, 26, -402], [0, 1.5, -358], 'street'))
for (let i = 0; i < 14; i++) {
  await page.waitForTimeout(1000)
  const s = await page.evaluate(() => {
    const st = window.__mc.store.getState()
    return { cam: window.__mc.getCamera(), goal: !!st.cameraGoal, mode: st.cameraMode, freeze: st.debugFreeze }
  })
  console.log(`t+${i + 1}s`, JSON.stringify(s))
}
await browser.close()
