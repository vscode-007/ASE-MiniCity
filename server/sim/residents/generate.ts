/**
 * Population generation — identities, homes, jobs, households, personality.
 * One resident per CityModel.people spawn so every visible pedestrian is an
 * individual simulated citizen with a real home and (usually) a real job.
 */
import type { CityModel, Building, PersonRole } from '../../../src/data/types'
import { Rng } from '../../../src/data/rng'
import type { Resident, Home, Workplace, Personality, Education, NeedMap } from './types'
import { FIRST_F, FIRST_M, FIRST_X, LAST, JOB_TITLES, SKILLS_BY_EDU } from './names'
import type { PedGrid } from './nav'

const HOME_CATS = new Set(['Residential House', 'Apartment Block'])

const JOB_CAT_BY_ROLE: Record<string, { cats: string[]; titles: string[] }> = {
  office: { cats: ['Office Tower', 'Corporate Headquarters', 'Skyscraper', 'Government Building'], titles: JOB_TITLES.office },
  business: { cats: ['Corporate Headquarters', 'Skyscraper', 'Office Tower'], titles: JOB_TITLES.business },
  medical: { cats: ['Hospital', 'Clinic'], titles: JOB_TITLES.medical },
  retail: { cats: ['Retail Store', 'Shopping Centre', 'Kiosk', 'Restaurant', 'Hotel'], titles: JOB_TITLES.retail },
  construction: { cats: ['Factory', 'Warehouse', 'Research Campus'], titles: JOB_TITLES.construction },
  security: { cats: ['Government Building', 'Hospital', 'Transit Terminal'], titles: JOB_TITLES.security },
  student: { cats: ['School', 'University Building'], titles: JOB_TITLES.student },
  work: { cats: ['Factory', 'Warehouse', 'Transit Terminal'], titles: JOB_TITLES.transit },
  casual: { cats: ['Retail Store', 'Kiosk', 'Restaurant', 'Hotel', 'Entertainment Venue'], titles: JOB_TITLES.retail },
  sport: { cats: ['Entertainment Venue', 'Stadium', 'School'], titles: JOB_TITLES.leisure },
}

function nearestOf<T extends { x: number; z: number }>(list: T[], x: number, z: number): T | null {
  let best: T | null = null
  let bd = Infinity
  for (const t of list) {
    const d = Math.hypot(t.x - x, t.z - z)
    if (d < bd) {
      bd = d
      best = t
    }
  }
  return best
}

function baseNeeds(rng: Rng): NeedMap {
  return {
    hunger: rng.float(60, 95),
    thirst: rng.float(60, 95),
    sleep: rng.float(70, 98),
    health: rng.float(75, 100),
    hygiene: rng.float(70, 98),
    safety: rng.float(65, 95),
    social: rng.float(50, 90),
    recreation: rng.float(50, 90),
    financial: rng.float(45, 90),
    employment: rng.float(60, 100),
    transportation: rng.float(60, 95),
  }
}

function personality(rng: Rng, role: string): Personality {
  const p: Personality = {
    openness: rng.float(0.2, 0.95),
    conscientiousness: rng.float(0.25, 0.95),
    extraversion: rng.float(0.15, 0.95),
    agreeableness: rng.float(0.3, 0.95),
    neuroticism: rng.float(0.1, 0.8),
  }
  if (role === 'business' || role === 'office') p.conscientiousness = Math.min(1, p.conscientiousness + 0.15)
  if (role === 'construction' || role === 'security') p.extraversion = Math.min(1, p.extraversion + 0.1)
  if (role === 'student') p.openness = Math.min(1, p.openness + 0.15)
  return p
}

export interface Population {
  residents: Resident[]
  households: Map<string, string[]> // householdId -> resident ids
}

