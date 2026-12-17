/**
 * Resident decision-making — utility-based AI (§3.4).
 * Each candidate action is scored from needs, personality, money, distance,
 * schedule and available services; the best plan wins (with personality
 * noise for variety). No external APIs — pure local decision logic.
 */
import type { CityModel, Building } from '../../../src/data/types'
import { Rng } from '../../../src/data/rng'
import { simDate } from '../clock'
import type { SimEventInput } from '../bus'
import type { Resident, Goal, Activity, Transaction, Memory } from './types'
import type { PedGrid } from './nav'

export interface ResidentCtx {
  city: CityModel
  grid: PedGrid
  now: number // sim ms
  rng: Rng
  emit: (ev: SimEventInput) => void
  addTransaction: (tx: Omit<Transaction, 'id' | 'simTimeMs'>) => void
  residentsById: Map<string, Resident>
  venueCache: { key: string; at: number; list: Building[] }
  /** economy hook (§4): execute a purchase at a business — returns credits paid, null if venue closed */
  sell?: (buildingId: string, kind: 'food' | 'retail' | 'leisure', baseCost: number, r: Resident) => number | null
  /** economy hook: false when the building's business has closed */
  venueOpen?: (buildingId: string) => boolean
  /** economy hook: district landlord business id for rent */
  landlordId?: (districtId: string) => string | undefined
  /** economy hook: business operating at a building (for tx annotation) */
  businessIdAt?: (buildingId: string) => string | undefined
}

const HOME_CATS = new Set(['Residential House', 'Apartment Block'])

const VENUE_KINDS = {
  dine: { cats: ['Restaurant', 'Hotel', 'Kiosk'], h0: 6.5, h1: 23, cost: [9, 32] as [number, number] },
  shop: { cats: ['Retail Store', 'Shopping Centre', 'Kiosk'], h0: 8, h1: 21.5, cost: [12, 75] as [number, number] },
  leisure: { cats: ['Entertainment Venue', 'Stadium', 'Hotel'], h0: 10, h1: 23.5, cost: [10, 42] as [number, number] },
}
type VenueKind = keyof typeof VENUE_KINDS

function hourOf(now: number): number {
  const d = new Date(now)
  return d.getUTCHours() + d.getUTCMinutes() / 60
}

function openNow(kind: VenueKind, now: number): boolean {
  const h = hourOf(now)
  const v = VENUE_KINDS[kind]
  return h >= v.h0 && h < v.h1
}

function venueList(kind: VenueKind, ctx: ResidentCtx): Building[] {
  const v = VENUE_KINDS[kind]
  const key = `venue:${kind}`
  if (ctx.venueCache.key === key && ctx.now - ctx.venueCache.at < 3_600_000) return ctx.venueCache.list
  const list = ctx.city.buildings.filter(
    (b) => v.cats.includes(b.category) && ctx.venueOpen?.(b.id) !== false,
  )
  ctx.venueCache.key = key
  ctx.venueCache.at = ctx.now
  ctx.venueCache.list = list
  return list
}

function nearestVenue(kind: VenueKind, from: { x: number; z: number }, ctx: ResidentCtx): Building | null {
  const list = venueList(kind, ctx)
  let best: Building | null = null
  let bd = Infinity
  for (const b of list) {
    const d = Math.hypot(b.x - from.x, b.z - from.z)
    if (d < bd) {
      bd = d
      best = b
    }
  }
  return best
}

function nearestPark(from: { x: number; z: number }, ctx: ResidentCtx): { id: string; x: number; z: number } | null {
  let best: { id: string; x: number; z: number } | null = null
  let bd = Infinity
  for (const p of ctx.city.parks) {
    const px = (p.rect.x0 + p.rect.x1) / 2
    const pz = (p.rect.z0 + p.rect.z1) / 2
    const d = Math.hypot(px - from.x, pz - from.z)
    if (d < bd) {
      bd = d
      best = { id: p.id, x: px, z: pz }
    }
  }
  return best
}

