import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import crypto from 'node:crypto'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store, null, { timeout: 60000 })
await page.waitForTimeout(6000)
const sample = () => page.evaluate(() => {
  const c = document.querySelector('canvas')
  return c ? c.toDataURL('image/png').length : -1
})
const hash = async () => crypto.createHash('md5').update(await page.evaluate(() => document.querySelector('canvas').toDataURL('image/png'))).digest('hex').slice(0, 8)
console.log('A', await hash())
await page.waitForTimeout(4000)
console.log('B (4s later, untouched)', await hash())
await page.evaluate(() => window.__mc.store.getState().toggleLabels())
await page.waitForTimeout(2500)
console.log('C (after toggleLabels commit)', await hash())
await page.evaluate(() => window.__mc.store.getState().toggleLabels())
await page.waitForTimeout(2500)
console.log('D (toggle back)', await hash())
await browser.close()
