// Milestone 3 acceptance: real economy — businesses, employment, two-sided
// transactions, supply-demand pricing, and lifecycle emergence (§4).
// Runs with ZERO browsers connected — the economy lives on the server.
// Run: node scripts/m3verify.mjs
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'

const PORT = 4185
const BASE = `http://127.0.0.1:${PORT}`
const DB = 'data/m3verify.db'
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

// ---- business entities ------------------------------------------------------
const biz0 = await api('/api/businesses?limit=100')
check(
  'business entities generated across all ten sectors',
  biz0.total >= 1000 && Object.keys(biz0.sectors).length === 10,
  `${biz0.total} businesses, sectors: ${Object.keys(biz0.sectors).sort().join(',')}`,
)
check(
  'each district has a landlord (housing providers)',
  biz0.sectors.residential?.count === 10,
  `${biz0.sectors.residential?.count ?? 0} landlords`,
)
const firms = biz0.businesses.filter((b) => b.kind === 'firm')
const badFirms = firms.filter((b) => !b.buildingId || typeof b.cash !== 'number')
check(
  'firms have premises, cash and stock',
  firms.length > 0 && badFirms.length === 0,
  badFirms.length ? `offenders: ${JSON.stringify(badFirms.slice(0, 3))}` : `${firms.length} firms sampled`,
)

const pop0 = await api('/api/population')
const empFromBiz = Object.values(biz0.sectors).reduce((m, s) => m + s.employees, 0)
check(
  'employment is linked both ways (residents ↔ businesses)',
  pop0.employed > 1000 &&
    empFromBiz >= pop0.employed &&
    empFromBiz <= pop0.employed + (pop0.students ?? 0) + 30,
  `residents employed ${pop0.employed}, business payrolls ${empFromBiz} (incl. student roles)`,
)

// ---- run the economy fast ---------------------------------------------------
await api('/api/admin/speed', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ speed: 1200 }),
})

// combined wait: sales, payroll, rent (midnight), lifecycle emergence
let eco = null
let popA = null
let stats = null
const t0 = Date.now()
while (Date.now() - t0 < 540000) {
  eco = await api('/api/economy?limit=5')
  stats = (await api('/api/businesses?limit=1'))?.stats ?? null
  const rent = await api('/api/economy?kind=rent&limit=1')
  const salary = await api('/api/economy?kind=salary&limit=1')
  const h = await api('/api/health')
  const ready =
    eco.total > 100 &&
    salary.total > 0 &&
    rent.total > 0 &&
    stats &&
    stats.closures >= 1 &&
    stats.hires >= 1 &&
    stats.expansions >= 1
  if (ready) {
    console.log(`  (economy converged at ${h?.date?.iso} ${h?.date?.time}, stats ${JSON.stringify(stats)})`)
    break
  }
  await sleep(4000)
}

// ---- transactions are two-sided ---------------------------------------------
const sales = await api('/api/economy?kind=food&limit=20')
const retail = await api('/api/economy?kind=retail&limit=10')
const leisure = await api('/api/economy?kind=leisure&limit=10')
const allSaleTxs = [...sales.transactions, ...retail.transactions, ...leisure.transactions]
check(
  'purchases credit real businesses (resident → business, both ids)',
  allSaleTxs.length > 0 && allSaleTxs.some((t) => t.businessId && t.residentId && t.amount > 0),
  `${sales.total} food + ${retail.total} retail + ${leisure.total} leisure sales`,
)

const salary = await api('/api/economy?kind=salary&limit=100')
const badSalary = salary.transactions.filter((t) => !(t.amount < 0 && t.residentId && t.businessId))
check(
  'payroll debits business accounts (business → resident salary)',
  salary.total > 0 && badSalary.length === 0,
  badSalary.length
    ? `offenders: ${JSON.stringify(badSalary.slice(0, 3))}`
    : `${salary.total} salary credits, newest ${salary.transactions[0]?.amount ?? '—'} via ${salary.transactions[0]?.businessId ?? '—'}`,
)

const rent = await api('/api/economy?kind=rent&limit=20')
check(
  'rent flows to district landlords (resident → landlord)',
  rent.total > 0 && rent.transactions.some((t) => t.businessId && t.amount > 0),
  `${rent.total} rent payments`,
)

const settle = await api('/api/economy?kind=settlement&limit=10')
check(
  'business settlements recorded (restock / takings in the ledger)',
  settle.total > 0 && settle.transactions.every((t) => t.businessId && !t.residentId),
  `${settle.total} settlement entries`,
)