function setGoal(r: Resident, goal: Goal, path: { x: number; z: number }[]): boolean {
  if (path.length === 0) return false
  r.goal = goal
  r.path = path
  r.activity = { kind: 'commuting', since: r.activity.since, pose: 0, outdoor: true }
  return true
}

function goto(r: Resident, ctx: ResidentCtx, goal: Goal, tx: number, tz: number): boolean {
  const path = ctx.grid.findPath(r.position.x, r.position.z, tx, tz)
  return setGoal(r, goal, path)
}

function atBuilding(r: Resident, buildingId: string): boolean {
  return r.goal?.buildingId === buildingId && r.path.length === 0
    ? true
    : r.activity.buildingId === buildingId
}

function isAtHome(r: Resident): boolean {
  return r.activity.buildingId === r.home.buildingId && r.path.length === 0
}

function doorPoint(ctx: ResidentCtx, buildingId: string, fb: { x: number; z: number }): { x: number; z: number } {
  return ctx.grid.doorForBuilding(buildingId) ?? fb
}

/** today's occurrence of a decimal-hour timestamp (sim ms, UTC) */
function todayAt(now: number, hour: number): number {
  const d = new Date(now)
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0)
  return start + hour * 3_600_000
}

function pushMemory(r: Resident, kind: Memory['kind'], text: string): void {
  r.memory.push({ t: 0, kind, text })
  if (r.memory.length > 60) r.memory.splice(0, r.memory.length - 60)
}

interface Candidate {
  score: number
  run: () => void
}

