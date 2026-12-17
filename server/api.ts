/**
 * HTTP API — the structured interface between the simulation core and any
 * client (3D app, admin console, tests). Read endpoints are spectator-safe;
 * /api/admin/* endpoints are for administration/monitoring only (§16) and are
 * never surfaced in the spectator interface.
 */
import http from 'node:http'
import { URL } from 'node:url'
import type { SimDb } from './sim/db'
import type { World } from './sim/world'
import type { SimLoop, SimSystem } from './sim/scheduler'
import { clampSpeed, simDate, dayPhase, SPEED_PRESETS } from './sim/clock'
import type { EventBus } from './sim/bus'
import { bumpRev } from './sim/world'
import type { ResidentRuntime } from './sim/residents/system'
import type { EconomyRuntime } from './sim/economy/system'
import type { Business } from './sim/economy/types'
import { residentSummary } from './sim/residents/system'
import type { Resident, Transaction } from './sim/residents/types'

export interface ApiDeps {
  world: World
  db: SimDb
  loop: SimLoop
  bus: EventBus
  systems: SimSystem[]
  startedWall: number
  onSnapshot: () => void
  residentRuntime?: ResidentRuntime
  economyRuntime?: EconomyRuntime
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type',
  })
  res.end(payload)
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
  } catch {
    return {}
  }
}

