/**
 * Pedestrian navigation — a walkable raster over the city plus A*.
 * Sidewalks only: road bands (outside the carriageway), building doors,
 * parks. Junction interiors are blocked except on zebra crossings, so
 * residents can only cross roads where crossings exist (§4/§1).
 */
import type { CityModel, Building } from '../../../src/data/types'
import { waterDistance } from '../../../src/data/hydro'

const MIN = -1620
const MAX = 1620
const CELL = 10
const N = Math.round((MAX - MIN) / CELL) // cells per side

export interface Door {
  buildingId: string
  x: number
  z: number
}

export class PedGrid {
  readonly walk: Uint8Array // 1 = walkable
  readonly roadBand: Uint8Array // 1 = on a sidewalk band (or bridge)
  readonly doors: Door[] = []
  private doorAt = new Map<string, Door>()
  /** crossing rect lookup: cell index -> crossing id */
  private crossingCell = new Map<number, string>()

  constructor(private city: CityModel) {
    const n = N * N
    this.walk = new Uint8Array(n)
    this.roadBand = new Uint8Array(n)
    const idx = (cx: number, cz: number) => cz * N + cx
    const cellX = (i: number) => MIN + i * CELL + CELL / 2

    // 1. sidewalk bands along every road line
    for (const r of city.roadLines) {
      const half = r.width / 2
      const inner = half + 1.0
      const outer = half + 13
      if (r.axis === 'x') {
        const z0 = r.coord - outer
        const z1 = r.coord + outer
        const czA = Math.max(0, Math.floor((z0 - MIN) / CELL))
        const czB = Math.min(N - 1, Math.floor((z1 - MIN) / CELL))
        const cxA = Math.max(0, Math.floor((r.from - MIN) / CELL))
        const cxB = Math.min(N - 1, Math.floor((r.to - MIN) / CELL))
        for (let cz = czA; cz <= czB; cz++) {
          const z = cellX(cz)
          const d = Math.abs(z - r.coord)
          if (d < inner || d > outer) continue
          for (let cx = cxA; cx <= cxB; cx++) {
            this.roadBand[idx(cx, cz)] = 1
            this.walk[idx(cx, cz)] = 1
          }
        }
      } else {
        const x0 = r.coord - outer
        const x1 = r.coord + outer
        const cxA = Math.max(0, Math.floor((x0 - MIN) / CELL))
        const cxB = Math.min(N - 1, Math.floor((x1 - MIN) / CELL))
        const czA = Math.max(0, Math.floor((r.from - MIN) / CELL))
        const czB = Math.min(N - 1, Math.floor((r.to - MIN) / CELL))
        for (let cx = cxA; cx <= cxB; cx++) {
          const x = cellX(cx)
          const d = Math.abs(x - r.coord)
          if (d < inner || d > outer) continue
          for (let cz = czA; cz <= czB; cz++) {
            this.roadBand[idx(cx, cz)] = 1
            this.walk[idx(cx, cz)] = 1
          }
        }
      }
    }

    // 2. block junction interiors — pedestrians must use crossings
    for (const it of city.intersections) {
      const b = it.box + 1
      const cxA = Math.max(0, Math.floor((it.x - b - MIN) / CELL))
      const cxB = Math.min(N - 1, Math.floor((it.x + b - MIN) / CELL))
      const czA = Math.max(0, Math.floor((it.z - b - MIN) / CELL))
      const czB = Math.min(N - 1, Math.floor((it.z + b - MIN) / CELL))
      for (let cz = czA; cz <= czB; cz++) {
        for (let cx = cxA; cx <= cxB; cx++) {
          const i = idx(cx, cz)
          this.walk[i] = 0
          this.roadBand[i] = 0
        }
      }
    }

    // 3. open zebras back to walkable + index them
    for (const c of city.crossings) {
      const x0 = Math.min(c.x0, c.x1) - 2.5
      const x1 = Math.max(c.x0, c.x1) + 2.5
      const z0 = Math.min(c.z0, c.z1) - 2.5
      const z1 = Math.max(c.z0, c.z1) + 2.5
      const cxA = Math.max(0, Math.floor((x0 - MIN) / CELL))
      const cxB = Math.min(N - 1, Math.floor((x1 - MIN) / CELL))
      const czA = Math.max(0, Math.floor((z0 - MIN) / CELL))
      const czB = Math.min(N - 1, Math.floor((z1 - MIN) / CELL))
      for (let cz = czA; cz <= czB; cz++) {
        for (let cx = cxA; cx <= cxB; cx++) {
          const i = idx(cx, cz)
          this.walk[i] = 1
          this.roadBand[i] = 1
          this.crossingCell.set(i, c.id)
        }
      }
    }

    // 4. parks are walkable open space
    for (const p of city.parks) {
      const cxA = Math.max(0, Math.floor((p.rect.x0 - MIN) / CELL))
      const cxB = Math.min(N - 1, Math.floor((p.rect.x1 - MIN) / CELL))
      const czA = Math.max(0, Math.floor((p.rect.z0 - MIN) / CELL))
      const czB = Math.min(N - 1, Math.floor((p.rect.z1 - MIN) / CELL))
      for (let cz = czA; cz <= czB; cz++) {
        for (let cx = cxA; cx <= cxB; cx++) {
          const i = idx(cx, cz)
          if (this.walk[i] === 0 && this.roadBand[i] === 0) this.walk[i] = 1
        }
      }
    }

    // 5. buildings carve out their footprints (except door aprons)
    for (const b of city.buildings) {
      const x0 = b.x - b.w / 2 - 1.5
      const x1 = b.x + b.w / 2 + 1.5
      const z0 = b.z - b.d / 2 - 1.5
      const z1 = b.z + b.d / 2 + 1.5
      const cxA = Math.max(0, Math.floor((x0 - MIN) / CELL))
      const cxB = Math.min(N - 1, Math.floor((x1 - MIN) / CELL))
      const czA = Math.max(0, Math.floor((z0 - MIN) / CELL))
      const czB = Math.min(N - 1, Math.floor((z1 - MIN) / CELL))
      for (let cz = czA; cz <= czB; cz++) {
        for (let cx = cxA; cx <= cxB; cx++) {
          const i = idx(cx, cz)
          this.walk[i] = 0
          this.roadBand[i] = 0
        }
      }
    }

    // 6. doors: apron cells + a corridor to the nearest sidewalk
    for (const b of city.buildings) {
      const door = this.doorFor(b)
      this.doors.push(door)
      this.doorAt.set(b.id, door)
      this.paintDisc(door.x, door.z, 7, 1)
      const link = this.nearestSidewalk(door.x, door.z)
      if (link) this.paintCorridor(door.x, door.z, link.x, link.z, 5)
    }

    // 7. water: not walkable unless it's a bridge (road band already marked)
    for (let cz = 0; cz < N; cz++) {
      for (let cx = 0; cx < N; cx++) {
        const i = idx(cx, cz)
        if (this.walk[i] && !this.roadBand[i]) {
          const x = cellX(cx)
          const z = cellX(cz)
          if (waterDistance(x, z) < 10) this.walk[i] = 0
        }
      }
    }
  }

