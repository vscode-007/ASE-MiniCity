/**
 * World state container — the authoritative simulation state.
 * The 3D app only reads this (via the API); it never owns it.
 * `city` (geometry) is deterministic and rebuilt on boot, NOT persisted;
 * everything else that matters is JSON-snapshotted for recovery.
 */
import type { CityModel } from '../../src/data/types'
import { createClock, type ClockState } from './clock'
import type { SimEvent } from './bus'
import type { Resident, Transaction } from './residents/types'
import type { Business } from './economy/types'

export interface WeatherState {
  condition: 'clear' | 'cloudy' | 'rain' | 'heavy-rain' | 'storm' | 'fog' | 'wind'
  intensity: number // 0..1
  windSpeed: number // m/s
  sinceSimTimeMs: number
}

export interface WorldStats {
  ticks: number
  simHoursElapsed: number
  eventsEmitted: number
}

/** Serializable world (everything except city geometry). */
export interface WorldData {
  worldId: string
  rev: number
  eventSeq: number
  clock: ClockState
  weather: WeatherState
  stats: WorldStats
  // populated by milestones:
  residents: Resident[]
  businesses: Business[]
  vehicles: unknown[]
  transactions: Transaction[]
  markets: unknown[]
}

export interface World {
  data: WorldData
  /** runtime-only, deterministic, rebuilt every boot */
  city: CityModel
  /** events emitted since boot (bounded) */
  recentEvents: SimEvent[]
}

export function createWorldData(worldId?: string): WorldData {
  return {
    worldId: worldId ?? `world-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    rev: 1,
    eventSeq: 0,
    clock: createClock(),
    weather: { condition: 'clear', intensity: 0.15, windSpeed: 3, sinceSimTimeMs: 0 },
    stats: { ticks: 0, simHoursElapsed: 0, eventsEmitted: 0 },
    residents: [],
    businesses: [],
    vehicles: [],
    transactions: [],
    markets: [],
  }
}

export function bumpRev(data: WorldData): void {
  data.rev += 1
}
