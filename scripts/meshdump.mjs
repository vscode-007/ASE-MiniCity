import { chromium } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
const browser = await chromium.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('console', (m) => { if (m.type() !== 'log') console.log('[console]', m.type(), m.text().slice(0, 300)) })
await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc?.scene, null, { timeout: 60000 })
await page.waitForTimeout(4000)
const dump = await page.evaluate(() => {
  let hit = null
  window.__mc.scene.traverse((o) => {
    if (o.isMesh && !o.isInstancedMesh && o.geometry.attributes.position?.count === 576) hit = o
  })
  if (!hit) return { err: 'not found' }
  const g = hit.geometry
  const pos = g.attributes.position
  const norms = g.attributes.normal
  const uv = g.attributes.uv
  const col = g.attributes.color
  const idx = g.index
  let nanPos = 0
  for (let i = 0; i < pos.count; i++) {
    if (!Number.isFinite(pos.getX(i)) || !Number.isFinite(pos.getY(i)) || !Number.isFinite(pos.getZ(i))) nanPos++
  }
  let idxMax = -1
  if (idx) for (let i = 0; i < idx.count; i++) idxMax = Math.max(idxMax, idx.getX(i))
  const m = hit.matrixWorld.elements
  return {
    posCount: pos.count,
    hasNorm: !!norms, normCount: norms?.count,
    hasUv: !!uv, uvCount: uv?.count,
    hasCol: !!col, colCount: col?.count,
    idxCount: idx?.count, idxMax, posCountCheck: pos.count,
    nanPos,
    matrixWorld: [...m].map((x) => +x.toFixed(3)),
    position: [hit.position.x, hit.position.y, hit.position.z],
    scale: [hit.scale.x, hit.scale.y, hit.scale.z],
    visible: hit.visible,
    parentChain: (() => { const c = []; let p = hit.parent; while (p) { c.push(`${p.type}:${p.visible ? 'v' : 'H'}`); p = p.parent } return c })(),
    matUuid: hit.material.uuid.slice(0, 8),
    matVersion: hit.material.version,
    geoUuid: hit.geometry.uuid.slice(0, 8),
    matDefines: hit.material.defines,
    envMapIntensity: hit.material.envMapIntensity,
  }
})
console.log(JSON.stringify(dump, null, 1))
await browser.close()