// ---- supply & demand pricing ------------------------------------------------
const bizP = await api('/api/businesses?limit=300')
const prices = bizP.businesses.filter((b) => b.kind === 'firm').map((b) => b.price)
const distinct = new Set(prices)
check(
  'prices respond to supply & demand (not fixed)',
  distinct.size >= 5 && prices.some((p) => p > 1.01) && prices.some((p) => p < 0.99),
  `${distinct.size} distinct price levels, range ${Math.min(...prices).toFixed(2)}–${Math.max(...prices).toFixed(2)}`,
)

// ---- lifecycle emergence ----------------------------------------------------
check(
  'business lifecycle emerges (hiring, expansion, closure)',
  stats && stats.hires >= 1 && stats.expansions >= 1 && stats.closures >= 1,
  JSON.stringify(stats),
)
const evs = await api('/api/events?limit=200')
const eTypes = new Set(evs.events.map((e) => e.type))
check(
  'economic events are recorded (struggle / closure / hiring / expansion)',
  (eTypes.has('business-struggle') || eTypes.has('business-closure')) &&
    (eTypes.has('hiring') || eTypes.has('business-expansion')),
  [...eTypes].filter((t) => ['business-struggle', 'business-closure', 'hiring', 'business-expansion', 'new-business', 'unpaid-wages'].includes(t)).join(', ') || 'none',
)

popA = await api('/api/population')
check(
  'population stays employed through the churn',
  popA.employed > 1000,
  `employed ${popA.employed}, unemployed ${popA.unemployed}`,
)

// ---- navigation regression (M2 still green) ---------------------------------
const audit = await api('/api/admin/residents/audit')
check(
  'resident navigation still sound (M2 regression)',
  audit.ok && audit.audit.inWater === 0 && audit.audit.offWalk <= 15,
  JSON.stringify(audit.audit),
)

// ---- API surfaces -----------------------------------------------------------
const detailTarget =
  [...bizP.businesses].sort((a, b) => b.employees - a.employees)[0] ?? bizP.businesses[0]
const detail = await api(`/api/businesses/detail?id=${detailTarget.id}`)
check(
  'business detail API (employees, ledger lines)',
  !!detail.business && Array.isArray(detail.employees) && Array.isArray(detail.transactions),
  `${detail.business?.name}: ${detail.employees.length} employees, ${detail.transactions.length} ledger lines`,
)

// ---- persistence across restart ---------------------------------------------
await api('/api/admin/snapshot', { method: 'POST' })
const preBiz = await api('/api/businesses?limit=5')
const preLedger = (await api('/api/economy?limit=1')).total
const exitCode = await Promise.race([
  new Promise((resolve) => {
    proc.on('exit', (code) => resolve(code))
    proc.kill('SIGTERM')
    setTimeout(() => {
      proc.kill('SIGKILL')
      resolve('killed')
    }, 8000)
  }),
  sleep(12000).then(() => 'timeout'),
])
check(
  'graceful shutdown saves the economy',
  exitCode === 0 && log.includes('state snapshot saved'),
  `exit ${exitCode}${exitCode !== 0 ? ` | log: ${log.slice(-600)}` : ''}`,
)

proc = spawn('node', ['server/.dist/index.mjs'], {
  env: { ...process.env, MERIDIAN_DB: DB, MERIDIAN_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
})
proc.stdout.on('data', (d) => (log += d))
proc.stderr.on('data', (d) => (log += d))
const h1 = await waitForHealth()
check('restart recovers the same world', !!h1 && h1.worldId === h0.worldId, `${h0.worldId} → ${h1?.worldId}`)

const postBiz = await api('/api/businesses?limit=5')
const preFirst = preBiz.businesses.find((b) => b.kind === 'firm') ?? preBiz.businesses[0]
const postFirst = postBiz.businesses.find((b) => b.id === preFirst.id)
check(
  'business entities survive recovery (same ids, same cash)',
  postBiz.total === preBiz.total && !!postFirst && postFirst.cash === preFirst.cash && postFirst.name === preFirst.name,
  `${postBiz.total} businesses, ${preFirst.id} cash ${preFirst.cash} → ${postFirst?.cash}`,
)
const postLedger = (await api('/api/economy?limit=1')).total
check('economic ledger persists and keeps growing', postLedger >= preLedger, `${postLedger} transactions (was ${preLedger})`)
const postSalary = await api('/api/economy?kind=salary&limit=1')
check('payroll history survives restart', postSalary.total >= salary.total, `${postSalary.total} salary entries (was ${salary.total})`)

await new Promise((resolve) => {
  proc.on('exit', resolve)
  proc.kill('SIGTERM')
  setTimeout(() => proc.kill('SIGKILL'), 8000)
})

const pass = results.filter((r) => r.ok).length
console.log(`\nM3 acceptance: ${pass}/${results.length} ${pass === results.length ? 'PASS' : 'FAIL'}`)
if (pass !== results.length) {
  console.log('--- server log tail ---')
  console.log(log.slice(-3000))
}
process.exit(pass === results.length ? 0 : 1)
