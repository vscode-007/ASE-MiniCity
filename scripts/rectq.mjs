import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.city, null, { timeout: 60000 })
const report = await page.evaluate(() => {
  const city = window.__mc.city
  const px = -10.3, pz = -331
  const covering = city.roads.filter((r) => Math.abs(px - r.x) <= r.w / 2 && Math.abs(pz - r.z) <= r.d / 2)
  // plazas/medians intersecting the strip box
  const box = { x0: -17, z0: -338, x1: -6, z1: -319 }
  const inBox = city.roads.filter(
    (r) => r.x + r.w / 2 > box.x0 && r.x - r.w / 2 < box.x1 && r.z + r.d / 2 > box.z0 && r.z - r.d / 2 < box.z1,
  )
  // roads (lines) crossing near z=-330
  const lines = city.roadLines.filter((l) => (l.axis === 'x' ? Math.abs(l.coord + 330) < 14 : Math.abs(l.coord + 10) < 24))
  return { covering, inBox, lines }
})
console.log(JSON.stringify(report, null, 1))
await browser.close()
