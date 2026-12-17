/**
 * Economy systems (§4): commerce settlement, payroll, pricing, and the
 * business lifecycle (growth / struggle / closure / reopening / hiring).
 * All state lives in WorldData; systems only run on the scheduler.
 */
import type { CityModel } from '../../../src/data/types'
import type { World } from '../world'
import type { EventBus } from '../bus'
import type { SimSystem } from '../scheduler'
import type { SimContext } from '../scheduler'
import { Rng } from '../../../src/data/rng'
import { simDate } from '../clock'
import type { Resident } from '../residents/types'
import { pushMemory } from '../residents/decide'
import type { Business } from './types'
import { SECTOR_JOB_TITLES, SECTOR_INCOME } from './types'
import { businessName } from './names'
import { reprice, payWageFrom } from './market'
import { generateBusinesses } from './generate'

export interface EconomyRuntime {
  businesses: Business[]
  byId: Map<string, Business>
  /** business-side ledger entries (restock / takings settlements) */
  settle: (b: Business, amount: number, note: string) => void
  stats: {
    sales: number
    payrollsPaid: number
    wagesShort: number
    hires: number
    layoffs: number
    closures: number
    openings: number
    expansions: number
  }
}

function hourOf(now: number): number {
  const d = new Date(now)
  return d.getUTCHours() + d.getUTCMinutes() / 60
}

