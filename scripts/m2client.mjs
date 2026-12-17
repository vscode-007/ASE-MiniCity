// Phase 2 client integration probe: the 3D city renders server-driven residents.
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire(import.meta.url)
const { chromium: pw } = require('playwright')
const sparticuz = require('@sparticuz/chromium').default ?? require('@sparticuz/chromium')

const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
}

await page.goto('http://localhost:5173', { waitUntil: 'domcontentloaded', timeout: 180000 })
await page.waitForFunction(() => window.__mc?.simState && window.__mc?.inhabitantState, null, { timeout: 120000 })
await page.waitForFunction(() => {
  const s = window.__mc.simState()
  return s.connected && s.posCount > 0 && s.posRev >= 2 && s.clock
}, null, { timeout: 60000 })
const s1 = await page.evaluate(() => window.__mc.simState())
check(
  'client connected to simulation server',
  s1.connected,
  `posCount ${s1.posCount}, clock ${s1.clock?.date?.iso} ${s1.clock?.date?.time}`,
)

const h1 = await page.evaluate(() => window.__mc.inhabitantState())
await page.waitForTimeout(4000)
const h2 = await page.evaluate(() => window.__mc.inhabitantState())
const s2 = await page.evaluate(() => window.__mc.simState())
check('resident positions stream continuously', s2.posRev > s1.posRev, `rev ${s1.posRev} → ${s2.posRev}`)
check('rendered residents = simulated residents', h1.n === s1.posCount, `${h1.n} rendered`)
check(
  'indoor residents are hidden, street population visible',
  h1.hidden > 0 && h1.hidden < h1.n,
  `hidden ${h1.hidden}/${h1.n}, visible ${h1.n - h1.hidden}`,
)
check('residents move (server-driven)', h2.checksum !== h1.checksum, `checksum ${h1.checksum} → ${h2.checksum}`)

// wait for a walking moment (commutes/errands) — up to 6 minutes at 30× speed
let best = null
const deadline = Date.now() + 360000
while (Date.now() < deadline) {
  const h = await page.evaluate(() => window.__mc.inhabitantState())
  if (!best || h.moving > best.moving) best = h
  if (h.moving >= 10) break
  await page.waitForTimeout(5000)
}
check(
  'residents visibly walk (server pose WALK → gait)',
  best && best.moving >= 10,
  `walking ${best?.moving ?? 0} (best sample), hidden ${best?.hidden}`,
)

// screenshot during the walking moment
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
await page.waitForTimeout(2500)
const client = await page.context().newCDPSession(page)
const r = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false })
fs.writeFileSync('screenshots/2-m2-residents.png', Buffer.from(r.data, 'base64'))
console.log('✓ screenshot screenshots/2-m2-residents.png')
await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))

const pass = results.filter(Boolean).length
console.log(`\nM2 client integration: ${pass}/${results.length} ${pass === results.length ? 'PASS' : 'FAIL'}`)
await browser.close().catch(() => {})
process.exit(pass === results.length ? 0 : 1)
