/**
 * Time milestone system — emits a world event at every simulated hour and
 * day-phase transition. It is the heartbeat that proves the clock drives the
 * world, and it seeds the world event feed from real clock state (no fakes).
 */
import type { SimSystem } from '../scheduler'
import { dayPhase, simDate, monthName, type DayPhase } from '../clock'

const PHASE_GREETING: Record<DayPhase, string> = {
  night: 'the city settles into night',
  dawn: 'dawn breaks over the metro',
  morning: 'morning begins',
  noon: 'midday arrives',
  afternoon: 'the afternoon wears on',
  evening: 'evening falls',
  dusk: 'dusk approaches',
}

export const timeMarksSystem: SimSystem = {
  name: 'timeMarks',
  tier: 'stats',
  periodMs: 60_000, // evaluate every simulated minute
  run({ world, bus }) {
    const t = world.data.clock.simTimeMs
    const d = simDate(t)
    const phase = dayPhase(t)

    // once per simulated hour
    if (d.minute === 0 && !alreadyMarked(world, 'hour', d.iso, d.hour)) {
      mark(world, 'hour', d.iso, d.hour)
      bus.emit(
        {
          category: 'system',
          type: 'hour',
          description: `${d.weekday} ${d.day} ${monthName(d.month)} ${d.year}, ${String(d.hour).padStart(2, '0')}:00 — ${PHASE_GREETING[phase]}`,
          severity: 0,
        },
        t,
      )
    }

    // on each day/night phase change
    const phaseKey = `phase:${phase}`
    if (!alreadyMarked(world, 'phase', phaseKey, 0)) {
      mark(world, 'phase', phaseKey, 0)
      if (phase !== 'night' || d.hour === 0) {
        bus.emit(
          {
            category: 'environment',
            type: 'day-phase',
            description: `Day/night phase is now ${phase} in the simulation`,
            severity: 0,
          },
          t,
        )
      }
    }
  },
}

/** serializable per-world marker list (survives JSON snapshots) */
interface MarkBag {
  __marks?: string[]
}
function alreadyMarked(world: { data: unknown }, kind: string, a: string, b: number): boolean {
  const bag = world.data as MarkBag
  if (!bag.__marks) bag.__marks = []
  return bag.__marks.includes(`${kind}|${a}|${b}`)
}
function mark(world: { data: unknown }, kind: string, a: string, b: number): void {
  const bag = world.data as MarkBag
  if (!bag.__marks) bag.__marks = []
  bag.__marks.push(`${kind}|${a}|${b}`)
  if (bag.__marks.length > 1000) bag.__marks.splice(0, bag.__marks.length - 500)
}