/** Main entry: pick and start the best plan for this resident. */
export function decideResident(r: Resident, ctx: ResidentCtx): void {
  const now = ctx.now
  const hour = hourOf(now)
  const p = r.personality
  const sched = r.schedule
  const night = hour >= 21.5 || hour < 5.5
  const needs = r.needs
  const atHome = isAtHome(r)
  const atWork = r.activity.kind === 'at-work'
  const workToday = r.workplace && sched.workStart !== undefined
  const shiftOver =
    atWork &&
    sched.workEnd !== undefined &&
    (sched.nightShift
      ? hour >= sched.workEnd && hour < sched.workEnd + 12
      : hour >= sched.workEnd)

  const noise = () => (ctx.rng.float(-1, 1) + ctx.rng.float(-1, 1)) * 0.22
  const cands: Candidate[] = []

  // ---- sleep -------------------------------------------------------------
  const sleepScore = ((100 - needs.sleep) / 100) * 3.4 + (night ? 1.5 : 0) + (atHome ? 0.5 : 0) - (atWork && !shiftOver ? 2.8 : 0)
  cands.push({
    score: sleepScore + noise(),
    run: () => {
      if (!atHome) {
        const d = doorPoint(ctx, r.home.buildingId, r.home)
        goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
      } else {
        startSleep(r, now)
      }
    },
  })

  // ---- eat ---------------------------------------------------------------
  const eatScore = ((100 - needs.hunger) / 100) * 3.1 + (atHome ? 0.7 : 0) - (r.balance < 12 ? 1.5 : 0)
  cands.push({
    score: eatScore + noise(),
    run: () => {
      if (atHome) {
        eatAtHome(r, ctx)
      } else if (openNow('dine', now) && r.balance >= 8) {
        const v = nearestVenue('dine', r.position, ctx)
        if (v) {
          const d = doorPoint(ctx, v.id, v)
          if (goto(r, ctx, { kind: 'go-dine', buildingId: v.id }, d.x, d.z)) return
        }
        const d = doorPoint(ctx, r.home.buildingId, r.home)
        goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
      } else {
        const d = doorPoint(ctx, r.home.buildingId, r.home)
        goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
      }
    },
  })

  // ---- thirst ------------------------------------------------------------
  const drinkScore = ((100 - needs.thirst) / 100) * 2.7 + (atHome ? 0.5 : 0) - (r.balance < 6 ? 1.2 : 0)
  cands.push({
    score: drinkScore + noise(),
    run: () => {
      if (atHome) {
        r.needs.thirst = Math.min(100, r.needs.thirst + 35)
      } else if (openNow('dine', now) && r.balance >= 5) {
        const v = nearestVenue('dine', r.position, ctx)
        if (v) {
          const d = doorPoint(ctx, v.id, v)
          if (goto(r, ctx, { kind: 'go-dine', buildingId: v.id }, d.x, d.z)) return
        }
        const d = doorPoint(ctx, r.home.buildingId, r.home)
        goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
      } else {
        r.needs.thirst = Math.min(100, r.needs.thirst + 20)
      }
    },
  })

  // ---- work / school -----------------------------------------------------
  if (workToday) {
    const ws = sched.workStart!
    const departAt = todayAt(now, ws) - 45 * 60_000
    const late = now > todayAt(now, ws) - 10 * 60_000
    const soon = now >= departAt
    const workScore =
      (soon ? 3.0 + p.conscientiousness * 0.9 : 0.4) +
      (late ? 1.6 : 0) -
      (shiftOver ? 3.5 : 0) -
      (atWork ? 99 : 0) // already there — decided by schedule logic elsewhere
    if (!atWork || shiftOver) {
      cands.push({
        score: workScore + noise(),
        run: () => {
          if (shiftOver) {
            const d = doorPoint(ctx, r.home.buildingId, r.home)
            goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
            return
          }
          const wp = r.workplace!
          const d = doorPoint(ctx, wp.buildingId, wp)
          const path = ctx.grid.findPath(r.position.x, r.position.z, d.x, d.z)
          const est = pathLen(path) * 1000 // rough metres→ms at 1 m/s scale
          void est
          setGoal(r, { kind: r.student ? 'go-school' : 'go-work', buildingId: wp.buildingId, deadline: todayAt(now, ws) }, path)
        },
      })
    }
  }

  // ---- hygiene (home) ----------------------------------------------------
  cands.push({
    score: ((100 - needs.hygiene) / 100) * 2.1 + (atHome ? 0.4 : 0) - (atHome ? 0 : 1.4) + noise(),
    run: () => {
      if (atHome) {
        r.needs.hygiene = Math.min(100, r.needs.hygiene + 55)
        r.activity = { kind: 'home-chore', since: now, pose: 1, outdoor: false, until: now + 20 * 60_000 }
      } else {
        const d = doorPoint(ctx, r.home.buildingId, r.home)
        goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
      }
    },
  })

  // ---- social ------------------------------------------------------------
  const socialScore = ((100 - needs.social) / 100) * 2.5 * (0.6 + p.extraversion * 0.8) - (r.balance < 8 ? 0.3 : 0)
  cands.push({
    score: socialScore + noise(),
    run: () => startMeet(r, ctx),
  })

  // ---- leisure -----------------------------------------------------------
  const leisureScore = ((100 - needs.recreation) / 100) * 2.3 * (0.7 + p.openness * 0.6)
  cands.push({
    score: leisureScore + noise(),
    run: () => {
      const park = nearestPark(r.position, ctx)
      const usePark = park && (r.balance < 40 || ctx.rng.chance(0.55))
      if (usePark && park) {
        if (goto(r, ctx, { kind: 'go-park', buildingId: park.id }, park.x, park.z)) return
      }
      if (openNow('leisure', now) && r.balance >= 12) {
        const v = nearestVenue('leisure', r.position, ctx)
        if (v) {
          const d = doorPoint(ctx, v.id, v)
          if (goto(r, ctx, { kind: 'go-leisure', buildingId: v.id }, d.x, d.z)) return
        }
      }
      if (park) goto(r, ctx, { kind: 'go-park', buildingId: park.id }, park.x, park.z)
    },
  })

  // ---- shopping errand ---------------------------------------------------
  const shopScore = (needs.thirst < 45 || needs.recreation < 40 ? 1.4 : 0.3) * (0.7 + p.openness * 0.6) - (r.balance < 25 ? 1.2 : 0)
  cands.push({
    score: shopScore + noise(),
    run: () => {
      if (openNow('shop', now) && r.balance >= 20) {
        const v = nearestVenue('shop', r.position, ctx)
        if (v) {
          const d = doorPoint(ctx, v.id, v)
          if (goto(r, ctx, { kind: 'go-shop', buildingId: v.id }, d.x, d.z)) return
        }
      }
      const d = doorPoint(ctx, r.home.buildingId, r.home)
      goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
    },
  })

  // ---- return home -------------------------------------------------------
  const shouldReturn =
    !atHome &&
    (hour >= sched.sleepHour - 1.2 ||
      hour < sched.wakeHour + 0.8 ||
      (r.retired && !workToday && hour >= 19) ||
      (r.unemployed && !workToday && hour >= 18 && ctx.rng.chance(0.5)))
  if (shouldReturn) {
    cands.push({
      score: 2.4 + noise(),
      run: () => {
        const d = doorPoint(ctx, r.home.buildingId, r.home)
        goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
      },
    })
  }

  // ---- hygiene/rest at home when nothing urgent ---------------------------
  if (atHome && !workToday) {
    cands.push({
      score: 0.9 + ((100 - needs.recreation) / 100) * 0.4 + noise(),
      run: () => {
        r.activity = { kind: 'home-rest', since: now, pose: ctx.rng.chance(0.4) ? 3 : 1, outdoor: false, until: now + ctx.rng.int(45, 150) * 60_000 }
      },
    })
  }

  // ---- wander (street life) ---------------------------------------------
  cands.push({
    score: 0.65 + (night ? -0.3 : 0) + noise(),
    run: () => {
      if (!atHome && ctx.rng.chance(0.35)) {
        const d = doorPoint(ctx, r.home.buildingId, r.home)
        goto(r, ctx, { kind: 'go-home' }, d.x, d.z)
        return
      }
      const ang = ctx.rng.float(0, Math.PI * 2)
      const rad = ctx.rng.float(40, 190)
      const tx = r.position.x + Math.cos(ang) * rad
      const tz = r.position.z + Math.sin(ang) * rad
      if (!goto(r, ctx, { kind: 'go-wander' }, tx, tz)) {
        r.activity = { kind: 'out-and-about', since: now, pose: 1, outdoor: true, until: now + ctx.rng.int(20, 60) * 60_000 }
      }
    },
  })

  // pick argmax
  let best = cands[0]
  for (const c of cands) if (c.score > best.score) best = c
  r.urgent = false
  r.lastDecision = now
  best.run()
  if (!r.goal && !r.activity.until) {
    r.activity.until = now + ctx.rng.int(15, 45) * 60_000
  }
}

