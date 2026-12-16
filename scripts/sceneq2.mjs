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
const res = await page.evaluate(() => {
  const meshes = []
  window.__mc.scene.traverse((o) => {
    if (o.isMesh && o.geometry && !o.isInstancedMesh && o.material && o.material.color) {
      meshes.push(o)
    }
  })
  const triContains = (geo, px, pz) => {
    const pos = geo.attributes.position
    const idx = geo.index
    const n = idx ? idx.count : pos.count
    for (let i = 0; i < n; i += 3) {
      const a = idx ? idx.getX(i) : i
      const b = idx ? idx.getX(i + 1) : i + 1
      const c = idx ? idx.getX(i + 2) : i + 2
      const ax = pos.getX(a), az = pos.getZ(a)
      const bx = pos.getX(b), bz = pos.getZ(b)
      const cx = pos.getX(c), cz = pos.getZ(c)
      const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz)
      const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz)
      const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az)
      const neg = d1 < 0 || d2 < 0 || d3 < 0
      const posv = d1 > 0 || d2 > 0 || d3 > 0
      if (!(neg && posv)) {
        const ay = pos.getY(a), by = pos.getY(b), cy = pos.getY(c)
        return { y: +((ay + by + cy) / 3).toFixed(3) }
      }
    }
    return null
  }
  const nearestY = (geo, px, pz) => {
    const pos = geo.attributes.position
    let best = Infinity
    let by = 0
    for (let i = 0; i < pos.count; i++) {
      const d = (pos.getX(i) - px) ** 2 + (pos.getZ(i) - pz) ** 2
      if (d < best) { best = d; by = pos.getY(i) }
    }
    return { y: +by.toFixed(3), d: +Math.sqrt(best).toFixed(1) }
  }
  const points = [
    ['ave0_z620', 0, -620],
    ['ave0_z500', 0, -500],
    ['ewZ360_xm100', -100, -360],
    ['minor72_z500', 72, -500],
    ['ave0_z300', 0, -300],
  ]
  const out = {}
  for (const [name, x, z] of points) {
    out[name] = { road: null, terrainY: null, walk: null }
    for (const m of meshes) {
      const mat = m.material
      const isAsphalt = mat.map && mat.vertexColors && !mat.transparent
      if (isAsphalt && m.geometry.attributes.position.count < 50000) {
        const hit = triContains(m.geometry, x, z)
        if (hit && out[name].road === null) out[name].road = { v: m.geometry.attributes.position.count, y: hit.y, rough: m.material.roughness, map: !!m.material.map, hex: m.material.color.getHexString() }
      }
    }
    // terrain: largest vertex-count mesh with y in ground range
    let terr = null
    let terrCount = 0
    for (const m of meshes) {
      const g = m.geometry
      if (g.attributes.position.count > terrCount && g.boundingBox !== null) {
        // cheap: skip
      }
    }
    void terr
    // find mesh whose nearest vertex to point is lowest → approximates terrain
    let lowest = { y: 99, d: 99 }
    for (const m of meshes) {
      const cnt = m.geometry.attributes.position.count
      if (cnt < 500) continue
      const ny = nearestY(m.geometry, x, z)
      if (ny.d < 40 && ny.y < lowest.y) lowest = { ...ny, cnt }
    }
    out[name].terrainY = lowest
  }
  // explicit: is there ANY road triangle near avenue x=0 between z -640..-380?
  const asphalts = meshes.filter((m) => m.material.map && m.material.vertexColors && m.geometry.attributes.position.count < 50000)
  out.asphaltMeshes = asphalts.map((m) => ({ v: m.geometry.attributes.position.count, y: m.geometry.boundingBox ? [+m.geometry.boundingBox.min.y.toFixed(2), +m.geometry.boundingBox.max.y.toFixed(2)] : null }))
  return out
})
console.log(JSON.stringify(res, null, 1))
await browser.close()
