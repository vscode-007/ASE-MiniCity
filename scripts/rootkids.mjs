import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 800, height: 500 } })
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)))
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(3000)
const kids = await page.evaluate(() => {
  return window.__mc.scene.children.map((c, i) => ({
    i,
    type: c.type,
    name: c.name || '',
    kids: c.children.length,
    vis: c.visible,
    pos: [c.position.x, c.position.y, c.position.z].map((x) => +x.toFixed(1)),
    meshCount: (() => { let n = 0; c.traverse((o) => { if (o.isMesh) n++ }); return n })(),
  }))
})
console.log(JSON.stringify(kids, null, 1))
await browser.close()