function pathLen(path: { x: number; z: number }[]): number {
  let n = 0
  for (let i = 1; i < path.length; i++) n += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z)
  return n
}

function eatAtHome(r: Resident, ctx: ResidentCtx): void {
  const now = ctx.now
  r.needs.hunger = Math.min(100, r.needs.hunger + 42)
  r.needs.thirst = Math.min(100, r.needs.thirst + 22)
  r.mealsToday += 1
  r.activity = { kind: 'home-chore', since: now, pose: 1, outdoor: false, until: now + ctx.rng.int(15, 35) * 60_000 }
}

function startSleep(r: Resident, now: number): void {
  const until = now + Math.min(9 * 3_600_000, Math.max(2 * 3_600_000, (100 - r.needs.sleep) * 5 * 60_000))
  r.activity = { kind: 'home-sleep', since: now, buildingId: r.home.buildingId, pose: 3, outdoor: false, until }
}

/** Meet a friend/colleague at a park or café. */
function startMeet(r: Resident, ctx: ResidentCtx): void {
  const now = ctx.now
  const friends = r.relationships.filter((x) => x.kind === 'friend' && x.strength > 30)
  const pool = friends.length > 0 ? friends : r.relationships
  if (pool.length === 0) {
    // no relationships yet — go where people are
    const park = nearestPark(r.position, ctx)
    if (park && goto(r, ctx, { kind: 'go-park', buildingId: park.id }, park.x, park.z)) return
    r.activity = { kind: 'out-and-about', since: now, pose: 1, outdoor: true, until: now + 40 * 60_000 }
    return
  }
  const pick = ctx.rng.pick(pool)
  const other = ctx.residentsById.get(pick.otherId)
  if (!other) return
  // invite a partner who is free enough to accept
  const partnerFree = !other.goal || other.activity.kind === 'home-rest' || other.activity.kind === 'out-and-about'
  const spotPark = nearestPark(
    { x: (r.position.x + other.position.x) / 2, z: (r.position.z + other.position.z) / 2 },
    ctx,
  )
  const usePark = spotPark && ctx.rng.chance(0.6)
  if (usePark && spotPark) {
    const okA = goto(r, ctx, { kind: 'go-meet', buildingId: spotPark.id, withResidentId: other.id }, spotPark.x, spotPark.z)
    if (okA && partnerFree && !other.goal) {
      goto(other, ctx, { kind: 'go-meet', buildingId: spotPark.id, withResidentId: r.id }, spotPark.x, spotPark.z)
    }
    if (okA) return
  }
  const v = nearestVenue('dine', { x: (r.position.x + other.position.x) / 2, z: (r.position.z + other.position.z) / 2 }, ctx)
  if (v && openNow('dine', now)) {
    const d = doorPoint(ctx, v.id, v)
    const okA = goto(r, ctx, { kind: 'go-meet', buildingId: v.id, withResidentId: other.id }, d.x, d.z)
    if (okA && partnerFree && !other.goal) {
      goto(other, ctx, { kind: 'go-meet', buildingId: v.id, withResidentId: r.id }, d.x, d.z)
    }
    if (okA) return
  }
  r.activity = { kind: 'out-and-about', since: now, pose: 1, outdoor: true, until: now + 30 * 60_000 }
}