  private doorFor(b: Building): Door {
    // face the nearest road: door sits on the footprint edge toward it
    let best: { x: number; z: number; d: number } | null = null
    for (const r of this.city.roadLines) {
      if (r.axis === 'x') {
        const cx = Math.max(r.from, Math.min(r.to, b.x))
        const d = Math.hypot(b.x - cx, b.z - r.coord)
        if (d >= 160) continue
        const edgeZ = b.z + (r.coord > b.z ? b.d / 2 : -b.d / 2)
        if (!best || d < best.d) best = { x: b.x, z: edgeZ, d }
      } else {
        const cz = Math.max(r.from, Math.min(r.to, b.z))
        const d = Math.hypot(b.x - r.coord, b.z - cz)
        if (d >= 160) continue
        const edgeX = b.x + (r.coord > b.x ? b.w / 2 : -b.w / 2)
        if (!best || d < best.d) best = { x: edgeX, z: b.z, d }
      }
    }
    if (!best) return { buildingId: b.id, x: b.x, z: b.z + b.d / 2 }
    return { buildingId: b.id, x: best.x, z: best.z }
  }

  private nearestSidewalk(x: number, z: number): { x: number; z: number } | null {
    let best: { x: number; z: number; d: number } | null = null
    for (const r of this.city.roadLines) {
      const off = r.width / 2 + 5
      if (r.axis === 'x') {
        const cx = Math.max(r.from, Math.min(r.to, x))
        for (const s of [-1, 1]) {
          const cand = { x: cx, z: r.coord + s * off, d: Math.hypot(x - cx, z - (r.coord + s * off)) }
          if (!best || cand.d < best.d) best = cand
        }
      } else {
        const cz = Math.max(r.from, Math.min(r.to, z))
        for (const s of [-1, 1]) {
          const cand = { x: r.coord + s * off, z: cz, d: Math.hypot(x - (r.coord + s * off), z - cz) }
          if (!best || cand.d < best.d) best = cand
        }
      }
    }
    return best && best.d < 220 ? { x: best.x, z: best.z } : null
  }