export function generatePopulation(city: CityModel, grid: PedGrid, seed = 20300406): Population {
  const rng = new Rng(seed)
  const homes: Building[] = city.buildings.filter((b) => HOME_CATS.has(b.category))
  const occupants = new Map<string, number>() // buildingId -> count

  // candidate workplaces by category
  const workBuildings = city.buildings.filter((b) => !HOME_CATS.has(b.category) && b.constructionStatus !== 'Under Construction')

  const residents: Resident[] = []
  const households = new Map<string, string[]>()
  let hhSeq = 0

  const takeHome = (x: number, z: number): Home => {
    // nearest home with free capacity (housing availability is real)
    let best: Building | null = null
    let bd = Infinity
    for (const h of homes) {
      const cap = Math.max(1, Math.round(h.occupancyCapacity / 10) || 2)
      if ((occupants.get(h.id) ?? 0) >= cap) continue
      const d = Math.hypot(h.x - x, h.z - z)
      if (d < bd) {
        bd = d
        best = h
      }
    }
    if (!best) best = nearestOf(homes, x, z)
    if (!best) best = city.buildings[0]
    occupants.set(best.id, (occupants.get(best.id) ?? 0) + 1)
    const rentBase = best.category === 'Apartment Block' ? 55 : 38
    const rent = Math.round(rentBase + Math.min(70, Math.hypot(best.x, best.z) / 28))
    return { buildingId: best.id, x: best.x, z: best.z, districtId: best.districtId, monthlyRent: rent }
  }

  const people = city.people
  for (let i = 0; i < people.length; i++) {
    const person = people[i]
    const role = person.role as PersonRole
    const id = `res-${String(i).padStart(5, '0')}`

    // identity
    const g = rng.chance(0.06) ? 'x' : rng.chance(0.5) ? 'f' : 'm'
    const first = g === 'f' ? rng.pick(FIRST_F) : g === 'm' ? rng.pick(FIRST_M) : rng.pick(FIRST_X)
    const last = rng.pick(LAST)
    const age = role === 'student' ? rng.int(16, 24) : rng.int(18, 72)

    // home — prefer homes near the spawn point
    const home = takeHome(person.x, person.z)

    // household: single, couple or family sharing the home
    let householdId = `hh-${String(hhSeq++).padStart(4, '0')}`
    const prevSameHome = residents.filter((r) => r.home.buildingId === home.buildingId)
    if (prevSameHome.length > 0 && rng.chance(0.7)) {
      householdId = prevSameHome[0].householdId
    }
    if (!households.has(householdId)) households.set(householdId, [])

    // employment
    const retired = age >= 66 && !rng.chance(0.25)
    const student = role === 'student' || (age >= 16 && age <= 23 && rng.chance(0.35))
    let workplace: Workplace | null = null
    let unemployed = false
    let occupation = 'Unemployed'
    let incomeMonthly = 0

    const spec = JOB_CAT_BY_ROLE[role] ?? JOB_CAT_BY_ROLE.office
    const candidates = workBuildings.filter((b) => spec.cats.includes(b.category))
    const employer = candidates.length > 0 ? nearestOf(candidates, person.x, person.z) : null

    if (student && !retired) {
      occupation = 'Student'
      incomeMonthly = rng.int(2, 6) * 200 // allowance / part-time
      if (employer && (employer.category === 'School' || employer.category === 'University Building') && rng.chance(0.8)) {
        workplace = {
          buildingId: employer.id, x: employer.x, z: employer.z, districtId: employer.districtId,
          jobTitle: 'Student', monthlyIncome: incomeMonthly,
        }
      }
    } else if (retired) {
      occupation = 'Retired'
      incomeMonthly = rng.int(900, 1800)
    } else if (age < 16) {
      occupation = 'Minor'
      incomeMonthly = 0
    } else if (!employer || rng.chance(0.07)) {
      unemployed = true
      occupation = 'Unemployed'
      incomeMonthly = rng.int(0, 300) // odd jobs / support
    } else {
      const title = rng.pick(spec.titles)
      const band =
        title.includes('Doctor') ? [4200, 7200] :
        title.includes('Manager') || title.includes('Engineer') || title.includes('Trader') ? [3000, 6000] :
        title.includes('Analyst') || title.includes('Consultant') || title.includes('Teacher') ? [2200, 4200] :
        title.includes('Driver') || title.includes('Operator') || title.includes('Cashier') ? [1400, 2600] :
        [1600, 3400]
      incomeMonthly = rng.int(band[0], band[1])
      occupation = title
      workplace = {
        buildingId: employer.id, x: employer.x, z: employer.z, districtId: employer.districtId,
        jobTitle: title, monthlyIncome: incomeMonthly,
      }
    }

    // schedule — variation incl. night shifts
    const nightShift = !!workplace && (role === 'construction' || role === 'medical' || role === 'security') && rng.chance(0.35)
    const schedule = {
      wakeHour: nightShift ? rng.float(16.5, 18.5) : rng.float(5.5, 7.8),
      sleepHour: nightShift ? rng.float(7.5, 9.5) : rng.float(21.8, 24.2),
      workStart: workplace ? (nightShift ? rng.float(19, 21.5) : rng.float(8, 9.75)) : undefined,
      workEnd: workplace ? (nightShift ? rng.float(5, 7.5) : rng.float(16.5, 18.5)) : undefined,
      nightShift,
    }

    const edu: Education = age < 18 ? 'secondary' : rng.chance(0.34) ? 'tertiary' : rng.chance(0.85) ? 'secondary' : 'basic'
    const skills = [...SKILLS_BY_EDU[edu]]
    if (workplace) skills.push(spec.titles[0].toLowerCase())

    const balance = Math.round(incomeMonthly * rng.float(0.3, 4.5) + (unemployed ? 200 : 0))
    const obligations = workplace || student || retired ? home.monthlyRent + rng.int(60, 240) : home.monthlyRent + rng.int(30, 120)

    const r: Resident = {
      id,
      index: i,
      first,
      last,
      age,
      gender: g,
      role,
      seed: person.seed ?? rng.float(0, 6.28),
      home,
      householdId,
      workplace,
      occupation,
      student,
      retired,
      unemployed,
      incomeMonthly,
      balance,
      obligationsMonthly: obligations,
      education: edu,
      skills,
      personality: personality(rng, role),
      relationships: [],
      schedule,
      needs: baseNeeds(rng),
      activity: {
        kind: 'home-rest',
        since: 0,
        pose: 1,
        outdoor: false,
      },
      goal: null,
      position: { x: person.x, z: person.z, heading: person.rot ?? 0 },
      path: [],
      speed: rng.float(1.15, 1.65),
      onZebra: false,
      memory: [
        { t: 0, kind: 'life', text: `Settled in ${home.districtId} district` },
        ...(workplace ? [{ t: 0, kind: 'job' as const, text: `Hired as ${occupation} at ${workplace.buildingId}` }] : []),
        ...(!workplace && !student && !retired && age >= 16 ? [{ t: 0, kind: 'finance' as const, text: 'Currently seeking employment' }] : []),
      ],
      lastDecision: 0,
      lastPayHour: -1,
      urgent: false,
      mealsToday: 0,
      dayKey: '',
    }
    residents.push(r)
    households.get(householdId)!.push(id)

    // relationships: family (same household), then colleagues + friends below
  }

  // relationships pass
  const byWorkplace = new Map<string, Resident[]>()
  for (const r of residents) {
    if (!r.workplace) continue
    const arr = byWorkplace.get(r.workplace.buildingId) ?? []
    arr.push(r)
    byWorkplace.set(r.workplace.buildingId, arr)
  }
  const link = (a: Resident, b: Resident, kind: 'family' | 'friend' | 'colleague', strength: number) => {
    if (a.id === b.id) return
    if (a.relationships.some((x) => x.otherId === b.id)) return
    a.relationships.push({ otherId: b.id, kind, strength })
    b.relationships.push({ otherId: a.id, kind, strength })
  }
  for (const ids of households.values()) {
    for (let i = 1; i < ids.length; i++) {
      const a = residents.find((r) => r.id === ids[0])!
      const b = residents.find((r) => r.id === ids[i])!
      link(a, b, 'family', rng.float(55, 92))
    }
  }
  for (const group of byWorkplace.values()) {
    for (let i = 0; i < group.length; i++) {
      const others = rng.int(1, Math.min(4, Math.max(1, group.length - 1)))
      for (let k = 0; k < others; k++) {
        const j = rng.int(0, group.length - 1)
        link(group[i], group[j], 'colleague', rng.float(28, 62))
      }
    }
  }
  for (const r of residents) {
    const wantFriends = r.personality.extraversion > 0.6 ? rng.int(3, 6) : rng.int(1, 3)
    for (let k = 0; k < wantFriends; k++) {
      const other = residents[rng.int(0, residents.length - 1)]
      if (Math.abs(other.age - r.age) > 14) continue
      link(r, other, 'friend', rng.float(35, 80))
    }
  }

  // initial goals are decided by the first decision pass; mark positions on grid
  for (const r of residents) {
    const snap = grid.snapWalkable(r.position.x, r.position.z, 8)
    if (snap >= 0) {
      const c = grid.cellCenter(snap)
      // keep the spawn orientation but nudge onto walkable ground
      if (!grid.isWalkable(r.position.x, r.position.z)) {
        r.position.x = c.x
        r.position.z = c.z
      }
    }
  }

  return { residents, households }
}
