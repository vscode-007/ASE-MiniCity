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
  // find dock buttons by their label text
  const all = [...document.querySelectorAll('button')]
  const pick = (txt) => all.find((b) => (b.textContent || '').includes(txt))
  const ov = pick('Overview')
  const st = pick('Street')
  return {
    mode: s.cameraMode,
    ovCls: ov ? String(ov.className).slice(0, 90) : 'not-found',
    stCls: st ? String(st.className).slice(0, 90) : 'not-found',
  }
})
console.log('BEFORE', JSON.stringify(await probe()))
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await page.waitForTimeout(3000)
console.log('AFTER setCameraMode(street)', JSON.stringify(await probe()))
await page.evaluate(() => window.__mc.store.getState().setCameraMode('overview'))
await page.waitForTimeout(3000)
console.log('AFTER setCameraMode(overview)', JSON.stringify(await probe()))
// also test a label toggle (sidebar-adjacent component)
await page.evaluate(() => window.__mc.store.getState().toggleLabels())
await page.waitForTimeout(2000)
console.log('AFTER toggleLabels', JSON.stringify(await page.evaluate(() => ({
  labels: window.__mc.store.getState().showLabels,
  btn: (() => { const b = [...document.querySelectorAll('button')].find((x) => (x.textContent || '').includes('Labels')); return b ? String(b.className).slice(0, 80) : 'nf' })(),
}))))
await browser.close()