  private paintDisc(x: number, z: number, r: number, v: number): void {
    const cxA = Math.max(0, Math.floor((x - r - MIN) / CELL))
    const cxB = Math.min(N - 1, Math.floor((x + r - MIN) / CELL))
    const czA = Math.max(0, Math.floor((z - r - MIN) / CELL))
    const czB = Math.min(N - 1, Math.floor((z + r - MIN) / CELL))
    for (let cz = czA; cz <= czB; cz++) {
      for (let cx = cxA; cx <= cxB; cx++) {
        const px = MIN + cx * CELL + CELL / 2
        const pz = MIN + cz * CELL + CELL / 2
        if (Math.hypot(px - x, pz - z) <= r) this.walk[cz * N + cx] = v
      }
    }
  }

  private paintCorridor(x0: number, z0: number, x1: number, z1: number, r: number): void {
    const steps = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 3)
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      this.paintDisc(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r, 1)
    }
  }

  cellIndex(x: number, z: number): number {
    const cx = Math.floor((x - MIN) / CELL)
    const cz = Math.floor((z - MIN) / CELL)
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) return -1
    return cz * N + cx
  }

  cellCenter(i: number): { x: number; z: number } {
    const cx = i % N
    const cz = Math.floor(i / N)
    return { x: MIN + cx * CELL + CELL / 2, z: MIN + cz * CELL + CELL / 2 }
  }

  isWalkable(x: number, z: number): boolean {
    const i = this.cellIndex(x, z)
    return i >= 0 && this.walk[i] === 1
  }

  crossingIdAt(x: number, z: number): string | null {
    const i = this.cellIndex(x, z)
    if (i < 0) return null
    return this.crossingCell.get(i) ?? null
  }

  doorForBuilding(buildingId: string): Door | null {
    return this.doorAt.get(buildingId) ?? null
  }

  /** nearest walkable cell to (x,z), spiralling out up to `maxR` cells. */
  snapWalkable(x: number, z: number, maxR = 6): number {
    const i = this.cellIndex(x, z)
    if (i >= 0 && this.walk[i]) return i
    const cx = Math.floor((x - MIN) / CELL)
    const cz = Math.floor((z - MIN) / CELL)
    for (let r = 1; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue
          const nx = cx + dx
          const nz = cz + dz
          if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue
          const j = nz * N + nx
          if (this.walk[j]) return j
        }
      }
    }
    return -1
  }

  /** A* on the walkable grid. Returns world-space waypoints (smoothed). */
  findPath(sx: number, sz: number, tx: number, tz: number): { x: number; z: number }[] {
    const start = this.snapWalkable(sx, sz)
    const goal = this.snapWalkable(tx, tz)
    if (start < 0 || goal < 0) return [] // unreachable — caller falls back safely
    if (start === goal) return [{ x: tx, z: tz }]

    const g = new Float32Array(N * N).fill(Infinity)
    const came = new Int32Array(N * N).fill(-1)
    const closed = new Uint8Array(N * N)
    const gc = this.cellCenter(goal)
    const h = (i: number) => {
      const c = this.cellCenter(i)
      return Math.hypot(c.x - gc.x, c.z - gc.z)
    }

    // binary heap of [f, cell]
    const heap: number[] = []
    const push = (f: number, i: number) => {
      heap.push(f, i)
      let c = heap.length / 2 - 1
      while (c > 0) {
        const p = (c - 1) >> 1
        if (heap[p * 2] <= heap[c * 2]) break
        for (let k = 0; k < 2; k++) {
          const t = heap[p * 2 + k]
          heap[p * 2 + k] = heap[c * 2 + k]
          heap[c * 2 + k] = t
        }
        c = p
      }
    }
    const pop = (): number => {
      const top = heap[1]
      const lastF = heap.pop()!
      const lastI = heap.pop()!
      if (heap.length > 0) {
        heap[0] = lastF
        heap[1] = lastI
        let c = 0
        for (;;) {
          const l = c * 2 + 1
          const r = l + 1
          let m = c
          if (l < heap.length / 2 && heap[l * 2] < heap[m * 2]) m = l
          if (r < heap.length / 2 && heap[r * 2] < heap[m * 2]) m = r
          if (m === c) break
          for (let k = 0; k < 2; k++) {
            const t = heap[m * 2 + k]
            heap[m * 2 + k] = heap[c * 2 + k]
            heap[c * 2 + k] = t
          }
          c = m
        }
      }
      return top
    }

    g[start] = 0
    push(h(start), start)
    let found = false
    let expansions = 0
    const MAX_EXPANSIONS = 60000
    while (heap.length > 0 && expansions < MAX_EXPANSIONS) {
      const cur = pop()
      if (closed[cur]) continue
      closed[cur] = 1
      expansions++
      if (cur === goal) {
        found = true
        break
      }
      const cc = this.cellCenter(cur)
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue
          const nx = (cur % N) + dx
          const nz = Math.floor(cur / N) + dz
          if (nx < 0 || nz < 0 || nx >= N || nz >= N) continue
          const ni = nz * N + nx
          if (!this.walk[ni] || closed[ni]) continue
          if (dx !== 0 && dz !== 0) {
            // no diagonal corner-cutting
            if (!this.walk[nz * N + (cur % N)] || !this.walk[(Math.floor(cur / N)) * N + nx]) continue
          }
          const step = dx !== 0 && dz !== 0 ? 1.4142 : 1
          const ng = g[cur] + step
          if (ng < g[ni]) {
            g[ni] = ng
            came[ni] = cur
            push(ng + h(ni) * 1.05, ni)
          }
        }
      }
    }
    if (!found) return [{ x: tx, z: tz }]

    const cells: number[] = []
    for (let i = goal; i !== -1; i = came[i]) cells.push(i)
    cells.reverse()

    // string-pull: drop waypoints whose direct segment stays walkable
    const pts = cells.map((i) => this.cellCenter(i))
    const clear = (a: { x: number; z: number }, b: { x: number; z: number }) => {
      const dist = Math.hypot(b.x - a.x, b.z - a.z)
      const steps = Math.max(2, Math.ceil(dist / 3))
      for (let s = 0; s <= steps; s++) {
        const t = s / steps
        if (!this.isWalkable(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false
      }
      return true
    }
    const out: { x: number; z: number }[] = []
    let anchor = 0
    while (anchor < pts.length - 1) {
      let far = anchor + 1
      for (let j = pts.length - 1; j > anchor + 1; j--) {
        if (clear(pts[anchor], pts[j])) {
          far = j
          break
        }
      }
      out.push(pts[far])
      anchor = far
    }
    // always finish exactly at the requested target when reachable
    if (out.length === 0 || Math.hypot(out[out.length - 1].x - tx, out[out.length - 1].z - tz) > 1.5) {
      if (this.isWalkable(tx, tz)) out.push({ x: tx, z: tz })
      else if (out.length === 0) out.push({ x: tx, z: tz })
    }
    return out
  }

  /** audit: are all residents on walkable ground and out of water? */
  audit(positions: { x: number; z: number }[]): { offGrid: number; offWalk: number; inWater: number } {
    let offGrid = 0
    let offWalk = 0
    let inWater = 0
    for (const p of positions) {
      const i = this.cellIndex(p.x, p.z)
      if (i < 0) {
        offGrid++
        continue
      }
      if (!this.walk[i]) {
        offWalk++
        if (waterDistance(p.x, p.z) < 10 && !this.roadBand[i]) inWater++
      }
    }
    return { offGrid, offWalk, inWater }
  }
}
