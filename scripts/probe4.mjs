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
await page.waitForTimeout(4500)
const shot = async (name) => {
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(40))
  await page.waitForTimeout(250)
  await page.screenshot({ path: `screenshots/${name}.png`, timeout: 240000 })
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(350)
  console.log('✓', name)
}
const focus = async (pos, tgt, mode = 'street') => {
  await page.evaluate(([p, t, m]) => window.__mc.store.getState().requestFocus(p, t, m), [pos, tgt, mode])
  await page.waitForTimeout(150)
  await page.evaluate(() => window.__mc.stepCamera(700))
  await page.waitForTimeout(200)
}
// 1) on the avenue centreline looking at the signalised junction z=-360
await focus([0, 1.75, -620], [0, 3.4, -360])
await shot('ped_junction')
// 2) slightly off-centre, closer to junction for markings+people
await focus([10, 1.7, -430], [4, 2.6, -352])
await shot('ped_zebra')
// 3) people close-up: find walkers on this avenue and stand near them
const near = await page.evaluate(() => {
  const c = window.__mc.city
  const p = c.people.filter((x) => Math.abs(x.x) < 30 && x.z > -700 && x.z < -300 && (x.mode === 'walk' || x.mode === 'idle'))
  p.sort((a, b) => Math.abs(a.x) - Math.abs(b.x))
  return p.slice(0, 8).map((x) => ({ x: +x.x.toFixed(1), z: +x.z.toFixed(1), m: x.mode }))
})
console.log('people:', JSON.stringify(near))
if (near.length) {
  const p = near[0]
  await focus([p.x + 5, 1.7, p.z - 9], [p.x, 1.3, p.z + 4])
  await shot('ped_people')
}
await browser.close()
