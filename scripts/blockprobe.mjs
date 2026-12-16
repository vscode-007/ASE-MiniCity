// What blocks car 501 on the south approach of (0,-360)?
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
await page.waitForFunction(() => window.__mc?.scene && window.__mc?.city, null, { timeout: 60000 })
await page.waitForTimeout(8000)
const out = await page.evaluate(async () => {
  const sig = await import('/src/three/signalTiming.ts')
  let veh = null
  const people = []
  window.__mc.scene.traverse((o) => {
    if (!veh && o.isInstancedMesh && o.count > 1000 && (o.name || '').startsWith('veh')) veh = o
    if (o.isInstancedMesh && o.count > 50 && o.count < 5000 && !(o.name || '').startsWith('veh')) {
      people.push(o)
    }
  })
  const m = new veh.matrix.constructor()
  const getVeh = (i) => {
    veh.getMatrixAt(i, m)
    return [m.elements[12], m.elements[14]]
  }
  const snapshots = []
  for (let k = 0; k < 6; k++) {
    const [cx, cz] = getVeh(501)
    // people ahead of the car (northward) within the avenue corridor
    const ppl = []
    for (const pm of people) {
      const mm = new pm.matrix.constructor()
      for (let i = 0; i < pm.count; i++) {
        pm.getMatrixAt(i, mm)
        const px = mm.elements[12], pz = mm.elements[14]
        if (Math.abs(px) < 22 && pz > cz - 5 && pz < cz + 45) {
          ppl.push({ x: +px.toFixed(1), z: +pz.toFixed(1), ahead: +(pz - cz).toFixed(1) })
        }
      }
    }
    snapshots.push({
      t: k,
      car: [+cx.toFixed(1), +cz.toFixed(1)],
      distFromCentre: +(-360 - cz).toFixed(1),
      peopleAhead: ppl.slice(0, 12),
      peopleMeshCounts: people.map((p) => p.count),
    })
    await new Promise((r) => setTimeout(r, 2000))
  }
  return { snapshots, jState: [0, 2, 4, 6, 8].map((s) => ({ s, ns: sig.approachState(22, true, s) })) }
})
console.log(JSON.stringify(out, null, 1))
await browser.close()
