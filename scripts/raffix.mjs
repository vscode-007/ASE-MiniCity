import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 500 } })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store, null, { timeout: 60000 })
await page.waitForTimeout(6000)
const measure = () => page.evaluate(() => new Promise((res) => {
  let n = 0
  setTimeout(() => res(n), 3000)
  const loop = () => { n++; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
}))
console.log('vis:', await page.evaluate(() => document.visibilityState), 'rAF:', await measure())
const client = await page.context().newCDPSession(page)
await client.send('Page.bringToFront').catch((e) => console.log('bringToFront err', String(e).slice(0, 120)))
console.log('after bringToFront rAF:', await measure())
// try screenshot now
const t0 = Date.now()
try {
  await page.screenshot({ path: 'screenshots/raffix.png', timeout: 40000 })
  console.log('playwright shot OK', Date.now() - t0, 'ms')
} catch (e) { console.log('playwright shot FAIL', Date.now() - t0, 'ms') }
await browser.close()
