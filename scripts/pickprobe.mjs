import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
const cdp = await page.context().newCDPSession(page)
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.pick, null, { timeout: 60000 })
await page.waitForTimeout(8000)
await page.evaluate(() => window.__mc.store.getState().requestFocus([0, 120, -300], [0, 0, -360], 'street'))
for (let i = 0; i < 100; i++) {
  if (!(await page.evaluate(() => !!window.__mc.store.getState().cameraGoal))) break
  await page.waitForTimeout(300)
}
await page.evaluate(() => window.__mc.stepCamera?.(400))
await page.waitForTimeout(10000)
const r = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
fs.writeFileSync('/home/user/ASE-MiniCity/screenshots/rules-top3.png', Buffer.from(r.data, 'base64'))
console.log('captured rules-top3')
for (const [sx, sy] of [[700, 655], [700, 700], [700, 750], [700, 800], [680, 770], [850, 740]]) {
  const hit = await page.evaluate(([x, y]) => window.__mc.pick(x, y), [sx, sy])
  console.log(`pick(${sx},${sy}) ->`, JSON.stringify(hit))
}
process.exit(0)
