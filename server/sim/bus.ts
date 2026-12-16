/** Structured world-event bus. Every significant event flows through here. */

export type EventCategory =
  | 'system'
  | 'economic'
  | 'social'
  | 'transport'
  | 'government'
  | 'environment'
  | 'health'
  | 'resident'

export type EventSeverity = 0 | 1 | 2 | 3 // info | notable | serious | critical

export interface SimEvent {
  id: string
  seq: number
  category: EventCategory
  type: string
  description: string
  severity: EventSeverity
  simTimeMs: number
  location: { district?: string; x?: number; z?: number } | null
  entities: { kind: string; id: string }[]
  conditions: string | null
  status: 'open' | 'resolved'
}

export interface SimEventInput {
  category: EventCategory
  type: string
  description: string
  severity?: EventSeverity
  location?: SimEvent['location']
  entities?: { kind: string; id: string }[]
  conditions?: string
}

export type EventListener = (ev: SimEvent) => void

export class EventBus {
  private seq: number
  private listeners: EventListener[] = []
  private recent: SimEvent[] = []

  constructor(initialSeq = 0) {
    this.seq = initialSeq
  }

  get nextSeq(): number {
    return this.seq
  }

  setSeq(seq: number): void {
    this.seq = Math.max(this.seq, seq)
  }

  on(listener: EventListener): void {
    this.listeners.push(listener)
  }

  emit(input: SimEventInput, simTimeMs: number): SimEvent {
    this.seq += 1
    const ev: SimEvent = {
      id: `evt-${String(this.seq).padStart(8, '0')}`,
      seq: this.seq,
      category: input.category,
      type: input.type,
      description: input.description,
      severity: input.severity ?? 0,
      simTimeMs,
      location: input.location ?? null,
      entities: input.entities ?? [],
      conditions: input.conditions ?? null,
      status: 'open',
    }
    this.recent.push(ev)
    if (this.recent.length > 500) this.recent.splice(0, this.recent.length - 500)
    for (const l of this.listeners) {
      try {
        l(ev)
      } catch (err) {
        console.error('[bus] listener failed:', err)
      }
    }
    return ev
  }

  tail(limit = 50): SimEvent[] {
    return this.recent.slice(-limit)
  }
}
