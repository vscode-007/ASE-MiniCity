/**
 * Meridian City simulation server — Milestone 1 entry point.
 * Runs the civilization independently of any browser or renderer:
 *   clock → scheduler → systems → events → SQLite persistence → HTTP API.
 */
import { buildCityModel } from '../src/data/cityGenerator'
import { SimDb } from './sim/db'
import { EventBus } from './sim/bus'
import { SimLoop } from './sim/scheduler'
import { createWorldData, type World } from './sim/world'
import { simDate, dayPhase } from './sim/clock'
import { timeMarksSystem } from './sim/systems/timeMarks'
import { createResidentSystems } from './sim/residents/system'
import { createEconomySystems } from './sim/economy/system'
import { sellAt, venueOpen, landlordFor, firmAt } from './sim/economy/market'
import { createApi } from './api'

const PORT = Number(process.env.MERIDIAN_PORT ?? 4180)
const DB_PATH = process.env.MERIDIAN_DB ?? 'data/meridian.db'

const startedWall = Date.now()
console.log(`[meridian] building city geometry…`)
const t0 = Date.now()
const city = buildCityModel()
console.log(
  `[meridian] city ready in ${Date.now() - t0} ms — ${city.roadLines.length} roads, ${city.buildings.length} buildings, ${city.intersections.length} intersections`,
)

const db = new SimDb(DB_PATH)
console.log(`[meridian] database: ${DB_PATH}`)

// ---- world state: recover from latest snapshot, otherwise fresh world ----
const snap = db.loadLatestSnapshot()
let world: World
let recovered = false
if (snap) {
  try {
    const data = JSON.parse(snap.payload) as ReturnType<typeof createWorldData>
    world = { data, city, recentEvents: [] }
    recovered = true
    console.log(
      `[meridian] recovered snapshot #${snap.id}: sim ${simDate(data.clock.simTimeMs).iso} ${simDate(data.clock.simTimeMs).time} (rev ${data.rev})`,
    )
  } catch (err) {
    console.error('[meridian] snapshot corrupt, starting fresh:', err)
    world = { data: createWorldData(), city, recentEvents: [] }
  }
} else {
  world = { data: createWorldData(), city, recentEvents: [] }
}
if (db.getMeta('worldId') !== world.data.worldId) {
  db.setMeta('worldId', world.data.worldId)
}

// ---- event bus → persistent event log (+ in-memory tail) ----
const bus = new EventBus(Math.max(world.data.eventSeq, db.maxEventSeq()))
bus.on((ev) => {
  db.appendEvent(ev) // idempotent by event id
  world.data.eventSeq = ev.seq
  world.data.stats.eventsEmitted += 1
  world.recentEvents.push(ev)
  if (world.recentEvents.length > 200) world.recentEvents.splice(0, 100)
})

const saveSnapshot = (): void => {
  db.saveSnapshot({ simTimeMs: world.data.clock.simTimeMs, rev: world.data.rev, data: world.data })
}

// ---- systems + loop ----
const residentSystems = createResidentSystems(city, world, bus)
const economy = createEconomySystems(city, world, bus)

// attach the economy hooks to the resident context: purchases settle
// against real businesses (price, inventory, revenue) — §4 two-sided ledger
{
  const ctx = residentSystems.runtime.ctx
  const biz = economy.runtime.businesses
  ctx.sell = (buildingId, _kind, baseCost) => {
    const sale = sellAt(biz, buildingId, baseCost, economy.runtime.settle)
    if (!sale) return null
    economy.runtime.stats.sales += 1
    return sale.price
  }
  ctx.venueOpen = (buildingId) => venueOpen(biz, buildingId)
  ctx.landlordId = (districtId) => landlordFor(biz, districtId)?.id
  ctx.businessIdAt = (buildingId) => firmAt(biz, buildingId)?.id
}

const systems = [timeMarksSystem, ...residentSystems.systems, ...economy.systems]
const loop = new SimLoop(world, bus, systems, { snapshotEveryRealMs: 15_000, onSnapshot: saveSnapshot })

// ---- HTTP API ----
const api = createApi({
  world, db, loop, bus, systems, startedWall, onSnapshot: saveSnapshot,
  residentRuntime: residentSystems.runtime,
  economyRuntime: economy.runtime,
})
api.on('error', (err: NodeJS.ErrnoException) => {
  console.error(`[meridian] failed to bind port ${PORT}: ${err.message}`)
  process.exit(1)
})
api.listen(PORT, '0.0.0.0', () => {
  console.log(`[meridian] API listening on http://0.0.0.0:${PORT}`)
})

bus.emit(
  {
    category: 'system',
    type: recovered ? 'boot-recovered' : 'boot',
    description: recovered
      ? `Simulation server restarted and recovered continuous world state (world ${world.data.worldId})`
      : `Simulation server started a new civilization (world ${world.data.worldId})`,
    severity: recovered ? 1 : 0,
  },
  world.data.clock.simTimeMs,
)
console.log(
  `[meridian] world ${world.data.worldId} at ${simDate(world.data.clock.simTimeMs).iso} ${simDate(world.data.clock.simTimeMs).time} (${dayPhase(world.data.clock.simTimeMs)}), speed ${world.data.clock.speed}×`,
)

loop.start(50)

// ---- graceful shutdown: snapshot + close (safe restart handling) ----
let shuttingDown = false
function shutdown(reason: string): void {
  if (shuttingDown) return
  shuttingDown = true
  loop.stop()
  bus.emit(
    { category: 'system', type: 'shutdown', description: `Simulation server stopping: ${reason}`, severity: 0 },
    world.data.clock.simTimeMs,
  )
  saveSnapshot()
  api.close()
  db.close()
  console.log(`[meridian] stopped (${reason}) — state snapshot saved`)
  process.exit(0)
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
