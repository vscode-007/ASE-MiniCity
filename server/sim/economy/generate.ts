/**
 * Business generation (§4.1): every operational non-home building becomes
 * a firm in its district's sector; each district gets a landlord that
 * collects residential rent. Employment is linked from residents'
 * workplaces (M2 already assigned them).
 */
import type { CityModel, Building } from '../../../src/data/types'
import type { Resident } from '../residents/types'
import { Rng } from '../../../src/data/rng'
import type { Business, BusinessCategory } from './types'
import { businessName } from './names'
import { SECTOR_INCOME } from './types'

const HOME_CATS = new Set(['Residential House', 'Apartment Block'])

export function generateBusinesses(city: CityModel, residents: Resident[], rng: Rng): Business[] {
  const out: Business[] = []
  let seq = 0

  const firmsByBuilding = new Map<string, Business>()

  for (const b of city.buildings as Building[]) {
    if (HOME_CATS.has(b.category)) continue
    const category = b.districtId as BusinessCategory
    seq += 1
    const biz: Business = {
      id: `biz-${String(seq).padStart(4, '0')}`,
      name: businessName(category, seq, rng),
      category,
      buildingId: b.id,
      districtId: b.districtId,
      x: b.x,
      z: b.z,
      kind: 'firm',
      employees: [],
      employeeCap: Math.max(1, Math.min(60, Math.round(b.occupancyCapacity / 6) || 1)),
      cash: Math.round(rng.float(250, 4200)),
      inventory: 0,
      inventoryCap: Math.max(8, Math.min(120, Math.round(b.occupancyCapacity / 3) || 10)),
      price: 1,
      basePrice: 1,
      demandEMA: 0,
      demandSince: 0,
      status: 'active',
      revenueMonth: 0,
      costsMonth: 0,
      foundedSimMs: 0,
      reopenCount: 0,
      expansions: 0,
      layoffs: 0,
    }
    // ~12% of firms start undercapitalised so struggle/closure can emerge
    if (rng.chance(0.12)) biz.cash = Math.round(rng.float(-160, 90))
    biz.inventory = Math.round(biz.inventoryCap * rng.float(0.55, 1))
    out.push(biz)
    firmsByBuilding.set(b.id, biz)
  }

  // district landlords (category: residential) collect rent
  for (const d of city.districts) {
    seq += 1
    out.push({
      id: `biz-${String(seq).padStart(4, '0')}`,
      name: businessName('residential', seq, rng),
      category: 'residential',
      buildingId: '',
      districtId: d.id,
      x: d.centroid[0],
      z: d.centroid[1],
      kind: 'landlord',
      employees: [],
      employeeCap: 0,
      cash: Math.round(rng.float(3000, 12000)),
      inventory: 0,
      inventoryCap: 0,
      price: 1,
      basePrice: 1,
      demandEMA: 0,
      demandSince: 0,
      status: 'active',
      revenueMonth: 0,
      costsMonth: 0,
      foundedSimMs: 0,
      reopenCount: 0,
      expansions: 0,
      layoffs: 0,
    })
  }

  // link employment: residents already carry their workplace (M2)
  for (const r of residents) {
    if (!r.workplace) continue
    const biz = firmsByBuilding.get(r.workplace.buildingId)
    if (biz) {
      biz.employees.push(r.id)
      if (biz.employees.length > biz.employeeCap) biz.employeeCap = biz.employees.length
    }
  }

  return out
}