export function createApi(deps: ApiDeps): http.Server {
  const { world, db, loop, bus, systems } = deps

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const route = `${req.method} ${url.pathname}`

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET,POST,OPTIONS',
        'access-control-allow-headers': 'content-type',
      })
      res.end()
      return
    }

    switch (route) {
      case 'GET /api/health': {
        json(res, 200, {
          ok: true,
          worldId: world.data.worldId,
          rev: world.data.rev,
          simTimeMs: world.data.clock.simTimeMs,
          date: simDate(world.data.clock.simTimeMs),
          phase: dayPhase(world.data.clock.simTimeMs),
          speed: world.data.clock.speed,
          paused: world.data.clock.paused,
          ticks: world.data.stats.ticks,
          events: db.countEvents(),
          uptimeSec: Math.round((Date.now() - deps.startedWall) / 1000),
        })
        return
      }

      case 'GET /api/world': {
        json(res, 200, {
          ...world.data,
          date: simDate(world.data.clock.simTimeMs),
          phase: dayPhase(world.data.clock.simTimeMs),
          citySummary: {
            roads: world.city.roadLines.length,
            buildings: world.city.buildings.length,
            districts: world.city.districts.length,
            intersections: world.city.intersections.length,
            parkingBays: world.city.parkingStalls.length,
            crossings: world.city.crossings.length,
          },
        })
        return
      }

      case 'GET /api/events': {
        const limit = Number(url.searchParams.get('limit') ?? 50)
        const afterSeq = Number(url.searchParams.get('after') ?? 0)
        const category = url.searchParams.get('category') ?? undefined
        json(res, 200, { events: db.listEvents({ afterSeq, limit, category }), maxSeq: db.maxEventSeq() })
        return
      }

      // ------------------------------------------------- residents (M2)
      case 'GET /api/businesses': {
        const limit = Math.min(300, Number(url.searchParams.get('limit') ?? 100))
        const category = url.searchParams.get('category')
        const status = url.searchParams.get('status')
        const all = (world.data.businesses as Business[]) ?? []
        let list = all
        if (category) list = list.filter((b) => b.category === category)
        if (status) list = list.filter((b) => b.status === status)
        const sectors: Record<string, { count: number; employees: number; revenue: number; avgPrice: number; closed: number }> = {}
        for (const b of all) {
          const s = (sectors[b.category] ??= { count: 0, employees: 0, revenue: 0, avgPrice: 0, closed: 0 })
          s.count += 1
          s.employees += b.employees.length
          s.revenue += b.revenueMonth
          s.avgPrice += b.price
          if (b.status === 'closed') s.closed += 1
        }
        for (const s of Object.values(sectors)) s.avgPrice = Math.round((s.avgPrice / Math.max(1, s.count)) * 1000) / 1000
        const tail = list.slice(-limit).reverse().map((b) => ({
          id: b.id, name: b.name, category: b.category, districtId: b.districtId,
          buildingId: b.buildingId,
          status: b.status, kind: b.kind, cash: Math.round(b.cash), employees: b.employees.length,
          price: b.price, inventory: b.inventory, revenueMonth: b.revenueMonth,
        }))
        const stats = deps.economyRuntime?.stats ?? null
        json(res, 200, { total: all.length, filtered: list.length, sectors, businesses: tail, stats })
        return
      }

      case 'GET /api/businesses/detail': {
        const id = url.searchParams.get('id') ?? ''
        const b = ((world.data.businesses as Business[]) ?? []).find((x) => x.id === id)
        if (!b) {
          json(res, 404, { error: 'business not found' })
          return
        }
        const residents = (world.data.residents as { id: string; first: string; last: string; occupation: string; balance: number }[]) ?? []
        const employees = b.employees
          .map((eid) => residents.find((r) => r.id === eid))
          .filter(Boolean)
          .map((r) => ({ id: r!.id, name: `${r!.first} ${r!.last}`, occupation: r!.occupation, balance: Math.round(r!.balance) }))
        const txs = (world.data.transactions as Transaction[])
          .filter((t) => t.businessId === b.id)
          .slice(-25)
          .reverse()
        json(res, 200, { business: { ...b, cash: Math.round(b.cash) }, employees, transactions: txs })
        return
      }

      case 'GET /api/residents/positions': {
        const rt = deps.residentRuntime
        if (!rt) {
          json(res, 503, { error: 'resident system not ready' })
          return
        }
        const p: number[] = []
        for (const r of rt.residents) {
          p.push(
            Math.round(r.position.x * 10) / 10,
            Math.round(r.position.z * 10) / 10,
            Math.round(r.position.heading * 1000) / 1000,
            r.activity.pose,
            r.activity.outdoor ? 1 : 0,
            r.onZebra ? 1 : 0,
          )
        }
        json(res, 200, { t: world.data.clock.simTimeMs, speed: world.data.clock.speed, n: rt.residents.length, p })
        return
      }

      case 'GET /api/residents': {
        const rt = deps.residentRuntime
        if (!rt) {
          json(res, 503, { error: 'resident system not ready' })
          return
        }
        const limit = Math.min(500, Number(url.searchParams.get('limit') ?? 100))
        const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0))
        const q = (url.searchParams.get('q') ?? '').toLowerCase()
        const district = url.searchParams.get('district')
        let list: Resident[] = rt.residents
        if (district) list = list.filter((r) => r.home.districtId === district)
        if (q) list = list.filter((r) => `${r.first} ${r.last}`.toLowerCase().includes(q) || r.id.includes(q) || r.occupation.toLowerCase().includes(q))
        const page = list.slice(offset, offset + limit).map(residentSummary)
        json(res, 200, { total: list.length, offset, residents: page })
        return
      }

      case 'GET /api/residents/detail': {
        // detail by id: /api/residents/detail?id=res-00042
        const rt = deps.residentRuntime
        const id = url.searchParams.get('id') ?? ''
        const r = rt?.byId.get(id)
        if (!r) {
          json(res, 404, { error: `unknown resident ${id}` })
          return
        }
        json(res, 200, { ...residentSummary(r), full: r })
        return
      }

      case 'GET /api/population': {
        const rt = deps.residentRuntime
        if (!rt) {
          json(res, 503, { error: 'resident system not ready' })
          return
        }
        const activities: Record<string, number> = {}
        const districts: Record<string, number> = {}
        let employed = 0
        let unemployed = 0
        let students = 0
        let retired = 0
        let ageSum = 0
        let balanceSum = 0
        let rels = 0
        for (const r of rt.residents) {
          activities[r.activity.kind] = (activities[r.activity.kind] ?? 0) + 1
          districts[r.home.districtId] = (districts[r.home.districtId] ?? 0) + 1
          if (r.workplace && !r.student) employed++
          else if (r.unemployed) unemployed++
          if (r.student) students++
          if (r.retired) retired++
          ageSum += r.age
          balanceSum += r.balance
          rels += r.relationships.length
        }
        const n = rt.residents.length
        const workforce = employed + unemployed
        const audit = rt.grid.audit(rt.residents.map((r) => r.position))
        json(res, 200, {
          count: n,
          activities,
          districts,
          employed,
          unemployed,
          students,
          retired,
          employmentRate: workforce > 0 ? Math.round((employed / workforce) * 1000) / 10 : null,
          avgAge: n ? Math.round((ageSum / n) * 10) / 10 : null,
          avgBalance: n ? Math.round(balanceSum / n) : null,
          relationshipEnds: rels,
          transactions: (world.data.transactions as Transaction[]).length,
          audit,
          simStats: rt.stats,
        })
        return
      }

      // -------------------------------------------------- economy (M2/M3)
      case 'GET /api/economy': {
        const limit = Math.min(300, Number(url.searchParams.get('limit') ?? 50))
        const kind = url.searchParams.get('kind')
        let txs = world.data.transactions as Transaction[]
        if (kind) txs = txs.filter((t) => t.kind === kind)
        const tail = txs.slice(-limit).reverse()
        let spend = 0
        let income = 0
        for (const t of txs) {
          if (!t.residentId) continue // business settlements are not resident cashflow
          if (t.amount > 0) spend += t.amount
          else income -= t.amount
        }
        json(res, 200, { total: txs.length, spend, income, transactions: tail })
        return
      }

      // -------------------------------------------- resident audit (admin)
      case 'GET /api/admin/residents/audit': {
        const rt = deps.residentRuntime
        if (!rt) {
          json(res, 503, { error: 'resident system not ready' })
          return
        }
        const positions = rt.residents.map((r) => r.position)
        const audit = rt.grid.audit(positions)
        const offenders = rt.residents
          .filter((r) => !rt.grid.isWalkable(r.position.x, r.position.z))
          .slice(0, 12)
          .map((r) => ({
            id: r.id,
            x: Math.round(r.position.x),
            z: Math.round(r.position.z),
            activity: r.activity.kind,
            goal: r.goal?.kind ?? null,
            pathLeft: r.path.length,
          }))
        json(res, 200, {
          ok: true,
          count: rt.residents.length,
          audit,
          offenders,
          stats: rt.stats,
          goalless: rt.residents.filter((r) => !r.goal).length,
          enRoute: rt.residents.filter((r) => r.path.length > 0).length,
          indoor: rt.residents.filter((r) => !r.activity.outdoor).length,
        })
        return
      }

      case 'GET /api/admin/diagnostics': {
        json(res, 200, {
          ok: true,
          worldId: world.data.worldId,
          rev: world.data.rev,
          loop: loop.getStats(),
          systems: systems.map((s) => ({ name: s.name, tier: s.tier, periodMs: s.periodMs })),
          db: {
            healthy: db.healthy(),
            snapshots: db.snapshotCount(),
            events: db.countEvents(),
            maxEventSeq: db.maxEventSeq(),
          },
          clock: world.data.clock,
          memoryMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
        })
        return
      }

      case 'POST /api/admin/speed': {
        const body = await readBody(req)
        const speed = clampSpeed(Number(body.speed))
        world.data.clock.speed = speed
        bumpRev(world.data)
        bus.emit(
          { category: 'system', type: 'speed', description: `Simulation speed set to ${speed}×`, severity: 0 },
          world.data.clock.simTimeMs,
        )
        json(res, 200, { ok: true, speed, presets: SPEED_PRESETS })
        return
      }

      case 'POST /api/admin/pause': {
        const body = await readBody(req)
        world.data.clock.paused = body.paused !== false
        bumpRev(world.data)
        bus.emit(
          {
            category: 'system',
            type: world.data.clock.paused ? 'pause' : 'resume',
            description: world.data.clock.paused ? 'Simulation paused by administrator' : 'Simulation resumed',
            severity: 0,
          },
          world.data.clock.simTimeMs,
        )
        json(res, 200, { ok: true, paused: world.data.clock.paused })
        return
      }

      case 'POST /api/admin/snapshot': {
        deps.onSnapshot()
        json(res, 200, { ok: true, snapshots: db.snapshotCount(), rev: world.data.rev })
        return
      }

      case 'POST /api/admin/recover': {
        // state recovery: reload the latest snapshot into memory
        const snap = db.loadLatestSnapshot()
        if (!snap) {
          json(res, 404, { ok: false, error: 'no snapshot available' })
          return
        }
        try {
          const data = JSON.parse(snap.payload) as typeof world.data
          Object.assign(world.data, data)
          bus.setSeq(Math.max(world.data.eventSeq, db.maxEventSeq()))
          bumpRev(world.data)
          bus.emit(
            {
              category: 'system',
              type: 'recover',
              description: `World state recovered from snapshot (sim time ${simDate(snap.simTimeMs).iso} ${simDate(snap.simTimeMs).time})`,
              severity: 1,
            },
            world.data.clock.simTimeMs,
          )
          json(res, 200, { ok: true, rev: world.data.rev, simTimeMs: world.data.clock.simTimeMs })
        } catch (err) {
          json(res, 500, { ok: false, error: String(err) })
        }
        return
      }

      default:
        json(res, 404, { ok: false, error: `unknown route: ${route}` })
    }
  })

  return server
}
