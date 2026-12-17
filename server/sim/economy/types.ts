/**
 * Economy types (§4) — real business entities with cash, inventory,
 * pricing, employment and lifecycle state. Sectors mirror the city's
 * ten districts (financial / commercial / industrial / healthcare /
 * education / entertainment / transport / tech / government / residential).
 */
import type { DistrictId } from '../../../src/data/types'

export type BusinessStatus = 'active' | 'struggling' | 'closed'
export type BusinessCategory = DistrictId

export interface Business {
  id: string // biz-####
  name: string
  category: BusinessCategory
  /** firm premises (empty for district landlords) */
  buildingId: string
  districtId: DistrictId
  x: number
  z: number
  /** 'firm' = employer selling goods/services; 'landlord' = housing provider */
  kind: 'firm' | 'landlord'

  employees: string[] // resident ids
  employeeCap: number

  cash: number // account balance (credits)
  inventory: number // stock units
  inventoryCap: number

  /** price multiplier around 1.0 — moved by supply & demand */
  price: number
  basePrice: number
  demandEMA: number // smoothed recent demand
  demandSince: number // raw demand since last pricing tick

  status: BusinessStatus
  revenueMonth: number
  costsMonth: number

  foundedSimMs: number
  closedSimMs?: number
  reopenCount: number
  expansions: number
  layoffs: number
}

export const SECTOR_JOB_TITLES: Record<BusinessCategory, string[]> = {
  financial: ['Analyst', 'Teller', 'Advisor', 'Accountant'],
  commercial: ['Sales Associate', 'Store Manager', 'Clerk', 'Buyer'],
  industrial: ['Operator', 'Technician', 'Foreman', 'Loader'],
  healthcare: ['Nurse', 'Technician', 'Receptionist', 'Ward Aide'],
  education: ['Teacher', 'Lab Assistant', 'Administrator', 'Counselor'],
  entertainment: ['Usher', 'Coach', 'Box Office', 'Animator'],
  transport: ['Dispatcher', 'Conductor', 'Marshal', 'Scheduler'],
  technology: ['Engineer', 'QA Tester', 'Support', 'Designer'],
  government: ['Clerk', 'Inspector', 'Officer', 'Administrator'],
  residential: ['Caretaker', 'Porter', 'Maintenance', 'Letting Agent'],
}

/** median monthly income band per sector (credits) */
export const SECTOR_INCOME: Record<BusinessCategory, [number, number]> = {
  financial: [2600, 5200],
  commercial: [1300, 2600],
  industrial: [1500, 3000],
  healthcare: [2200, 4400],
  education: [1800, 3600],
  entertainment: [1100, 2400],
  transport: [1400, 2800],
  technology: [2800, 5600],
  government: [1900, 3800],
  residential: [1200, 2400],
}
