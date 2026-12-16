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
const probe = () => page.evaluate(() => {
  const s = window.__mc.store.getState()
  const all = [...document.querySelectorAll('button')]
  const has = (txt) => {
    const b = all.find((x) => (x.textContent || '').includes(txt))
    if (!b) return 'nf'
    const c = String(b.className)
    return { teal: c.includes('teal'), active: c.includes('active') || c.includes('bg-'), tail: c.slice(-70) }
  }
  return { mode: s.cameraMode, Overview: has('Overview'), Street: has('Street'), District: has('District') }
})
console.log('BEFORE', JSON.stringify(await probe(), null, 1))
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await page.waitForTimeout(2500)
console.log('AFTER street', JSON.stringify(await probe(), null, 1))
await browser.close()
