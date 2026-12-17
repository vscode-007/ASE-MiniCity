/**
 * Resident simulation systems — scheduled cadences per §15:
 *   needs      (agent tier,  5 simulated minutes)
 *   decide     (agent tier, 30 simulated minutes + urgent interrupts)
 *   movement   (critical,  100 simulated ms — pathing, zebras, arrivals,
 *                payroll, social encounters, daily rollover)
 * Everything runs inside the server loop; nothing depends on a renderer.
 */
import type { CityModel } from '../../../src/data/types'
import { Rng } from '../../../src/data/rng'
import { pedWalk } from '../../../src/three/signalTiming'
import type { SimSystem, SimContext } from '../scheduler'
import type { EventBus } from '../bus'
import type { World } from '../world'
import type { Resident, Transaction, Activity } from './types'
import { PedGrid } from './nav'
import { generatePopulation } from './generate'
import { decideResident, onArrive, trySocialize, dailyRollover, payTick, type ResidentCtx } from './decide'
import { simDate } from '../clock'

export interface ResidentRuntime {
  grid: PedGrid
  residents: Resident[]
  byId: Map<string, Resident>
  ctx: ResidentCtx
  txSeq: number
  stats: { crossingHolds: number; decisions: number; interactions: number; pathFailures: number }
}

const HOME_KINDS = new Set(['home-sleep', 'home-rest', 'home-chore'])

