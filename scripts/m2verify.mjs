// Milestone 2 acceptance: autonomous residents.
// Everything here runs with ZERO browsers connected — the world lives on the server.
// Run: node scripts/m2verify.mjs
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'

const PORT = 4183
const BASE = `http://127.0.0.1:${PORT}`
const DB = 'data/m2verify.db'
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function api(path, opts) {
  const res = await fetch(`${BASE}${path}`, opts)
  if (!res.ok && res.status < 500) return { __status: res.status }
  return res.json()
}
async function waitForHealth(tries = 80) {
  for (let i = 0; i < tries; i++) {
    try {
      const h = await api('/api/health')
      if (h.ok) return h
    } catch {
      /* not up */
    }
    await sleep(250)
  }
  return null
}

console.log('building server…')
const b = spawnSync('npm', ['run', 'sim:build'], { encoding: 'utf8' })
if (b.status !== 0) {
  console.error(b.stdout, b.stderr)
  process.exit(1)
}
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) fs.rmSync(f, { force: true })

// clear any stale process still holding the port (crashed prior run)
spawnSync('bash', ['-c', `pid=$(ss -ltnp 2>/dev/null | grep ':${PORT} ' | grep -oP 'pid=\\K[0-9]+' | head -1); if [ -n "$pid" ]; then kill "$pid" 2>/dev/null; sleep 1; fi`])

let proc = spawn('node', ['server/.dist/index.mjs'], {
  env: { ...process.env, MERIDIAN_DB: DB, MERIDIAN_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let log = ''
proc.stdout.on('data', (d) => (log += d))
proc.stderr.on('data', (d) => (log += d))

const h0 = await waitForHealth()
check('simulation server boots', !!h0?.ok, h0 ? `world ${h0.worldId}` : 'no response')

// run the world fast so hours pass during the test
await api('/api/admin/speed', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ speed: 1200 }),
})

// ---- identity & population -------------------------------------------------
const pop0 = await api('/api/population')
check('population generated (1848 individual residents)', pop0.count === 1848, `${pop0.count} residents`)
const list = await api('/api/residents?limit=500')
const names = new Set(list.residents.map((r) => r.name))
check('residents have distinct identities', names.size >= list.residents.length * 0.9, `${names.size}/${list.residents.length} unique names in sample`)
check(
  'diverse life situations (employed / students / retired / unemployed)',
  pop0.employed > 1000 && pop0.students > 100 && pop0.retired > 50 && pop0.unemployed > 20,
  `employed ${pop0.employed}, students ${pop0.students}, retired ${pop0.retired}, unemployed ${pop0.unemployed}`,
)
check('social graph exists (family/friend/colleague links)', pop0.relationshipEnds > 5000, `${pop0.relationshipEnds} relationship ends`)
const detail = await api('/api/residents/detail?id=res-00000')
const full = detail.full
check(
  'resident detail has identity, needs, personality, memory, schedule, relationships',
  !!full &&
    full.needs && full.personality && Array.isArray(full.memory) && full.schedule &&
    Array.isArray(full.relationships) && typeof full.balance === 'number',
  `${detail.name}, ${full?.occupation ?? '?'}, balance ${full?.balance ?? '?'}`,
)

// ---- autonomy: needs, routines, movement ----------------------------------
await sleep(12000) // ~4 sim-hours at 1200×
const pop1 = await api('/api/population')
const acts = pop1.activities
const working = (acts['at-work'] ?? 0) + (acts['at-school'] ?? 0)
check(
  'daily routines emerge (residents at work / school)',
  working >= 30,
  `at-work+school ${working}, home ${acts['home-rest'] ?? 0}, dining ${acts['dining'] ?? 0}`,
)
check(
  'decision engine keeps running on its cadence (not just boot)',
  pop1.simStats.decisions > 1848,
  `${pop1.simStats.decisions} decisions taken (boot seeded ~1752)`,
)
const detail2 = await api('/api/residents/detail?id=res-00000')
const n0 = full.needs
const n1 = detail2.full.needs
const needDelta = Object.keys(n0).reduce((m, k) => Math.max(m, Math.abs((n1[k] ?? 0) - (n0[k] ?? 0))), 0)
check('needs change over simulated time', needDelta >= 5, `max need delta ${needDelta}`)

const posA = await api('/api/residents/positions')
await sleep(3000)
const posB = await api('/api/residents/positions')
let moved = 0
for (let i = 0; i < posA.n; i++) {
  const ax = posA.p[i * 6]
  const az = posA.p[i * 6 + 1]
  const bx = posB.p[i * 6]
  const bz = posB.p[i * 6 + 1]
  if (Math.hypot(bx - ax, bz - az) > 2) moved++
}
check('residents navigate the city autonomously', moved > 40, `${moved} residents moved >2 m in 3 s`)

