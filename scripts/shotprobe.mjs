import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errs = []
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)) })
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const ctx = await page.evaluate(() => {
  const c = document.querySelector('canvas')
  const gl = c?.getContext('webgl2') || c?.getContext('webgl')
  return { hasCanvas: !!c, lost: gl ? gl.isContextLost() : 'no-gl', w: c?.width, h: c?.height }
})
console.log('ctx', JSON.stringify(ctx), 'errs', JSON.stringify(errs.slice(0, 3)))
const t0 = Date.now()
try {
  await page.screenshot({ path: 'screenshots/shotprobe.png', timeout: 45000 })
  console.log('shot OK in', Date.now() - t0, 'ms')
} catch (e) {
  console.log('shot FAIL after', Date.now() - t0, 'ms:', String(e).split('\n')[0])
}
await browser.close()