export function createEconomySystems(
  city: CityModel,
  world: World,
  bus: EventBus,
): { systems: SimSystem[]; runtime: EconomyRuntime } {
  const rng = new Rng(91_420_30)
  const recovered = world.data.businesses.length > 0
  const businesses: Business[] = recovered
    ? (world.data.businesses as Business[])
    : generateBusinesses(city, world.data.residents as Resident[], rng)
  world.data.businesses = businesses

  const byId = new Map(businesses.map((b) => [b.id, b]))

  /** two-sided settlement helper: business-side ledger entries (no resident) */
  const settle = (b: Business, amount: number, note: string): void => {
    world.data.transactions.push({
      id: `tx-es-${world.data.clock.simTimeMs}-${b.id}`,
      simTimeMs: world.data.clock.simTimeMs,
      residentId: '',
      buildingId: b.buildingId,
      businessId: b.id,
      kind: 'settlement',
      amount,
      note,
    })
    // keep the ledger bounded (same ring behaviour as resident txs)
    const list = world.data.transactions
    if (list.length > 9000) list.splice(0, list.length - 9000)
  }

  const runtime: EconomyRuntime = {
    businesses,
    byId,
    settle,
    stats: { sales: 0, payrollsPaid: 0, wagesShort: 0, hires: 0, layoffs: 0, closures: 0, openings: 0, expansions: 0 },
  }

  const emit = (ev: Parameters<EventBus['emit']>[0]): void => {
    bus.emit(ev, world.data.clock.simTimeMs)
  }

  const residents = (): Resident[] => world.data.residents as Resident[]

  // settlement ledger sampling: cash flows continuously, the ledger line
  // is written every 6 simulated hours (keeps the ring bounded at speed)
  const settleAcc = new Map<string, number>()

  const systems: SimSystem[] = [
    // ---------------------------------------------------------- pricing
    {
      name: 'economyCommerce',
      tier: 'agent',
      periodMs: 30 * 60_000,
      run() {
        for (const b of businesses) {
          if (b.kind !== 'firm' || b.status === 'closed') continue
          b.demandEMA = Math.round((b.demandEMA * 0.85 + b.demandSince * 0.15) * 100) / 100
          b.demandSince = 0
          reprice(b)
        }
      },
    },

    // ---------------------------------------------------------- payroll
    {
      name: 'economyPayroll',
      tier: 'agent',
      periodMs: 60 * 60_000,
      run() {
        const now = world.data.clock.simTimeMs
        const hour = Math.floor(hourOf(now))
        const firms = new Map<string, Business>()
        for (const b of businesses) if (b.kind === 'firm') firms.set(b.buildingId, b)

        for (const r of residents()) {
          if (r.activity.kind !== 'at-work' || !r.workplace || r.student || r.retired) continue
          if (r.lastPayHour < 0) {
            r.lastPayHour = hour
            continue
          }
          let guard = 0
          let acc = 0
          let hours = 0
          const firm = firms.get(r.workplace.buildingId)
          while (r.lastPayHour < hour && guard++ < 24) {
            r.lastPayHour += 1
            const wage = Math.max(6, Math.round(r.workplace.monthlyIncome / 170))
            let paid = wage
            if (firm) {
              paid = payWageFrom(firm, wage)
              if (paid < wage) {
                runtime.stats.wagesShort += 1
                if (guard === 1 && rng.chance(0.4)) {
                  emit({
                    category: 'economic',
                    type: 'unpaid-wages',
                    description: `${firm.name} could only pay ${paid} of ${wage} credits to ${r.first} ${r.last}`,
                    severity: 1,
                    entities: [
                      { kind: 'business', id: firm.id },
                      { kind: 'resident', id: r.id },
                    ],
                    location: { x: firm.x, z: firm.z },
                  })
                }
              }
              runtime.stats.payrollsPaid += 1
            }
            acc += paid
            hours += 1
          }
          if (acc > 0) {
            r.balance += acc
            r.incomeMonthly = r.workplace.monthlyIncome
            world.data.transactions.push({
              id: `tx-econ-${now}-${r.id}`,
              simTimeMs: now,
              residentId: r.id,
              buildingId: r.workplace.buildingId,
              businessId: firm?.id,
              kind: 'salary',
              amount: -acc,
              note: `${hours}h ${r.occupation} pay`,
            })
            r.needs.employment = Math.min(100, r.needs.employment + 1)
            r.needs.financial = Math.min(100, r.needs.financial + 0.6)
          }
        }
        const list = world.data.transactions
        if (list.length > 9000) list.splice(0, list.length - 9000)
      },
    },

    // ---------------------------------------------------- daily settlement
    {
      name: 'economySettlement',
      tier: 'agent',
      periodMs: 60 * 60_000,
      run() {
        const hour = Math.floor(hourOf(world.data.clock.simTimeMs))
        // hourly takings for active firms (sales to the wider regional
        // economy) + operating costs — keeps cash circulating both ways
        for (const b of businesses) {
          if (b.kind !== 'firm' || b.status === 'closed') continue
          const operating = 4 + b.employees.length * 2 + (b.cash < 0 ? 8 : 0) // deficit interest
          b.cash -= operating
          b.costsMonth += operating
          const demandFactor = 0.7 + Math.min(1.5, b.demandEMA * 0.5)
          const inflow = Math.max(0, Math.round((5 + b.employees.length * 3) * demandFactor * rng.float(0.75, 1.3)))
          if (inflow > 0) {
            b.cash += inflow
            b.revenueMonth += inflow
            settleAcc.set(b.id, (settleAcc.get(b.id) ?? 0) + inflow)
          }
        }
        // write the sampled ledger line every 6 simulated hours
        if (hour % 6 === 0) {
          for (const b of businesses) {
            const amt = settleAcc.get(b.id)
            if (amt && amt > 0) {
              settle(b, Math.round(amt), `${6}h accumulated takings`)
              settleAcc.delete(b.id)
            }
          }
        }
      },
    },

    // ---------------------------------------------------------- lifecycle
    {
      name: 'economyLifecycle',
      tier: 'agent',
      periodMs: 60 * 60_000,
      run() {
        const now = world.data.clock.simTimeMs
        const all = residents()

        for (const b of businesses) {
          if (b.kind !== 'firm') continue

          // struggle / closure
          if (b.status === 'active' && b.cash < -100) {
            b.status = 'struggling'
            emit({
              category: 'economic',
              type: 'business-struggle',
              description: `${b.name} is struggling with a cash deficit of ${Math.round(b.cash)} credits`,
              severity: 1,
              entities: [{ kind: 'business', id: b.id }],
              location: { x: b.x, z: b.z },
            })
          }
          if (b.status === 'struggling' && b.cash < -300) {
            b.status = 'closed'
            b.closedSimMs = now
            runtime.stats.closures += 1
            // lay off the workforce
            for (const empId of b.employees) {
              const r = all.find((x) => x.id === empId)
              if (!r) continue
              r.unemployed = true
              r.workplace = null
              r.occupation = 'unemployed'
              r.needs.employment = Math.max(0, r.needs.employment - 25)
              pushMemory(r, 'job', `Laid off from ${b.name}`)
              runtime.stats.layoffs += 1
            }
            b.employees = []
            emit({
              category: 'economic',
              type: 'business-closure',
              description: `${b.name} closed after sustained losses in ${b.districtId}`,
              severity: 2,
              entities: [{ kind: 'business', id: b.id }],
              location: { x: b.x, z: b.z },
            })
            continue
          }

          // recovery → expansion
          if (b.status === 'struggling' && b.cash > 500) {
            b.status = 'active'
            emit({
              category: 'economic',
              type: 'business-recovery',
              description: `${b.name} returned to profitability`,
              severity: 0,
              entities: [{ kind: 'business', id: b.id }],
              location: { x: b.x, z: b.z },
            })
          }
          if (b.status === 'active' && b.cash > 3000 && b.demandEMA > 0.4 && rng.chance(0.25)) {
            b.cash -= 500
            b.costsMonth += 500
            b.employeeCap = Math.min(60, b.employeeCap + 2)
            b.inventoryCap = Math.min(120, b.inventoryCap + 10)
            b.expansions += 1
            runtime.stats.expansions += 1
            emit({
              category: 'economic',
              type: 'business-expansion',
              description: `${b.name} expanded operations (hiring up to ${b.employeeCap})`,
              severity: 0,
              entities: [{ kind: 'business', id: b.id }],
              location: { x: b.x, z: b.z },
            })
          }

          // reopening a closed premises — a new venture takes over
          if (b.status === 'closed' && rng.chance(0.12)) {
            b.status = 'active'
            b.cash = Math.round(rng.float(800, 2600))
            b.revenueMonth = 0
            b.costsMonth = 0
            b.price = 1
            b.demandEMA = 0
            b.inventory = Math.round(b.inventoryCap * 0.7)
            b.reopenCount += 1
            b.closedSimMs = undefined
            b.name = businessName(b.category, b.reopenCount * 31 + b.id.length, rng)
            runtime.stats.openings += 1
            emit({
              category: 'economic',
              type: 'new-business',
              description: `A new venture, ${b.name}, opened in the former premises in ${b.districtId}`,
              severity: 0,
              entities: [{ kind: 'business', id: b.id }],
              location: { x: b.x, z: b.z },
            })
          }

          // hiring: fill open roles from the unemployed pool
          if (
            b.status !== 'closed' &&
            b.employees.length < b.employeeCap &&
            b.cash > 400 &&
            rng.chance(0.35)
          ) {
            const pool = all.filter((r) => r.unemployed && !r.student && !r.retired)
            if (pool.length > 0) {
              const r = pool[rng.int(0, pool.length - 1)]
              const [lo, hi] = SECTOR_INCOME[b.category]
              const monthly = Math.round(rng.float(lo, hi))
              r.unemployed = false
              r.workplace = {
                buildingId: b.buildingId,
                x: b.x,
                z: b.z,
                districtId: b.districtId,
                jobTitle: rng.pick(SECTOR_JOB_TITLES[b.category]),
                monthlyIncome: monthly,
              }
              r.occupation = r.workplace.jobTitle
              r.incomeMonthly = monthly
              r.needs.employment = Math.min(100, r.needs.employment + 30)
              pushMemory(r, 'job', `Hired as ${r.occupation} at ${b.name}`)
              b.employees.push(r.id)
              runtime.stats.hires += 1
              emit({
                category: 'economic',
                type: 'hiring',
                description: `${b.name} hired ${r.first} ${r.last} as ${r.occupation}`,
                severity: 0,
                entities: [
                  { kind: 'business', id: b.id },
                  { kind: 'resident', id: r.id },
                ],
                location: { x: b.x, z: b.z },
              })
            }
          }
        }

        // monthly rollover (soft reset of the rolling counters)
        const iso = simDate(now).iso
        if ((world as unknown as { _econMonth?: string })._econMonth !== iso.slice(0, 7)) {
          ;(world as unknown as { _econMonth?: string })._econMonth = iso.slice(0, 7)
          for (const b of businesses) {
            b.revenueMonth = 0
            b.costsMonth = 0
          }
        }
      },
    },
  ]

  return { systems, runtime }
}
