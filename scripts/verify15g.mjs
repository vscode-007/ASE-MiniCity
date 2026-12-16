// Shot 08 (storefront from roadway) + keyboard retest with long holds.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const OUT = new URL('../screenshots/', import.meta.url).pathname
const results = []
const ok = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond })
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.setDefaultTimeout(300000)
const errors = []
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
const client = await page.context().newCDPSession(page)
const settle = async (extraMs = 800) => {
  const t0 = Date.now()
  while (Date.now() - t0 < 8000) {
    if (await page.evaluate(() => !window.__mc.store.getState().cameraGoal)) break
    await page.waitForTimeout(200)
  }
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(300))
  if (!(await page.evaluate(() => !window.__mc.store.getState().cameraGoal))) throw new Error('camera did not settle')
  await page.waitForTimeout(extraMs)
}
const focus = async (pos, target, mode) => {
  await page.evaluate(([p, t, m]) => window.__mc.store.getState().requestFocus(p, t, m), [pos, target, mode])
  await settle()
  const cam = await page.evaluate(() => window.__mc.getCamera())
  const d = Math.hypot(cam.pos[0] - pos[0], cam.pos[1] - pos[1], cam.pos[2] - pos[2])
  console.log(`  cam ${JSON.stringify(cam.pos)} Δ${d.toFixed(1)}m`)
}
const shot = async (name, liveWaitMs = 22000) => {
  await page.waitForTimeout(liveWaitMs)
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.waitForTimeout(2500)
  const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
  fs.writeFileSync(`${OUT}${name}.png`, Buffer.from(r.data, 'base64'))
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(500)
  console.log(`✓ shot ${name}.png`)
}
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const rafs = await page.evaluate(() => new Promise((res) => {
  let n = 0
  setTimeout(() => res(n), 3000)
  const loop = () => { n++; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
}))
console.log('rAF health:', rafs)
if (rafs < 3) { console.log('DEAD'); await browser.close(); process.exit(2) }

// 08 — storefront: any shop category, camera in the roadway
console.log('— 08 storefront —')
const b = await page.evaluate(() => {
  const shops = window.__mc.city.buildings.filter(
    (x) => x.districtId === 'commercial' && /Retail|Shopping|Restaurant|Kiosk|Entertainment|Hotel/.test(x.category),
  )
  if (!shops.length) return null
  // prefer mid-size shops (likely fronted with glass + awning)
  shops.sort((a, c2) => Math.abs((a.floors ?? 3) - 3) - Math.abs((c2.floors ?? 3) - 3) || Math.hypot(a.x, a.z + 200) - Math.hypot(c2.x, c2.z + 200))
  const s = shops[0]
  return { x: s.x, z: s.z, name: s.name, cat: s.category, floors: s.floors }
})
console.log('  shop', JSON.stringify(b))
const g = await page.evaluate(([x, z]) => {
  const roads = window.__mc.city.roadLines
  let best = Infinity, hit = null
  for (const l of roads) {
    if (l.axis === 'x') {
      const cx = Math.max(l.from, Math.min(l.to, x))
      const d = Math.hypot(cx - x, l.coord - z)
      if (d < best) { best = d; hit = { x: cx, z: l.coord, dx: 1, dz: 0, major: l.major } }
    } else {
      const cz = Math.max(l.from, Math.min(l.to, z))
      const d = Math.hypot(x - l.coord, cz - z)
      if (d < best) { best = d; hit = { x: l.coord, z: cz, dx: 0, dz: 1, major: l.major } }
    }
  }
  const half = hit.major ? 16 : 7
  const nx = -hit.dz, nz = hit.dx
  const side = (x - hit.x) * nx + (z - hit.z) * nz >= 0 ? 1 : -1
  const off = half * 0.4 * side
  return { pos: [hit.x + nx * off, 2.4, hit.z + nz * off], target: [x, 3.4, z] }
}, [b.x, b.z])
await focus(g.pos, g.target, 'street')
await shot('15-08-commercial-street')

// keyboard retest — long holds so throttled rAF frames accumulate
console.log('— keyboard —')
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await settle()
const cam0 = await page.evaluate(() => window.__mc.getCamera())
ok('street mode at pedestrian height', cam0.pos[1] >= 2 && cam0.pos[1] <= 12, `y=${cam0.pos[1]}`)
await page.keyboard.down('KeyW')
for (let i = 0; i < 5; i++) {
  await page.waitForTimeout(700)
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(100))
}
await page.keyboard.up('KeyW')
await page.waitForTimeout(300)
const cam1 = await page.evaluate(() => window.__mc.getCamera())
const moved = Math.hypot(cam1.pos[0] - cam0.pos[0], cam1.pos[2] - cam0.pos[2])
ok('WASD moves the street camera', moved > 1.5, `moved ${moved.toFixed(1)} m`)
await page.keyboard.down('KeyQ')
for (let i = 0; i < 4; i++) {
  await page.waitForTimeout(700)
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(100))
}
await page.keyboard.up('KeyQ')
await page.waitForTimeout(300)
const cam2 = await page.evaluate(() => window.__mc.getCamera())
ok('Q/E changes street camera height', Math.abs(cam2.pos[1] - cam1.pos[1]) > 0.3, `${cam1.pos[1]}→${cam2.pos[1]}`)
ok('no console/page errors', errors.length === 0, errors.length ? errors.slice(0, 3).join(' | ') : 'clean')
const pass = results.filter((r) => r.pass).length
console.log(`\n== ${pass}/${results.length} checks passed ==`)
await browser.close()
process.exit(pass === results.length ? 0 : 1)
