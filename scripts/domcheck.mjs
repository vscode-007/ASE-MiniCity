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
const read = () => page.evaluate(() => {
  const s = window.__mc.store.getState()
  const btns = [...document.querySelectorAll('button[title]')].map((b) => ({
    t: (b.textContent || '').trim().slice(0, 10),
    cls: (b.className || '').includes('teal') || (b.className || '').includes('bg-') ? b.className.slice(0, 60) : undefined,
  })).filter((b) => ['OVERVIEW', 'DISTRICT', 'STREET'].some((x) => b.t.startsWith(x)))
  const sel = [...document.querySelectorAll('aside *')].filter((e) => /City Overview|Commercial/.test(e.textContent || '') && e.children.length === 0).slice(0, 3).map((e) => ({
    t: (e.textContent || '').trim().slice(0, 20),
    cls: String(e.className).slice(0, 50),
  }))
  return { mode: s.cameraMode, sel: s.selectedDistrictId, btns, selRows: sel }
})
console.log('BEFORE', JSON.stringify(await read(), null, 1))
await page.evaluate(() => window.__mc.store.getState().requestFocus([690.7, 2, -642.4], [687, 1.5, -636], 'street'))
await page.waitForTimeout(6000)
await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(300))
console.log('AFTER', JSON.stringify(await read(), null, 1))
// count React commits: patch setState? instead check a text node that must change (dock STREET active class)
await browser.close()
