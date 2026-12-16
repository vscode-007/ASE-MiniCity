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
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(6000)
const out = await page.evaluate(() => {
  const targets = []
  window.__mc.scene.traverse((o) => {
    if (o.id === 25 || o.id === 33) {
      const geo = o.geometry
      geo.computeBoundingBox()
      const bb = geo.boundingBox
      const chain = []
      let p = o
      while (p) { chain.push(p.name || p.type); p = p.parent }
      // sample distinct colors
      const col = geo.attributes.color
      const pos = geo.attributes.position
      const seen = new Map()
      if (col) {
        for (let i = 0; i < col.count; i += Math.max(1, Math.floor(col.count / 4000))) {
          const hex = '#' + [col.getX(i), col.getY(i), col.getZ(i)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
          if (!seen.has(hex)) seen.set(hex, [pos.getX(i).toFixed(1), pos.getY(i).toFixed(2), pos.getZ(i).toFixed(1)])
        }
      }
      if (o.id === 25) {
        const pos = geo.attributes.position
        const col = geo.attributes.color
        const pokes = []
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i)
          if (y > 0.16) {
            const hex = '#' + [col.getX(i), col.getY(i), col.getZ(i)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
            pokes.push([+pos.getX(i).toFixed(1), +y.toFixed(2), +pos.getZ(i).toFixed(1), hex])
          }
        }
        targets.push({ id: o.id, pokeVerts: pokes })
      } else {
        targets.push({ id: o.id, note: 'walk mesh' })
      }
    }
  })
  return targets
})
console.log(JSON.stringify(out, null, 1))
await browser.close()
