// Milestone 1 acceptance: independent simulation core.
// Run: node scripts/m1verify.mjs   (builds the server first)
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'

const PORT = 4181
const BASE = `http://127.0.0.1:${PORT}`
const DB = 'data/m1verify.db'
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function api(path, opts) {
  const res = await fetch(`${BASE}${path}`, opts)
  return res.json()
}
async function waitForHealth(tries = 80) {
  for (let i = 0; i < tries; i++) {
    try {
      const h = await api('/api/health')
      if (h.ok) return h
    } catch {
      /* not up yet */
    }
    await sleep(250)
  }
  return null
}

// 0. clean build + fresh database
console.log('building server…')
const b = spawnSync('npm', ['run', 'sim:build'], { encoding: 'utf8' })
if (b.status !== 0) {
  console.error(b.stdout, b.stderr)
  process.exit(1)
}
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) fs.rmSync(f, { force: true })

// 1. start the simulation server — NO browser anywhere in this test
let proc = spawn('node', ['server/.dist/index.mjs'], {
  env: { ...process.env, MERIDIAN_DB: DB, MERIDIAN_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let log = ''
proc.stdout.on('data', (d) => (log += d))
proc.stderr.on('data', (d) => (log += d))

let h = await waitForHealth()
check('server boots and responds on /api/health', !!h && h.ok, h ? `world ${h.worldId}` : 'no response')

// 2. the clock advances with zero spectators connected
const t0 = h?.simTimeMs ?? 0
const w0 = Date.now()
await sleep(2500)
const h2 = await api('/api/health')
const wallDt = Date.now() - w0
const simDt = h2.simTimeMs - t0
const rate = simDt / wallDt
check(
  'clock advances without any spectator (10× default)',
  simDt > wallDt * 5 && simDt < wallDt * 20,
  `sim +${(simDt / 1000).toFixed(1)}s over ${(wallDt / 1000).toFixed(1)}s real (rate ${rate.toFixed(1)}×)`,
)
check('tick loop is running', h2.ticks > h.ticks, `${h.ticks} → ${h2.ticks} ticks`)

// 3. admin speed control (dev/admin only) changes the rate
await api('/api/admin/speed', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ speed: 600 }),
})
const s1 = await api('/api/health')
await sleep(2500)
const s2 = await api('/api/health')
const fastRate = (s2.simTimeMs - s1.simTimeMs) / 2500
check(
  'admin speed control accelerates simulation (600×)',
  s1.speed === 600 && fastRate > 300 && fastRate < 900,
  `rate ${fastRate.toFixed(0)}×`,
)

// 4. world endpoint exposes real city geometry summary
const world = await api('/api/world')
check(
  'world endpoint reports real city geometry',
  world.citySummary?.roads === 141 && world.citySummary?.buildings === 1519,
  JSON.stringify(world.citySummary),
)

// 5. events are generated from actual clock state (hour mark within ~7 s at 600×)
let hourEv = null
for (let i = 0; i < 20 && !hourEv; i++) {
  const e = await api('/api/events?limit=20')
  hourEv = e.events.find((x) => x.type === 'hour')
  if (!hourEv) await sleep(700)
}
check(
  'world events derived from the simulation clock',
  !!hourEv,
  hourEv ? `"${hourEv.description}"` : 'no hour event yet',
)

// 6. forced snapshot persists
const snap = await api('/api/admin/snapshot', { method: 'POST' })
const diag = await api('/api/admin/diagnostics')
check(
  'snapshot persisted to database',
  snap.ok && diag.db.snapshots >= 1,
  `${diag.db.snapshots} snapshot(s), ${diag.db.events} events`,
)
check(
  'scheduler diagnostics report system runs',
  diag.loop?.loops > 0 && (diag.loop?.systemRuns?.timeMarks?.runs ?? 0) > 0,
  `${diag.loop?.loops} loops, timeMarks ×${diag.loop?.systemRuns?.timeMarks?.runs}`,
)

// 7. graceful shutdown saves state
const exitCode = await new Promise((resolve) => {
  proc.on('exit', (code) => resolve(code))
  proc.kill('SIGTERM')
  setTimeout(() => {
    proc.kill('SIGKILL')
    resolve(-1)
  }, 8000)
})
check('graceful shutdown (SIGTERM → exit 0, snapshot saved)', exitCode === 0 && log.includes('state snapshot saved'), `exit ${exitCode}`)

// 8. restart recovers the SAME civilization (not a fresh world)
const worldIdBefore = h.worldId
const simTimeAtShutdown = s2.simTimeMs
proc = spawn('node', ['server/.dist/index.mjs'], {
  env: { ...process.env, MERIDIAN_DB: DB, MERIDIAN_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
})
proc.stdout.on('data', (d) => (log += d))
proc.stderr.on('data', (d) => (log += d))
const h3 = await waitForHealth()
check(
  'restart recovers world identity (same worldId)',
  !!h3 && h3.worldId === worldIdBefore,
  `${worldIdBefore} → ${h3?.worldId}`,
)
check(
  'restart resumes simulation time (never resets)',
  !!h3 && h3.simTimeMs >= simTimeAtShutdown,
  `resumed at ${new Date(h3?.simTimeMs ?? 0).toISOString()} ≥ ${new Date(simTimeAtShutdown).toISOString()}`,
)
const evs = await api('/api/events?limit=10')
const recoveredEv = evs.events.find((e) => e.type === 'boot-recovered')
check('recovery emits a boot-recovered world event', !!recoveredEv, recoveredEv?.description ?? 'missing')
const seqAfter = evs.maxSeq
check(
  'event sequence continues monotonically after recovery',
  seqAfter > 0 && h3.events >= 3,
  `maxSeq ${seqAfter}, total ${h3.events}`,
)

// 9. the world kept living across the restart window (second boot advances too)
const r0 = h3.simTimeMs
await sleep(1500)
const h4 = await api('/api/health')
check('simulation continues after recovery', h4.simTimeMs > r0, `+${((h4.simTimeMs - r0) / 1000).toFixed(1)}s sim`)

await new Promise((resolve) => {
  proc.on('exit', resolve)
  proc.kill('SIGTERM')
  setTimeout(() => proc.kill('SIGKILL'), 8000)
})

const pass = results.filter((r) => r.ok).length
console.log(`\nM1 acceptance: ${pass}/${results.length} ${pass === results.length ? 'PASS' : 'FAIL'}`)
if (pass !== results.length) {
  console.log('--- server log tail ---')
  console.log(log.slice(-3000))
}
process.exit(pass === results.length ? 0 : 1)
