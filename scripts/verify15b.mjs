// Remaining Phase-1.5 checks: re-take residential shot, toggles, keyboard.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'
const OUT = new URL('../screenshots/', import.meta.url).pathname
const errors = []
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
page.setDefaultTimeout(240000)
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
const settle = async (extraMs = 700) => {
  const t0 = Date.now()
  while (Date.now() - t0 < 6000) {
    if (await page.evaluate(() => !window.__mc.store.getState().cameraGoal)) break
    await page.waitForTimeout(200)
  }
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(200))
  if (!(await page.evaluate(() => !window.__mc.store.getState().cameraGoal))) throw new Error('camera did not settle')
  await page.waitForTimeout(extraMs)
}
const freezeShot = async (name) => {
  const cam = await page.evaluate(() => window.__mc.getCamera())
  console.log('  cam', JSON.stringify(cam))
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(40))
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${OUT}${name}.png`, timeout: 180000 })
  console.log(`✓ shot ${name}.png`)
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(400)
}
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.store && window.__mc?.stepCamera, null, { timeout: 60000 })
await page.waitForTimeout(4500)

// --- residential street (densest house block, camera on nearest street) -----
const h = await page.evaluate(() => {
  const houses = window.__mc.city.buildings.filter((x) => x.style === 'house')
  let best = null
  let bestN = 0
  for (let i = 0; i < houses.length; i += 5) {
    const p = houses[i]
    let n = 0, sx = 0, sz = 0
    for (const q of houses) {
      if (Math.abs(q.x - p.x) < 80 && Math.abs(q.z - p.z) < 80) { n++; sx += q.x; sz += q.z }
    }
    if (n > bestN) { bestN = n; best = { x: sx / n, z: sz / n, n } }
  }
  return best
})
console.log('house block', JSON.stringify(h))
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
  const off = half + 3.2
  return { pos: [hit.x + nx * off * side, 2.3, hit.z + nz * off * side], target: [x, 3.0, z] }
}, [h.x, h.z])
await page.evaluate(([p, t]) => window.__mc.store.getState().requestFocus(p, t, 'free'), [g.pos, g.target])
await settle()
await freezeShot('15-09-residential-street')

// --- toggles ---------------------------------------------------------------
await page.evaluate(() => window.__mc.store.getState().toggleInhabitants())
await page.waitForTimeout(400)
const offInh = await page.evaluate(() => window.__mc.store.getState().showInhabitants)
const inhHidden = await page.evaluate(() => {
  const peopleN = window.__mc.city.people.length
  let found = 0, hidden = 0
  window.__mc.scene.traverse((o) => {
    if (o.isInstancedMesh && o.count === peopleN) {
      found++
      let v = o.visible
      let p = o.parent
      while (p) { if (!p.visible) v = false; p = p.parent }
      if (!v) hidden++
    }
  })
  return { found, hidden }
})
await page.evaluate(() => window.__mc.store.getState().toggleInhabitants())
await page.waitForTimeout(300)
const onInh = await page.evaluate(() => window.__mc.store.getState().showInhabitants)
ok('inhabitants toggle: off hides meshes, on restores', offInh === false && onInh === true && inhHidden.found > 0 && inhHidden.hidden === inhHidden.found,
  `flag ${offInh}→${onInh}, meshes ${inhHidden.hidden}/${inhHidden.found} hidden`)

await page.evaluate(() => window.__mc.store.getState().toggleVehicles())
await page.waitForTimeout(400)
const offVeh = await page.evaluate(() => window.__mc.store.getState().showVehicles)
const vehHidden = await page.evaluate(() => {
  let found = 0, hidden = 0
  window.__mc.scene.traverse((o) => {
    if (o.isInstancedMesh && o.name.startsWith('veh-')) {
      found++
      let v = o.visible
      let p = o.parent
      while (p) { if (!p.visible) v = false; p = p.parent }
      if (!v) hidden++
    }
  })
  return { found, hidden }
})
await page.evaluate(() => window.__mc.store.getState().toggleVehicles())
await page.waitForTimeout(300)
const onVeh = await page.evaluate(() => window.__mc.store.getState().showVehicles)
ok('vehicles toggle: off hides meshes, on restores', offVeh === false && onVeh === true && vehHidden.found > 0 && vehHidden.hidden === vehHidden.found,
  `flag ${offVeh}→${onVeh}, meshes ${vehHidden.hidden}/${vehHidden.found} hidden`)

// --- street mode + keyboard ------------------------------------------------
await page.evaluate(() => window.__mc.store.getState().setCameraMode('street'))
await settle()
const cam0 = await page.evaluate(() => window.__mc.getCamera())
ok('street mode at pedestrian height', cam0.pos[1] >= 2 && cam0.pos[1] <= 12, `y=${cam0.pos[1]}`)
await page.keyboard.down('KeyW')
await page.waitForTimeout(700)
await page.keyboard.up('KeyW')
await page.waitForTimeout(250)
const cam1 = await page.evaluate(() => window.__mc.getCamera())
const moved = Math.hypot(cam1.pos[0] - cam0.pos[0], cam1.pos[2] - cam0.pos[2])
ok('WASD moves the street camera', moved > 1.5, `moved ${moved.toFixed(1)} m`)
await page.keyboard.down('KeyQ')
await page.waitForTimeout(600)
await page.keyboard.up('KeyQ')
await page.waitForTimeout(250)
const cam2 = await page.evaluate(() => window.__mc.getCamera())
ok('Q/E changes street camera height', Math.abs(cam2.pos[1] - cam1.pos[1]) > 0.3, `${cam1.pos[1]}→${cam2.pos[1]}`)

ok('no console/page errors', errors.length === 0, errors.length ? errors.slice(0, 3).join(' | ') : 'clean')

const files = ['15-01-metro-overview', '15-02-financial-aerial', '15-03-residential-aerial', '15-04-commercial-aerial', '15-05-major-intersection', '15-06-street-pedestrians', '15-07-zebra-crossing', '15-08-commercial-street', '15-09-residential-street', '15-10-night-street']
for (const f of files) ok(`screenshot ${f}.png`, fs.existsSync(`${OUT}${f}.png`) && fs.statSync(`${OUT}${f}.png`).size > 50000)
const pass = results.filter((r) => r.pass).length
console.log(`\n== ${pass}/${results.length} checks passed ==`)
await browser.close()
process.exit(pass === results.length ? 0 : 1)