/** Arrival + stay completion — performs the real transaction/action (§3.2, §4.4). */
export function onArrive(r: Resident, ctx: ResidentCtx): void {
  const goal = r.goal
  if (!goal) return
  const now = ctx.now
  const rng = ctx.rng
  r.goal = null

  switch (goal.kind) {
    case 'go-home': {
      const sleepy = r.needs.sleep < 45 || hourOf(now) >= r.schedule.sleepHour || hourOf(now) < r.schedule.wakeHour
      if (sleepy) startSleep(r, now)
      else {
        r.activity = { kind: 'home-rest', since: now, buildingId: r.home.buildingId, pose: rng.chance(0.4) ? 3 : 1, outdoor: false, until: now + rng.int(40, 160) * 60_000 }
      }
      r.path = []
      return
    }
    case 'go-work':
    case 'go-school': {
      const ws = r.schedule.workStart ?? 9
      const we = r.schedule.workEnd ?? 17
      const until = todayAt(now, we) + (r.schedule.nightShift && we < 12 ? 24 * 3_600_000 : 0)
      r.activity = {
        kind: r.student ? 'at-school' : 'at-work',
        since: now,
        buildingId: goal.buildingId,
        pose: 1,
        outdoor: false,
        until: Math.max(now + 30 * 60_000, until),
      }
      // initialise the pay clock on the FIRST arrival only — re-arrivals
      // (the decide loop re-issues go-work) must not bump it, or payroll
      // would never see lastPayHour < hour
      if (r.lastPayHour < 0) r.lastPayHour = Math.floor(hourOf(now))
      void ws
      r.path = []
      return
    }
    case 'go-dine': {
      const v = VENUE_KINDS.dine
      const cost = Math.round(rng.float(v.cost[0], v.cost[1]))
      if (r.balance >= cost) {
        // economy hook returns the dynamic price paid, or null when the
        // venue's business has closed (no charge, no ledger entry)
        const paid = ctx.sell ? ctx.sell(goal.buildingId ?? '', 'food', cost, r) : cost
        if (paid !== null) {
          r.balance -= paid
          pushMemory(r, 'purchase', `Bought a meal for ${paid} credits`)
          ctx.addTransaction({
            residentId: r.id,
            buildingId: goal.buildingId ?? '',
            businessId: ctx.businessIdAt?.(goal.buildingId ?? ''),
            kind: 'food',
            amount: paid,
            note: `${r.first} dined out`,
          })
          if (paid > 26) {
          ctx.emit({
            category: 'economic',
            type: 'purchase',
            description: `${r.first} ${r.last} spent ${paid} credits at ${goal.buildingId}`,
            severity: 0,
            entities: [{ kind: 'resident', id: r.id }, { kind: 'building', id: goal.buildingId ?? '' }],
            })
          }
        }
      }
      r.needs.hunger = Math.min(100, r.needs.hunger + rng.float(48, 62))
      r.needs.thirst = Math.min(100, r.needs.thirst + rng.float(20, 35))
      r.mealsToday += 1
      r.activity = { kind: 'dining', since: now, buildingId: goal.buildingId, pose: 1, outdoor: false, until: now + rng.int(25, 55) * 60_000 }
      r.path = []
      return
    }
    case 'go-shop': {
      const v = VENUE_KINDS.shop
      const cost = Math.round(rng.float(v.cost[0], v.cost[1]))
      if (r.balance >= cost) {
        const paid = ctx.sell ? ctx.sell(goal.buildingId ?? '', 'retail', cost, r) : cost
        if (paid !== null) {
          r.balance -= paid
          ctx.addTransaction({ residentId: r.id, buildingId: goal.buildingId ?? '', businessId: ctx.businessIdAt?.(goal.buildingId ?? ''), kind: 'retail', amount: paid, note: `${r.first} shopping` })
          pushMemory(r, 'purchase', `Shopping trip, −${paid} credits`)
        }
      }
      r.needs.recreation = Math.min(100, r.needs.recreation + 16)
      r.needs.thirst = Math.min(100, r.needs.thirst + 12)
      r.activity = { kind: 'shopping', since: now, buildingId: goal.buildingId, pose: 1, outdoor: false, until: now + rng.int(18, 45) * 60_000 }
      r.path = []
      return
    }
    case 'go-leisure': {
      const v = VENUE_KINDS.leisure
      const cost = Math.round(rng.float(v.cost[0], v.cost[1]))
      if (r.balance >= cost) {
        const paid = ctx.sell ? ctx.sell(goal.buildingId ?? '', 'leisure', cost, r) : cost
        if (paid !== null) {
          r.balance -= paid
          ctx.addTransaction({ residentId: r.id, buildingId: goal.buildingId ?? '', businessId: ctx.businessIdAt?.(goal.buildingId ?? ''), kind: 'leisure', amount: paid, note: `${r.first} outing` })
        }
      }
      r.needs.recreation = Math.min(100, r.needs.recreation + rng.float(50, 70))
      r.activity = { kind: 'leisure', since: now, buildingId: goal.buildingId, pose: rng.chance(0.5) ? 3 : 1, outdoor: false, until: now + rng.int(60, 130) * 60_000 }
      r.path = []
      return
    }
    case 'go-park': {
      r.needs.recreation = Math.min(100, r.needs.recreation + rng.float(34, 52))
      r.needs.safety = Math.min(100, r.needs.safety + 4)
      r.activity = { kind: 'leisure', since: now, buildingId: goal.buildingId, pose: rng.chance(0.55) ? 3 : 1, outdoor: true, until: now + rng.int(40, 100) * 60_000 }
      r.path = []
      return
    }
    case 'go-meet': {
      // wait for the partner; interaction itself is triggered by the social pass
      r.activity = { kind: 'out-and-about', since: now, buildingId: goal.buildingId, pose: 1, outdoor: isParkId(goal.buildingId), until: now + 50 * 60_000 }
      r.path = []
      return
    }
    case 'go-wander':
    default: {
      r.activity = { kind: 'out-and-about', since: now, pose: 1, outdoor: true, until: now + rng.int(20, 70) * 60_000 }
      r.path = []
      return
    }
  }
}

