// Automated runtime verification for Meridian City.
// Usage:  node scripts/verify.mjs
// Requires (dev-only):  npm i --no-save playwright-core @sparticuz/chromium
// Works headless via SwiftShader; the render loop is frozen around each
// screenshot so software rendering cannot stall the capture.
import { chromium as pw } from 'playwright-core'
import sparticuz from '@sparticuz/chromium'
import fs from 'node:fs'

const BASE = process.env.MC_URL ?? 'http://localhost:5173'
const OUT = new URL('../screenshots/', import.meta.url).pathname
fs.mkdirSync(OUT, { recursive: true })

const errors = []
const failed = []

const browser = await pw.launch({
  executablePath: await sparticuz.executablePath(),
  args: [...sparticuz.args, '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  headless: true,
  env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023libs/lib:/tmp/lib' },
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
page.setDefaultTimeout(90000)
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
page.on('pageerror', (e) => errors.push(String(e)))

const store = (expr) => page.evaluate(`window.__mc.store.getState().${expr}`)

/** wait for any pending camera move + environment lerp to settle */
const settle = async (extraMs = 800) => {
  // natural arrival (rAF may be throttled in headless)
  const t0 = Date.now()
  while (Date.now() - t0 < 4000) {
    const arrived = await page.evaluate(() => !window.__mc.store.getState().cameraGoal)
    if (arrived) break
    await page.waitForTimeout(200)
  }
  // deterministic convergence regardless of rAF
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(150))
  const arrived = await page.evaluate(() => !window.__mc.store.getState().cameraGoal)
  if (!arrived) throw new Error('camera did not settle')
  await page.waitForTimeout(extraMs)
}

const freezeShot = async (name) => {
  const dbg = await page.evaluate(() => {
    const s = window.__mc.store.getState()
    const c = window.__mc.getCamera ? window.__mc.getCamera() : null
    return { mode: s.cameraMode, sel: s.selectedDistrictId, bounds: s.showBoundaries, side: s.sidePanel, tod: s.timeOfDay, cam: c }
  })
  console.log(`  [state ${name}]`, JSON.stringify(dbg))
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(true))
  await page.evaluate(() => window.__mc.stepCamera && window.__mc.stepCamera(40))
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}${name}.png`, timeout: 90000 })
  console.log(`✓ shot ${name}.png`)
  await page.evaluate(() => window.__mc.store.getState().setDebugFreeze(false))
  await page.waitForTimeout(400)
}

const step = async (name, fn) => {
  try {
    await fn()
    console.log(`✓ ${name}`)
  } catch (e) {
    failed.push(`${name}: ${e.message}`)
    console.log(`✗ ${name}: ${e.message}`)
  }
}

console.log('navigating…')
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 })
await page.waitForFunction(() => window.__mc !== undefined, { timeout: 60000 })
console.log('city model ready, rendering…')
await page.waitForTimeout(8000) // first frames under software GL

await step('webgl context', async () => {
  const ok = await page.evaluate(() => {
    const c = document.querySelector('canvas')
    return !!(c && (c.getContext('webgl2') || c.getContext('webgl')))
  })
  if (!ok) throw new Error('no webgl context')
})

await step('city generated', async () => {
  const stats = await page.evaluate(() => ({
    buildings: window.__mc.city.buildings.length,
    roads: window.__mc.city.roads.length,
    trees: window.__mc.city.trees.length,
    vehicles: window.__mc.city.vehicles.length,
    people: window.__mc.city.people.length,
    districts: window.__mc.city.districts.length,
    labels: document.querySelectorAll('.mc-label, [class*="tracking-"]').length,
  }))
  console.log('   ', JSON.stringify(stats))
  if (stats.buildings < 800) throw new Error(`too few buildings: ${stats.buildings}`)
  if (stats.districts !== 10) throw new Error('districts != 10')
})

// 1 — city overview
await step('capture: city overview', async () => {
  await settle(3000)
  await freezeShot('01-city-overview')
})

// 2 — financial district
await step('capture: financial district', async () => {
  await page.evaluate(() => {
    const s = window.__mc.store.getState()
    s.selectDistrict('financial')
    s.requestFocus([-15, 620, 780], [-15, 0, -400], 'district')
  })
  await settle(2500)
  await freezeShot('02-financial-district')
})

// 3 — residential district
await step('capture: residential district', async () => {
  await page.evaluate(() => {
    const s = window.__mc.store.getState()
    s.selectDistrict('residential')
    s.requestFocus([-865, 620, -540], [-865, 0, -920], 'district')
  })
  await settle(2500)
  await freezeShot('03-residential-district')
})

// 4 — street level
await step('capture: street level', async () => {
  await page.evaluate(() => {
    const s = window.__mc.store.getState()
    s.selectDistrict(null)
    s.requestFocus([70, 30, -260], [-40, 8, -430], 'street')
  })
  await settle(2500)
  await freezeShot('04-street-level')
})

// 5 — building inspector
await step('capture: building inspector', async () => {
  const name = await page.evaluate(() => {
    const s = window.__mc.store.getState()
    const b = window.__mc.city.buildings
      .filter((x) => x.districtId === 'financial' && x.h > 170)
      .sort((a, b2) => b2.h - a.h)[0]
    if (!b) return null
    s.selectBuilding(b.id)
    s.requestFocus([b.x + 240, Math.max(200, b.h * 1.7), b.z + 330], [b.x, b.h * 0.4, b.z], 'free')
    return b.name
  })
  if (!name) throw new Error('no tall building found')
  console.log('    selected:', name)
  await settle(2500)
  await freezeShot('05-building-inspector')
})

// 6 — night
await step('capture: nighttime', async () => {
  await page.evaluate(() => {
    const s = window.__mc.store.getState()
    s.selectBuilding(null)
    s.setTimeOfDay('night')
    s.requestFocus([860, 1180, 1560], [-10, 0, -160], 'overview')
  })
  await settle(4500)
  await freezeShot('06-nighttime')
})

// 7 — expanded explorer + boundaries
await step('capture: city explorer', async () => {
  await page.evaluate(() => {
    const s = window.__mc.store.getState()
    s.setTimeOfDay('day')
    s.setSidebarOpen(true)
    s.selectDistrict('commercial')
    if (!s.showBoundaries) s.toggleBoundaries()
    s.requestFocus([-875, 560, -30], [-875, 0, -130], 'district')
  })
  await settle(3000)
  await freezeShot('07-city-explorer')
})

// 8 — registry
await step('capture: registry', async () => {
  await page.evaluate(() => {
    const s = window.__mc.store.getState()
    s.setSidePanel('registry')
    if (s.showBoundaries) s.toggleBoundaries()
    s.selectDistrict(null)
    s.requestFocus([860, 1180, 1560], [-10, 0, -160], 'overview')
  })
  await settle(3000)
  await freezeShot('08-registry')
})

// 9 — search
await step('capture: search', async () => {
  await page.evaluate(() => window.__mc.store.getState().setSearchQuery('harbor'))
  await page.waitForTimeout(800)
  await freezeShot('09-search')
  await page.evaluate(() => window.__mc.store.getState().setSearchQuery(''))
})

// ---- interaction tests (real DOM clicks) ----
await step('click district via sidebar', async () => {
  await page.click('aside >> text=Healthcare')
  await page.waitForTimeout(1500)
  const id = await store('selectedDistrictId')
  if (id !== 'healthcare') throw new Error(`selectedDistrictId=${id}`)
})

await step('dock toggles', async () => {
  // initial: labels on, bounds off, inhabitants + vehicles on (visible by default)
  await page.click('button[title="Toggle district labels"]')
  await page.click('button[title="Toggle district boundaries"]')
  await page.click('button[title="Toggle inhabitants visibility"]')
  await page.click('button[title="Toggle vehicle visibility"]')
  const st = await page.evaluate(() => {
    const s = window.__mc.store.getState()
    return { labels: s.showLabels, bounds: s.showBoundaries, inh: s.showInhabitants, veh: s.showVehicles }
  })
  if (st.labels !== false || st.bounds !== true || st.inh !== false || st.veh !== false)
    throw new Error(`bad toggle state ${JSON.stringify(st)}`)
  // restore
  await page.click('button[title="Toggle district labels"]')
  await page.click('button[title="Toggle district boundaries"]')
  await page.click('button[title="Toggle inhabitants visibility"]')
  await page.click('button[title="Toggle vehicle visibility"]')
  const st2 = await page.evaluate(() => {
    const s = window.__mc.store.getState()
    return { labels: s.showLabels, bounds: s.showBoundaries, inh: s.showInhabitants, veh: s.showVehicles }
  })
  if (st2.labels !== true || st2.bounds !== false || st2.inh !== true || st2.veh !== true)
    throw new Error(`restore failed ${JSON.stringify(st2)}`)
})

await step('zoom buttons', async () => {
  const before = await store('zoomPulse')
  await page.click('button[title="Zoom in"]')
  await page.click('button[title="Zoom in"]')
  const after = await store('zoomPulse')
  if (after !== before + 2) throw new Error(`zoomPulse ${before} -> ${after}`)
  await page.click('button[title="Zoom out"]')
  await page.click('button[title="Zoom out"]')
  const back = await store('zoomPulse')
  if (back !== before) throw new Error(`zoom restore ${back} != ${before}`)
})

await step('time-of-day cycle button', async () => {
  await page.click('button[title="Cycle day / evening / night"]')
  const t = await store('timeOfDay')
  if (t !== 'evening') throw new Error(`timeOfDay=${t}`)
})

await step('search selects a result', async () => {
  await page.fill('input[placeholder="Search buildings, districts, places..."]', 'stadium')
  await page.waitForTimeout(700)
  await page.click('text=Meridian Arena')
  await page.waitForTimeout(1200)
  const mode = await store('cameraMode')
  if (mode === 'overview') throw new Error('camera did not move')
})

await step('reset restores defaults', async () => {
  await store('resetAll()')
  const s = await page.evaluate(() => {
    const st = window.__mc.store.getState()
    return { t: st.timeOfDay, labels: st.showLabels, mode: st.cameraMode, panel: st.sidePanel }
  })
  if (s.t !== 'day' || !s.labels || s.mode !== 'overview' || s.panel !== 'none')
    throw new Error(`bad reset ${JSON.stringify(s)}`)
})

console.log('\n--- console/page errors (first 15) ---')
console.log(errors.slice(0, 15).join('\n') || '(none)')
if (failed.length) {
  console.log('\nFAILED STEPS:')
  console.log(failed.join('\n'))
}
await browser.close()
process.exit(failed.length ? 1 : 0)
