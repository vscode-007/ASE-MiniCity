/**
 * Simulation scheduler — a real-time loop that drives the clock and runs
 * registered systems at their own simulated-time cadences. This loop is the
 * beating heart of the civilization: it runs whether or not any browser exists.
 */
import { tickClock } from './clock'
import type { World } from './world'
import type { EventBus } from './bus'

export type SystemTier = 'critical' | 'agent' | 'economic' | 'stats'

export interface SimContext {
  world: World
  bus: EventBus
  /** real ms since process start */
  realNow: number
  /** simulated ms advanced during this loop iteration */
  simDt: number
}

export interface SimSystem {
  name: string
  tier: SystemTier
  /** simulated ms between runs */
  periodMs: number
  run(ctx: SimContext): void
}

export interface LoopStats {
  loops: number
  lastLoopWallMs: number
  avgLoopMs: number
  systemRuns: Record<string, { runs: number; lastRunWallMs: number; avgMs: number }>
}

const MAX_SYSTEM_RUNS_PER_LOOP = 64

export class SimLoop {
  private timer: NodeJS.Timeout | null = null
  private lastWall = 0
  private startedWall = 0
  private dueAt = new Map<string, number>() // system name -> next due sim time
  private stats: LoopStats = { loops: 0, lastLoopWallMs: 0, avgLoopMs: 0, systemRuns: {} }
  private snapshotEveryRealMs: number
  private lastSnapshotWall = 0
  private onSnapshot: (() => void) | null

  constructor(
    private world: World,
    private bus: EventBus,
    private systems: SimSystem[],
    opts: { snapshotEveryRealMs?: number; onSnapshot?: () => void } = {},
  ) {
    this.snapshotEveryRealMs = opts.snapshotEveryRealMs ?? 10_000
    this.onSnapshot = opts.onSnapshot ?? null
    const simNow = world.data.clock.simTimeMs
    for (const s of systems) this.dueAt.set(s.name, simNow + s.periodMs)
  }

  start(intervalRealMs = 50): void {
    if (this.timer) return
    this.lastWall = Date.now()
    this.startedWall = this.lastWall
    this.lastSnapshotWall = this.lastWall
    this.timer = setInterval(() => this.loop(), intervalRealMs)
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  getStats(): LoopStats {
    return this.stats
  }

  /** Run one iteration manually (used by tests). */
  loop(): void {
    const wall = Date.now()
    const realDt = wall - this.lastWall
    this.lastWall = wall
    const t0 = process.hrtime.bigint()

    const simDt = tickClock(this.world.data.clock, realDt)
    this.world.data.stats.ticks += 1
    this.world.data.stats.simHoursElapsed = Math.floor(
      (this.world.data.clock.simTimeMs - Date.UTC(2030, 3, 6, 7, 30, 0)) / 3_600_000,
    )

    // run every system whose simulated-time cadence is due
    const simNow = this.world.data.clock.simTimeMs
    let runs = 0
    for (const s of this.systems) {
      let due = this.dueAt.get(s.name) ?? simNow
      let n = 0
      while (due <= simNow && n < MAX_SYSTEM_RUNS_PER_LOOP) {
        const s0 = process.hrtime.bigint()
        try {
          s.run({ world: this.world, bus: this.bus, realNow: wall, simDt })
        } catch (err) {
          console.error(`[sim] system ${s.name} failed:`, err)
        }
        const ms = Number(process.hrtime.bigint() - s0) / 1e6
        const rec = this.stats.systemRuns[s.name] ?? { runs: 0, lastRunWallMs: 0, avgMs: 0 }
        rec.runs += 1
        rec.lastRunWallMs = wall
        rec.avgMs = rec.avgMs * 0.9 + ms * 0.1
        this.stats.systemRuns[s.name] = rec
        due += s.periodMs
        n += 1
        runs += 1
      }
      if (n >= MAX_SYSTEM_RUNS_PER_LOOP) due = simNow + s.periodMs // shed load, never spiral
      this.dueAt.set(s.name, due)
    }

    const loopMs = Number(process.hrtime.bigint() - t0) / 1e6
    this.stats.loops += 1
    this.stats.lastLoopWallMs = wall
    this.stats.avgLoopMs = this.stats.avgLoopMs * 0.95 + loopMs * 0.05
    void runs

    if (wall - this.lastSnapshotWall >= this.snapshotEveryRealMs) {
      this.lastSnapshotWall = wall
      try {
        this.onSnapshot?.()
      } catch (err) {
        console.error('[sim] snapshot failed:', err)
      }
    }
  }
}
