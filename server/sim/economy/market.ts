/**
 * Market mechanics (§4.4–4.6): dynamic pricing from supply & demand,
 * inventory restock, and two-sided transaction helpers. Pure functions
 * over WorldData — no scheduling here (systems call these).
 */
import type { Business } from './types'

export function firmAt(businesses: Business[], buildingId: string): Business | undefined {
  if (!buildingId) return undefined
  for (const b of businesses) if (b.buildingId === buildingId && b.kind === 'firm') return b
  return undefined
}

export function landlordFor(businesses: Business[], districtId: string): Business | undefined {
  for (const b of businesses) if (b.kind === 'landlord' && b.districtId === districtId) return b
  return undefined
}

/** whether a venue building may serve customers (no firm, or firm not closed) */
export function venueOpen(businesses: Business[], buildingId: string): boolean {
  const b = firmAt(businesses, buildingId)
  return !b || b.status !== 'closed'
}

/** supply-demand price multiplier: scarcity and hot demand push prices up */
export function reprice(b: Business): void {
  const invRatio = b.inventoryCap > 0 ? b.inventory / b.inventoryCap : 1
  const target = 0.8 + (1 - invRatio) * 0.5 + Math.min(1.2, b.demandEMA * 0.5)
  const clamped = Math.max(0.55, Math.min(2.4, target))
  b.price = Math.round((b.price + (clamped - b.price) * 0.35) * 100) / 100
}

export interface SaleResult {
  price: number
  businessId: string
}

/**
 * Execute a customer sale at a venue: dynamic price, inventory draw,
 * business revenue credit, and an automatic restock purchase when stock
 * runs out (business pays its supplier from its own cash).
 * Returns null when the venue is closed (no firm / firm closed).
 */
export function sellAt(
  businesses: Business[],
  buildingId: string,
  baseCost: number,
  settle: (b: Business, amount: number, note: string) => void,
): SaleResult | null {
  const b = firmAt(businesses, buildingId)
  if (!b || b.status === 'closed') return null

  // automatic restock — the business buys supply when shelves are empty
  if (b.inventory <= 0) {
    const units = Math.max(4, Math.round(b.inventoryCap * 0.3))
    const cost = Math.round(units * 2.5)
    b.inventory = Math.min(b.inventoryCap, b.inventory + units)
    b.cash -= cost
    b.costsMonth += cost
    settle(b, -cost, 'restock from supplier')
  }

  const price = Math.max(1, Math.round(baseCost * b.price * 10) / 10)
  b.inventory = Math.max(0, b.inventory - 1)
  b.demandSince += 1
  b.cash += price
  b.revenueMonth += price
  return { price, businessId: b.id }
}

/** payroll draw — pays what the business can afford; returns credits paid */
export function payWageFrom(b: Business, wage: number): number {
  const affordable = Math.max(0, Math.min(wage, Math.floor(b.cash)))
  b.cash -= affordable
  b.costsMonth += affordable
  return affordable
}
