/**
 * Simulation clock — advances independently of any spectator or renderer.
 * All simulation time is UTC epoch milliseconds; the world never uses the
 * wall clock for in-world state (wall time is only for logs/snapshots).
 */

export interface ClockState {
  simTimeMs: number
  /** simulated milliseconds per real millisecond (1 = real time) */
  speed: number
  paused: boolean
}

/** Documented spectator-facing speed presets (admin may set any 0..3600). */
export const SPEED_PRESETS = [1, 2, 5, 10, 30] as const
export const MAX_SPEED = 3600

/** Fresh worlds start here: Saturday 6 April 2030, 07:30 UTC. */
export const SIM_START_MS = Date.UTC(2030, 3, 6, 7, 30, 0)

export function createClock(simTimeMs = SIM_START_MS, speed = 10): ClockState {
  return { simTimeMs, speed: clampSpeed(speed), paused: false }
}

export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 10
  return Math.max(0, Math.min(MAX_SPEED, speed))
}

/** Advance the clock by real elapsed time × speed. Returns simulated ms advanced. */
export function tickClock(clock: ClockState, realDtMs: number): number {
  if (clock.paused || clock.speed === 0) return 0
  const dt = Math.max(0, Math.min(realDtMs, 250)) // never spiral on a stalled loop
  const advanced = dt * clock.speed
  clock.simTimeMs += advanced
  return advanced
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

export interface SimDate {
  year: number
  month: number // 1..12
  day: number
  hour: number
  minute: number
  second: number
  weekday: string
  iso: string // 2030-04-06
  time: string // 07:30:00
}

export function simDate(simTimeMs: number): SimDate {
  const d = new Date(simTimeMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: DAY_NAMES[d.getUTCDay()],
    iso: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`,
  }
}

export function monthName(m: number): string {
  return MONTH_NAMES[m - 1] ?? String(m)
}

/** Coarse day/night phase used by environment + residents (refined in M5). */
export type DayPhase = 'night' | 'dawn' | 'morning' | 'noon' | 'afternoon' | 'evening' | 'dusk'

export function dayPhase(simTimeMs: number): DayPhase {
  const h = new Date(simTimeMs).getUTCHours() + new Date(simTimeMs).getUTCMinutes() / 60
  if (h < 5) return 'night'
  if (h < 7) return 'dawn'
  if (h < 11) return 'morning'
  if (h < 13) return 'noon'
  if (h < 17) return 'afternoon'
  if (h < 19.5) return 'evening'
  if (h < 21) return 'dusk'
  return 'night'
}
