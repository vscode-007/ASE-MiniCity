/**
 * Persistence layer — SQLite via node's built-in `node:sqlite`.
 * Stores: world snapshots (recovery), append-only event history (idempotent),
 * and metadata (world id, counters). Later milestones add economy ledgers,
 * markets and portfolios as their own tables with uniqueness constraints.
 */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import type { SimEvent } from './bus'

export interface SnapshotRow {
  id: number
  createdWall: string
  simTimeMs: number
  rev: number
  payload: string
}

export class SimDb {
  private db: DatabaseSync

  constructor(file: string) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_wall TEXT NOT NULL,
        sim_time_ms INTEGER NOT NULL,
        rev INTEGER NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        sim_time_ms INTEGER NOT NULL,
        category TEXT NOT NULL,
        type TEXT NOT NULL,
        severity INTEGER NOT NULL,
        description TEXT NOT NULL,
        location TEXT,
        entities TEXT,
        conditions TEXT,
        status TEXT NOT NULL,
        created_wall TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_seq ON events(seq);
      CREATE INDEX IF NOT EXISTS idx_events_cat ON events(category, seq);
    `)
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    return row?.value ?? null
  }

  setMeta(key: string, value: string): void {
    this.db.prepare(
      'INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).run(key, value)
  }

  saveSnapshot(payload: { simTimeMs: number; rev: number; data: unknown }): void {
    this.db
      .prepare(
        'INSERT INTO snapshots(created_wall, sim_time_ms, rev, payload) VALUES(?, ?, ?, ?)',
      )
      .run(new Date().toISOString(), payload.simTimeMs, payload.rev, JSON.stringify(payload.data))
    // keep the last 30 snapshots — enough for recovery, bounded storage
    this.db.exec(
      'DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 30)',
    )
  }

  loadLatestSnapshot(): SnapshotRow | null {
    const row = this.db
      .prepare('SELECT id, created_wall, sim_time_ms, rev, payload FROM snapshots ORDER BY id DESC LIMIT 1')
      .get() as SnapshotRow | undefined
    return row ?? null
  }

  snapshotCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM snapshots').get() as { n: number }
    return Number(row.n)
  }

  /** Idempotent append — replaying the same event id is a no-op. */
  appendEvent(ev: SimEvent): boolean {
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO events(id, seq, sim_time_ms, category, type, severity, description, location, entities, conditions, status, created_wall)
         VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        ev.id,
        ev.seq,
        ev.simTimeMs,
        ev.category,
        ev.type,
        ev.severity,
        ev.description,
        ev.location ? JSON.stringify(ev.location) : null,
        JSON.stringify(ev.entities),
        ev.conditions,
        ev.status,
        new Date().toISOString(),
      )
    return Number(res.changes) > 0
  }

  listEvents(opts: { afterSeq?: number; limit?: number; category?: string } = {}): SimEvent[] {
    const limit = Math.max(1, Math.min(opts.limit ?? 50, 500))
    const after = opts.afterSeq ?? 0
    const rows = opts.category
      ? (this.db
          .prepare(
            `SELECT * FROM events WHERE seq > ? AND category = ? ORDER BY seq DESC LIMIT ?`,
          )
          .all(after, opts.category, limit) as Record<string, unknown>[])
      : (this.db
          .prepare(`SELECT * FROM events WHERE seq > ? ORDER BY seq DESC LIMIT ?`)
          .all(after, limit) as Record<string, unknown>[])
    return rows.map((r) => ({
      id: String(r.id),
      seq: Number(r.seq),
      category: r.category as SimEvent['category'],
      type: String(r.type),
      description: String(r.description),
      severity: Number(r.severity) as SimEvent['severity'],
      simTimeMs: Number(r.sim_time_ms),
      location: r.location ? (JSON.parse(String(r.location)) as SimEvent['location']) : null,
      entities: r.entities ? (JSON.parse(String(r.entities)) as SimEvent['entities']) : [],
      conditions: r.conditions ? String(r.conditions) : null,
      status: r.status as SimEvent['status'],
    }))
  }

  maxEventSeq(): number {
    const row = this.db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM events').get() as { n: number }
    return Number(row.n)
  }

  countEvents(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }
    return Number(row.n)
  }

  /** Simple key/value table probe for health checks. */
  healthy(): boolean {
    try {
      this.db.prepare('SELECT 1').get()
      return true
    } catch {
      return false
    }
  }

  close(): void {
    this.db.close()
  }
}