function isParkId(id: string | undefined): boolean {
  return !!id && id.startsWith('park-')
}

/** Social interaction when both partners reach the meeting point (§3.6). */
export function trySocialize(r: Resident, ctx: ResidentCtx): boolean {
  const goal = r.goal
  if (!goal || goal.kind !== 'go-meet' || !goal.withResidentId) return false
  const other = ctx.residentsById.get(goal.withResidentId)
  if (!other) return false
  if (other.goal?.kind !== 'go-meet' || other.goal.buildingId !== goal.buildingId) return false
  const dist = Math.hypot(r.position.x - other.position.x, r.position.z - other.position.z)
  if (dist > 11) return false

  const now = ctx.now
  const spot = goal.buildingId ?? 'the street'
  const outdoor = isParkId(goal.buildingId)
  for (const [a, b] of [
    [r, other],
    [other, r],
  ] as const) {
    a.needs.social = Math.min(100, a.needs.social + ctx.rng.float(45, 62))
    a.goal = null
    a.path = []
    a.activity = { kind: 'socializing', since: now, buildingId: goal.buildingId, pose: 2, outdoor, until: now + ctx.rng.int(18, 42) * 60_000 }
    const rel = a.relationships.find((x) => x.otherId === b.id)
    if (rel) rel.strength = Math.min(100, rel.strength + 7)
    else a.relationships.push({ otherId: b.id, kind: 'friend', strength: 35 })
    pushMemory(a, 'social', `Met ${b.first} ${b.last} at ${spot}`)
  }
  ctx.emit({
    category: 'social',
    type: 'meet',
    description: `${r.first} ${r.last} met ${other.first} ${other.last} at ${spot}`,
    severity: 0,
    entities: [
      { kind: 'resident', id: r.id },
      { kind: 'resident', id: other.id },
    ],
    location: { x: r.position.x, z: r.position.z },
  })
  return true
}

