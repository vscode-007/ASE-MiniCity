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

export interface ApiDeps {
  world: World
  db: SimDb
  loop: SimLoop
  bus: EventBus
  systems: SimSystem[]
  startedWall: number
  onSnapshot: () => void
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
