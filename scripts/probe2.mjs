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
const shot = async (name) => {
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(60))
  await page.waitForTimeout(300)
  await page.screenshot({ path: `screenshots/${name}.png`, timeout: 240000 })
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(400)
  console.log('✓', name)
}
const focus = async (pos, tgt) => {
  await page.evaluate(([p, t]) => {
    const s = window.__mc.store.getState()
    s.requestFocus(p, t, 'free')
  }, [pos, tgt])
  await page.waitForTimeout(150)
  await page.evaluate(() => window.__mc.stepCamera(500))
}
// where are people near the central avenue? dump a few
const info = await page.evaluate(() => {
  const c = window.__mc.city
  const majors = c.roadLines.filter((l) => l.major).slice(0, 4).map((l) => ({ axis: l.axis, coord: l.coord }))
  // people along the z=-18-ish? find people near x=-18
  const near = c.people.filter((p) => Math.abs(p.x + 18) < 40 && Math.abs(p.z + 200) < 200).slice(0, 6).map((p) => ({ x: Math.round(p.x), z: Math.round(p.z), m: p.mode }))
  const majorsZ = c.roadLines.filter((l) => l.major && l.axis === 'z').map((l) => l.coord)
  return { majors, near, majorsZ, sampleRoads: c.roadLines.slice(0, 6) }
})
console.log(JSON.stringify(info))
// A: top-down over road x=-18
await focus([-18, 150, -166], [-18, 0, -166])
await shot('probe_topdown')
// B: looking straight along the N-S road at x=-18 (south-facing)
await focus([-18 + 10, 4.6, -260], [-18 + 6, 3.0, -160])
await shot('probe_alongroad')
await browser.close()