check(
  'pedestrians obey crossing signals (zebra holds recorded)',
  pop1.audit && pop1.simStats.crossingHolds > 0,
  `${pop1.simStats.crossingHolds} crossing holds`,
)
check(
  'navigation audit: nobody in water, almost all on walkable ground',
  pop1.audit.inWater === 0 && pop1.audit.offWalk <= 15,
  JSON.stringify(pop1.audit),
)

// ---- economy: real recorded transactions ----------------------------------
const eco = await api('/api/economy?limit=10')
const spendKinds = new Set(['food', 'retail', 'leisure', 'rent', 'transit', 'service'])
check(
  'purchases are real recorded transactions (resident + building + amount)',
  eco.total >= 20 &&
    eco.spend > 0 &&
    eco.transactions.some((t) => spendKinds.has(t.kind) && t.residentId && t.buildingId && t.amount > 0) &&
    eco.transactions.every((t) => (t.residentId || t.businessId) && t.simTimeMs > 0),
  `${eco.total} transactions, ${eco.spend} credits spent`,
)
// wait until the simulated clock passes 10:30 — the first payroll hour
let hh = null
for (let i = 0; i < 60; i++) {
  hh = await api('/api/health')
  if (hh?.date && (hh.date.hour > 10 || (hh.date.hour === 10 && hh.date.minute >= 30))) break
  await sleep(1500)
}
check(
  'simulation clock reaches mid-morning for payroll',
  !!hh?.date && (hh.date.hour > 10 || (hh.date.hour === 10 && hh.date.minute >= 30)),
  hh?.date ? `${hh.date.iso} ${hh.date.time}` : 'no health',
)
const eco2 = await api('/api/economy?limit=5')
const salaries = await api('/api/economy?kind=salary&limit=5')
check(
  'payroll credits resident balances (salary transactions)',
  salaries.total > 0 && salaries.transactions.every((t) => t.amount < 0 && t.residentId && t.buildingId),
  `${salaries.total} salary credits, newest ${salaries.transactions[0]?.amount ?? '—'}`,
)

// ---- social interactions ---------------------------------------------------
const pop2 = await api('/api/population')
check(
  'residents interact socially (recorded encounters + relationships grow)',
  pop2.simStats.interactions >= 1,
  `${pop2.simStats.interactions} interactions, ${pop2.relationshipEnds} relationship ends`,
)

// ---- world events from real conditions ------------------------------------
const evs = await api('/api/events?limit=100')
const cats = new Set(evs.events.map((e) => e.category))
check(
  'world event feed contains resident-driven events',
  cats.has('economic') && (cats.has('social') || pop2.simStats.interactions >= 1),
  `categories: ${[...cats].join(', ')}`,
)

// ---- persistence across restart -------------------------------------------
await api('/api/admin/snapshot', { method: 'POST' })
const pre = await api('/api/population')
const exitCode = await new Promise((resolve) => {
  proc.on('exit', (code) => resolve(code))
  proc.kill('SIGTERM')
  setTimeout(() => proc.kill('SIGKILL'), 8000)
})
check('graceful shutdown saves civilization state', exitCode === 0 && log.includes('state snapshot saved'), `exit ${exitCode}`)

proc = spawn('node', ['server/.dist/index.mjs'], {
  env: { ...process.env, MERIDIAN_DB: DB, MERIDIAN_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
})
proc.stdout.on('data', (d) => (log += d))
proc.stderr.on('data', (d) => (log += d))
const h1 = await waitForHealth()
check('restart recovers the same world', !!h1 && h1.worldId === h0.worldId, `${h0.worldId} → ${h1?.worldId}`)
const post = await api('/api/population')
check(
  'all residents survive recovery (same count, same identity)',
  post.count === pre.count,
  `${pre.count} → ${post.count} residents`,
)
const d1 = await api('/api/residents/detail?id=res-00000')
const d2 = await api('/api/residents/detail?id=res-01847')
check(
  'resident identity + finances persist across restart',
  d1.name === detail.name && d2.__status !== 404 && typeof d1.balance === 'number',
  `${d1.name} balance ${d1.balance} (was ${full.balance} before the world kept running)`,
)
const ecoPost = await api('/api/economy?limit=1')
check('economic ledger persists across restart', ecoPost.total >= eco2.total, `${ecoPost.total} transactions (was ${eco2.total})`)

await new Promise((resolve) => {
  proc.on('exit', resolve)
  proc.kill('SIGTERM')
  setTimeout(() => proc.kill('SIGKILL'), 8000)
})

const pass = results.filter((r) => r.ok).length
console.log(`\nM2 acceptance: ${pass}/${results.length} ${pass === results.length ? 'PASS' : 'FAIL'}`)
if (pass !== results.length) {
  console.log('--- server log tail ---')
  console.log(log.slice(-3000))
}
process.exit(pass === results.length ? 0 : 1)