/** Daily rollover: rent + arrears handling (called at each simulated midnight). */
export function dailyRollover(r: Resident, ctx: ResidentCtx): void {
  const rent = Math.round(r.obligationsMonthly / 30)
  r.balance -= rent
  const landlordId = ctx.landlordId?.(r.home.districtId)
  ctx.addTransaction({
    residentId: r.id,
    buildingId: r.home.buildingId,
    businessId: landlordId,
    kind: 'rent',
    amount: rent,
    note: landlordId ? 'Daily rent to landlord' : 'Daily rent share',
  })
  if (r.balance < 0) {
    r.needs.financial = Math.max(0, r.needs.financial - 18)
    pushMemory(r, 'finance', `Balance overdrawn (−${Math.abs(r.balance)} credits)`)
    if (ctx.rng.chance(0.25)) {
      ctx.emit({
        category: 'economic',
        type: 'arrears',
        description: `${r.first} ${r.last} is overdrawn and behind on rent in ${r.home.districtId}`,
        severity: 1,
        entities: [{ kind: 'resident', id: r.id }],
        location: { x: r.home.x, z: r.home.z },
      })
    }
  } else {
    r.needs.financial = Math.min(100, r.needs.financial + 6)
  }
  r.mealsToday = 0
  const d = simDate(ctx.now)
  r.dayKey = d.iso
}

export { hourOf, todayAt, isParkId, pushMemory, HOME_CATS }
