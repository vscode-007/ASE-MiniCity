/**
 * Simulation client — polls the autonomous simulation server and exposes the
 * latest world state to the 3D app. The renderer only ever READS this state;
 * it never owns or advances the simulation (Phase 2 §2).
 *
 * All getters are non-reactive (safe to call inside useFrame). React UI that
 * needs re-rendering can subscribe to the tiny event/callback hooks below.
 */

export interface SimWorldClock {
  simTimeMs: number
  speed: number
  phase: string
  date: { iso: string; time: string; weekday: string; hour: number; minute: number }
  weather?: { condition: string; intensity: number }
}

interface SimState {
  connected: boolean
  lastOkAt: number
  clock: SimWorldClock | null
  /** 6 floats per resident: x, z, heading, pose, visible, onCrossing */
  positions: Float32Array
  posCount: number
  posAt: number
  posRev: number
  events: { id: string; seq: number; category: string; type: string; description: string; severity: number; simTimeMs: number; location: { district?: string; x?: number; z?: number } | null }[]
  maxEventSeq: number
  population: Record<string, unknown> | null
}

const state: SimState = {
  connected: false,
  lastOkAt: 0,
  clock: null,
  positions: new Float32Array(0),
  posCount: 0,
  posAt: 0,
  posRev: 0,
  events: [],
  maxEventSeq: 0,
  population: null,
}

const listeners = new Set<() => void>()

/** subscribe to any sim-state change (events feed, connection, clock) */
export function onSimUpdate(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function notify(): void {
  for (const fn of listeners) {
    try {
      fn()
    } catch {
      /* listener errors must never break polling */
    }
  }
}

export function getSimState(): Readonly<SimState> {
  return state
}

/** latest clock — null until the first successful poll */
export function getSimClock(): SimWorldClock | null {
  return state.clock
}

/** positions buffer (6 floats/resident) or null when disconnected */
export function getSimPositions(): Float32Array | null {
  return state.connected && state.posCount > 0 ? state.positions : null
}

async function pollPositions(): Promise<void> {
  try {
    const res = await fetch('/api/residents/positions')
    if (!res.ok) return
    const data = (await res.json()) as { t: number; speed: number; n: number; p: number[] }
    if (data.n > 0 && data.p.length === data.n * 6) {
      const next = state.positions.length === data.p.length ? state.positions : new Float32Array(data.p.length)
      next.set(data.p)
      state.positions = next
      state.posCount = data.n
      state.posAt = performance.now()
      state.posRev += 1
      if (state.clock) {
        state.clock.simTimeMs = data.t
        state.clock.speed = data.speed
      }
    }
  } catch {
    /* server unreachable — keep last positions */
  }
}

async function pollClock(): Promise<void> {
  try {
    const res = await fetch('/api/health')
    if (!res.ok) throw new Error(String(res.status))
    const h = (await res.json()) as {
      ok: boolean
      simTimeMs: number
      speed: number
      phase: string
      date: SimWorldClock['date']
    }
    const wasDown = !state.connected
    state.connected = true
    state.lastOkAt = performance.now()
    state.clock = {
      simTimeMs: h.simTimeMs,
      speed: h.speed,
      phase: h.phase,
      date: h.date,
    }
    if (wasDown) notify()
  } catch {
    if (state.connected) {
      state.connected = false
      notify()
    }
  }
}

async function pollEvents(): Promise<void> {
  try {
    const res = await fetch(`/api/events?after=${state.maxEventSeq}&limit=40`)
    if (!res.ok) return
    const data = (await res.json()) as { events: SimState['events']; maxSeq: number }
    if (data.events.length > 0) {
      state.events = [...state.events, ...data.events].slice(-200)
      notify()
    }
    if (data.maxSeq > state.maxEventSeq) state.maxEventSeq = data.maxSeq
  } catch {
    /* ignore */
  }
}

async function pollPopulation(): Promise<void> {
  try {
    const res = await fetch('/api/population')
    if (!res.ok) return
    state.population = (await res.json()) as Record<string, unknown>
    notify()
  } catch {
    /* ignore */
  }
}

let started = false
let timers: ReturnType<typeof setInterval>[] = []

/** start polling (idempotent) — call once when the app mounts */
export function startSimClient(): void {
  // verification hook — re-asserted on every call because StrictMode/dev
  // effects may replace window.__mc after the first invocation
  const w = window as unknown as { __mc?: Record<string, unknown> }
  w.__mc = w.__mc ?? {}
  w.__mc.simState = () => ({
    connected: state.connected,
    posCount: state.posCount,
    posRev: state.posRev,
    clock: state.clock,
    events: state.events.length,
  })
  if (started) return
  started = true
  void pollClock()
  void pollPositions()
  timers = [
    setInterval(() => void pollClock(), 2000),
    setInterval(() => void pollPositions(), 900),
    setInterval(() => void pollEvents(), 4000),
    setInterval(() => void pollPopulation(), 10000),
  ]
}

export function stopSimClient(): void {
  for (const t of timers) clearInterval(t)
  timers = []
  started = false
}