export function createResidentSystems(city: CityModel, world: World, bus: EventBus): {
  systems: SimSystem[]
  runtime: ResidentRuntime
} {
  const grid = new PedGrid(city)
  const rng = new Rng(77_2030)
  // recovered worlds keep their citizens (identity, finances, memory);
  // only a brand-new world generates a fresh population.
  const recovered = world.data.residents.length > 0
  const residents: Resident[] = recovered
    ? (world.data.residents as Resident[])
    : generatePopulation(city, grid).residents
  const byId = new Map(residents.map((r) => [r.id, r]))

  if (!recovered) {
    // seed initial activities so the first decide pass assigns morning plans
    for (const r of residents) {
      r.activity = { kind: 'out-and-about', since: 0, pose: 1, outdoor: true, until: 0 }
    }
  }

  const runtime: ResidentRuntime = {
    grid,
    residents,
    byId,
    txSeq: 0,
    stats: { crossingHolds: 0, decisions: 0, interactions: 0, pathFailures: 0 },
    ctx: null as unknown as ResidentCtx,
  }

  const ctx: ResidentCtx = {
    city,
    grid,
    now: world.data.clock.simTimeMs,
    rng,
    emit: (ev) => {
      bus.emit(ev, world.data.clock.simTimeMs)
    },
    addTransaction: (tx) => {
      runtime.txSeq += 1
      const full: Transaction = {
        id: `tx-${String(runtime.txSeq).padStart(7, '0')}`,
        simTimeMs: world.data.clock.simTimeMs,
        ...tx,
      }
      const list = world.data.transactions as Transaction[]
      list.push(full)
      if (list.length > 8000) list.splice(0, list.length - 8000)
    },
    residentsById: byId,
    venueCache: { key: '', at: -1e9, list: [] },
  }
  runtime.ctx = ctx

  // keep world.data.residents the SAME array as runtime.residents
  world.data.residents = residents

  const decideAll = (): void => {
    ctx.now = world.data.clock.simTimeMs
    const now = ctx.now
    for (const r of residents) {
      const activityDone = r.activity.until !== undefined && now >= r.activity.until
      const noPlan = !r.goal
      const due = now - r.lastDecision >= 30 * 60_000
      const wd = new Date(now)
      const workStartMs =
        r.workplace && r.schedule.workStart !== undefined
          ? Date.UTC(wd.getUTCFullYear(), wd.getUTCMonth(), wd.getUTCDate()) + r.schedule.workStart * 3_600_000
          : null
      const commuteDue =
        noPlan &&
        HOME_KINDS.has(r.activity.kind) &&
        workStartMs !== null &&
        now >= workStartMs - 50 * 60_000 &&
        now < workStartMs + 60 * 60_000
      if (r.urgent || activityDone || (noPlan && due) || commuteDue) {
        decideResident(r, ctx)
        runtime.stats.decisions += 1
      }
    }
  }

  const systems: SimSystem[] = [
    // ---------------------------------------------------------------- needs
    {
      name: 'residentNeeds',
      tier: 'agent',
      periodMs: 5 * 60_000,
      run() {
        ctx.now = world.data.clock.simTimeMs
        const dtH = (5 * 60_000) / 3_600_000 // scheduled cadence
        for (const r of residents) {
          const n = r.needs
          const sleeping = r.activity.kind === 'home-sleep'
          if (sleeping) n.sleep = Math.min(100, n.sleep + 15 * dtH)
          else n.sleep = Math.max(0, n.sleep - 4.6 * dtH)
          n.hunger = Math.max(0, n.hunger - 5.5 * dtH)
          n.thirst = Math.max(0, n.thirst - 7 * dtH)
          n.hygiene = Math.max(0, n.hygiene - 2.6 * dtH)
          n.social = Math.max(0, n.social - (2.1 + (1 - r.personality.extraversion) * 1.7) * dtH)
          n.recreation = Math.max(0, n.recreation - 3.1 * dtH)
          if (n.hunger < 8 || n.thirst < 8) n.health = Math.max(0, n.health - 3 * dtH)
          else n.health = Math.min(100, n.health + 0.8 * dtH)
          n.safety = Math.max(0, n.safety - 0.12 * dtH)
          n.financial = Math.max(0, n.financial - 0.25 * dtH)
          if (r.unemployed) n.employment = Math.max(0, n.employment - 5.5 * dtH)
          else n.employment = Math.min(100, n.employment + 1.4 * dtH)
          if (r.workplace && !sleeping) {
            const dist = Math.hypot(r.position.x - r.home.x, r.position.z - r.home.z)
            const target = dist > 600 ? 62 : 82
            n.transportation += (target - n.transportation) * 0.05
          }
          r.urgent = n.sleep < 10 || n.hunger < 9 || n.thirst < 9
        }
      },
    },

    // -------------------------------------------------------------- decisions
    {
      name: 'residentDecide',
      tier: 'agent',
      periodMs: 30 * 60_000,
      run() {
        decideAll()
      },
    },

    // --------------------------------------------------------------- movement
    {
      name: 'residentMove',
      tier: 'critical',
      periodMs: 100, // simulated ms
      run(sim: SimContext) {
        ctx.now = world.data.clock.simTimeMs
        const now = ctx.now
        const dtSim = Math.max(0, sim.simDt) / 1000 // simulated seconds since last run
        if (dtSim <= 0) return

        // daily rollover
        const iso = simDate(now).iso
        const hourNow = new Date(now).getUTCHours() + new Date(now).getUTCMinutes() / 60
        const doRollover = hourNow < 0.5

        for (const r of residents) {
          if (doRollover && r.dayKey !== iso && r.dayKey !== '') dailyRollover(r, ctx)
          if (r.dayKey === '') r.dayKey = iso

          payTick(r, ctx)

          // social encounters at meeting points
          if (r.goal?.kind === 'go-meet') {
            if (trySocialize(r, ctx)) {
              runtime.stats.interactions += 1
              continue
            }
          }

          // arrivals
          if (r.goal && r.path.length === 0) {
            onArrive(r, ctx)
            continue
          }

          // movement along remaining waypoints
          if (r.path.length === 0) continue
          const activity = r.activity
          if (activity.kind !== 'commuting' && activity.kind !== 'waiting-crossing') {
            // a lingering activity interrupted by a new goal already set path
            if (!r.goal) continue
          }

          let budget = r.speed * dtSim * (r.goal && r.goal.deadline !== undefined && now > r.goal.deadline - 5 * 60_000 ? 1.22 : 1)
          let guard = 0
          while (budget > 0 && r.path.length > 0 && guard++ < 64) {
            const wp = r.path[0]
            const dx = wp.x - r.position.x
            const dz = wp.z - r.position.z
            const dist = Math.hypot(dx, dz)

            // zebra gate: entering a crossing requires the walk signal (§4)
            const cidNext = ctx.grid.crossingIdAt(wp.x, wp.z)
            const cidHere = ctx.grid.crossingIdAt(r.position.x, r.position.z)
            if (cidNext && !cidHere && !r.onZebra) {
              const crossing = city.crossings.find((c) => c.id === cidNext)
              if (crossing) {
                const jIdx = city.intersections[crossing.intersection]?.signalIdx ?? -1
                const crossNs = crossing.axis === 'z' ? 1 : 0
                const walk = jIdx >= 0 && pedWalk(jIdx, crossNs === 1, now)
                if (!walk) {
                  runtime.stats.crossingHolds += 1
                  r.onZebra = false
                  r.activity = { kind: 'waiting-crossing', since: r.activity.since, pose: 1, outdoor: true }
                  budget = 0
                  break
                }
              }
            }
            r.onZebra = !!cidHere

            if (dist <= budget) {
              r.position.x = wp.x
              r.position.z = wp.z
              budget -= dist
              r.path.shift()
              if (r.path.length === 0) {
                r.onZebra = false
                onArrive(r, ctx)
                break
              }
            } else {
              const ux = dx / dist
              const uz = dz / dist
              r.position.x += ux * budget
              r.position.z += uz * budget
              r.position.heading = Math.atan2(-uz, ux)
              if (r.activity.kind !== 'commuting') {
                r.activity = { kind: 'commuting', since: now, pose: 0, outdoor: true }
              } else {
                r.activity.pose = 0
                r.activity.outdoor = true
              }
              budget = 0
            }
          }

          // re-derive heading when waiting/arrived faces something sensible
          if (r.path.length > 0) {
            const wp = r.path[0]
            const dx = wp.x - r.position.x
            const dz = wp.z - r.position.z
            if (dx * dx + dz * dz > 0.01) r.position.heading = Math.atan2(-dz, dx)
          }
        }
      },
    },
  ]

  // first decision pass at boot: everyone plans their morning immediately
  decideAll()

  return { systems, runtime }
}

export function residentSummary(r: Resident): Record<string, unknown> {
  return {
    id: r.id,
    name: `${r.first} ${r.last}`,
    age: r.age,
    gender: r.gender,
    district: r.home.districtId,
    occupation: r.occupation,
    workplace: r.workplace?.buildingId ?? null,
    activity: r.activity.kind,
    pose: r.activity.pose,
    outdoor: r.activity.outdoor,
    x: +r.position.x.toFixed(1),
    z: +r.position.z.toFixed(1),
    heading: +r.position.heading.toFixed(3),
    balance: Math.round(r.balance),
    needs: {
      sleep: Math.round(r.needs.sleep),
      hunger: Math.round(r.needs.hunger),
      thirst: Math.round(r.needs.thirst),
      social: Math.round(r.needs.social),
      recreation: Math.round(r.needs.recreation),
    },
  }
}

export type { Activity }
