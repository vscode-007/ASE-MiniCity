/** Resident simulation types — every resident is an individual entity (§3). */

export type NeedKey =
  | 'hunger' | 'thirst' | 'sleep' | 'health' | 'hygiene' | 'safety'
  | 'social' | 'recreation' | 'financial' | 'employment' | 'transportation'

export type NeedMap = Record<NeedKey, number> // 0..100 satisfaction

export type ActivityKind =
  | 'home-sleep' | 'home-rest' | 'home-chore'
  | 'commuting' | 'waiting-crossing' | 'out-and-about'
  | 'at-work' | 'at-school'
  | 'shopping' | 'dining' | 'leisure' | 'socializing'

export interface Activity {
  kind: ActivityKind
  since: number // sim ms
  /** where the activity happens (building id) */
  buildingId?: string
  /** rendered pose hint: 0 walk, 1 idle, 2 talk, 3 sit */
  pose: 0 | 1 | 2 | 3
  /** visible on the street (not inside a building) */
  outdoor: boolean
  /** ms sim time when a stay-based activity completes */
  until?: number
}

export type GoalKind =
  | 'go-home' | 'go-work' | 'go-school'
  | 'go-dine' | 'go-shop' | 'go-leisure' | 'go-park'
  | 'go-meet' | 'go-wander'

export interface Goal {
  kind: GoalKind
  buildingId?: string
  /** social target */
  withResidentId?: string
  /** deadline (sim ms) — used for punctual commutes */
  deadline?: number
}

export interface Memory {
  t: number // sim ms
  kind: 'job' | 'purchase' | 'social' | 'finance' | 'life' | 'achievement' | 'health'
  text: string
}

export interface Relationship {
  otherId: string
  kind: 'family' | 'friend' | 'colleague'
  strength: number // 0..100
}

export type Education = 'basic' | 'secondary' | 'tertiary'

export interface Personality {
  openness: number
  conscientiousness: number
  extraversion: number
  agreeableness: number
  neuroticism: number
}

export interface Schedule {
  wakeHour: number
  sleepHour: number
  workStart?: number // decimal hour
  workEnd?: number
  nightShift: boolean
}

export interface Workplace {
  buildingId: string
  x: number
  z: number
  districtId: string
  jobTitle: string
  monthlyIncome: number
}

export interface Home {
  buildingId: string
  x: number
  z: number
  districtId: string
  monthlyRent: number
}

export interface Resident {
  id: string
  index: number // slot index = CityModel.people index (renderer mapping)
  first: string
  last: string
  age: number
  gender: 'f' | 'm' | 'x'
  role: string // visual role, mirrors Person.role
  seed: number // animation seed, mirrors Person.seed

  home: Home
  householdId: string
  workplace: Workplace | null
  occupation: string
  student: boolean
  retired: boolean
  unemployed: boolean
  incomeMonthly: number // net expected monthly income (salary + allowance)
  balance: number
  obligationsMonthly: number // rent + fixed bills

  education: Education
  skills: string[]
  personality: Personality
  relationships: Relationship[]
  schedule: Schedule

  needs: NeedMap
  activity: Activity
  goal: Goal | null
  position: { x: number; z: number; heading: number }
  path: { x: number; z: number }[]
  speed: number // m/s walking pace
  onZebra: boolean

  memory: Memory[]
  lastDecision: number // sim ms
  lastPayHour: number
  urgent: boolean
  mealsToday: number
  dayKey: string // yyyy-mm-dd of last daily rollover
}

export interface Transaction {
  id: string
  simTimeMs: number
  /** empty for pure business-to-economy settlements */
  residentId: string
  buildingId: string
  /** counterparty business (§4 two-sided ledger) */
  businessId?: string
  kind: 'food' | 'retail' | 'leisure' | 'rent' | 'salary' | 'transit' | 'service' | 'settlement'
  amount: number // >0 = spend (resident side), <0 = income (resident side)
  note: string
}

export const NEED_KEYS: NeedKey[] = [
  'hunger', 'thirst', 'sleep', 'health', 'hygiene', 'safety',
  'social', 'recreation', 'financial', 'employment', 'transportation',
]
