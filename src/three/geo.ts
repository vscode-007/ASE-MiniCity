import * as THREE from 'three'

// ---------------------------------------------------------------------------
// Geometry builders — accumulate triangles into typed arrays, then produce one
// merged BufferGeometry per material group (few draw calls for the whole city).
// ---------------------------------------------------------------------------

export class MeshBuilder {
  pos: number[] = []
  nor: number[] = []
  uv: number[] = []
  col: number[] = []
  ids: number[] = []
  idx: number[] = []

  quad(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
    u1: number, v1: number,
    color: THREE.Color, id = -1,
  ) {
    const base = this.pos.length / 3
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz)
    for (let i = 0; i < 4; i++) this.nor.push(nx, ny, nz)
    this.uv.push(0, 0, u1, 0, u1, v1, 0, v1)
    for (let i = 0; i < 4; i++) this.col.push(color.r, color.g, color.b)
    for (let i = 0; i < 4; i++) this.ids.push(id)
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  /**
   * Axis-aligned box (no bottom face). Walls use tile-based UVs so facade
   * textures keep a constant window scale regardless of building size.
   */
  box(
    cx: number, cy: number, cz: number, // centre of base on ground: cy = base y
    w: number, h: number, d: number,
    color: THREE.Color, id: number,
    tileW = 16, tileH = 14.4,
    withTop = true,
    rot = 0,
  ) {
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const wx = (ox: number, oz: number) => cx + ox * cos - oz * sin
    const wz = (ox: number, oz: number) => cz + ox * sin + oz * cos
    const x0 = -w / 2
    const x1 = w / 2
    const z0 = -d / 2
    const z1 = d / 2
    const y0 = cy
    const y1 = cy + h
    const a = [wx(x1, z1), wz(x1, z1)] // +X+Z corner
    const b = [wx(x1, z0), wz(x1, z0)]
    const c = [wx(x0, z0), wz(x0, z0)]
    const e = [wx(x0, z1), wz(x0, z1)]
    const nX: [number, number] = [cos, sin]
    const nZ: [number, number] = [-sin, cos]
    // +X face
    this.quad(a[0], y0, a[1], b[0], y0, b[1], b[0], y1, b[1], a[0], y1, a[1], nX[0], 0, nX[1], d / tileW, h / tileH, color, id)
    // -X face
    this.quad(c[0], y0, c[1], e[0], y0, e[1], e[0], y1, e[1], c[0], y1, c[1], -nX[0], 0, -nX[1], d / tileW, h / tileH, color, id)
    // +Z face
    this.quad(e[0], y0, e[1], a[0], y0, a[1], a[0], y1, a[1], e[0], y1, e[1], nZ[0], 0, nZ[1], w / tileW, h / tileH, color, id)
    // -Z face
    this.quad(b[0], y0, b[1], c[0], y0, c[1], c[0], y1, c[1], b[0], y1, b[1], -nZ[0], 0, -nZ[1], w / tileW, h / tileH, color, id)
    if (withTop) {
      this.quad(e[0], y1, e[1], a[0], y1, a[1], b[0], y1, b[1], c[0], y1, c[1], 0, 1, 0, w / 4, d / 4, color, id)
    }
  }

  /** Simple 4-sided pyramid roof sitting on (cx, baseY, cz) with footprint w×d. */
  pyramid(cx: number, baseY: number, cz: number, w: number, d: number, h: number, color: THREE.Color, id: number) {
    const x0 = cx - w / 2
    const x1 = cx + w / 2
    const z0 = cz - d / 2
    const z1 = cz + d / 2
    const ax = cx
    const ay = baseY + h
    const az = cz
    const tri = (
      px: number, py: number, pz: number,
      qx: number, qy: number, qz: number,
      rx: number, ry: number, rz: number,
    ) => {
      const base = this.pos.length / 3
      this.pos.push(px, py, pz, qx, qy, qz, rx, ry, rz)
      // flat normal
      const ux = qx - px, uy = qy - py, uz = qz - pz
      const vx = rx - px, vy = ry - py, vz = rz - pz
      let nx = uy * vz - uz * vy
      let ny = uz * vx - ux * vz
      let nz = ux * vy - uy * vx
      const l = Math.hypot(nx, ny, nz) || 1
      nx /= l; ny /= l; nz /= l
      for (let i = 0; i < 3; i++) this.nor.push(nx, ny, nz)
      this.uv.push(0, 0, 1, 0, 0.5, 1)
      for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b)
      for (let i = 0; i < 3; i++) this.ids.push(id)
      this.idx.push(base, base + 1, base + 2)
    }
    tri(x0, baseY, z1, x1, baseY, z1, ax, ay, az)
    tri(x1, baseY, z0, x0, baseY, z0, ax, ay, az)
    tri(x1, baseY, z1, x1, baseY, z0, ax, ay, az)
    tri(x0, baseY, z0, x0, baseY, z1, ax, ay, az)
  }

  /** Gable roof (ridge along the longer axis). */
  gable(cx: number, baseY: number, cz: number, w: number, d: number, h: number, color: THREE.Color, id: number) {
    const alongX = w >= d
    const ridgeH = h
    if (alongX) {
      const x0 = cx - w / 2
      const x1 = cx + w / 2
      const z0 = cz - d / 2
      const z1 = cz + d / 2
      const zm = cz
      const yR = baseY + ridgeH
      this.quad(x0, baseY, z1, x1, baseY, z1, x1, yR, zm, x0, yR, zm, 0, 0.6, 0.8, w / 4, 1, color, id)
      this.quad(x1, baseY, z0, x0, baseY, z0, x0, yR, zm, x1, yR, zm, 0, 0.6, -0.8, w / 4, 1, color, id)
      // gable ends
      this.quad(x1, baseY, z1, x1, baseY, z0, x1, yR, zm, x1, yR, zm, 1, 0, 0, d / 4, 1, color, id)
      this.quad(x0, baseY, z0, x0, baseY, z1, x0, yR, zm, x0, yR, zm, -1, 0, 0, d / 4, 1, color, id)
    } else {
      const x0 = cx - w / 2
      const x1 = cx + w / 2
      const z0 = cz - d / 2
      const z1 = cz + d / 2
      const xm = cx
      const yR = baseY + ridgeH
      this.quad(x0, baseY, z1, x1, baseY, z1, xm, yR, z1, xm, yR, z1, 0, 0.6, 0.8, w / 4, 1, color, id)
      this.quad(x1, baseY, z0, x0, baseY, z0, xm, yR, z0, xm, yR, z0, 0, 0.6, -0.8, w / 4, 1, color, id)
      this.quad(x1, baseY, z1, x1, baseY, z0, xm, yR, z0, xm, yR, z1, 1, 0, 0, d / 4, 1, color, id)
      this.quad(x0, baseY, z0, x0, baseY, z1, xm, yR, z1, xm, yR, z0, -1, 0, 0, d / 4, 1, color, id)
    }
  }

  /** Directional road arrow (shaft + head) lying on the XZ plane. */
  arrowXZ(cx: number, cz: number, rot: number, len: number, color: THREE.Color, y: number, id = -1) {
    const hw = 0.35
    const headLen = Math.min(2.2, len * 0.36)
    const headW = 0.95
    const x0 = -len / 2
    const x1 = len / 2 - headLen
    const x2 = len / 2
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const tp = (lx: number, lz: number): [number, number] => [cx + lx * cos - lz * sin, cz + lx * sin + lz * cos]
    // shaft (quad)
    const a = tp(x0, -hw)
    const b = tp(x1, -hw)
    const c = tp(x1, hw)
    const d = tp(x0, hw)
    this.quad(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1], d[0], y, d[1], 0, 1, 0, 1, 1, color, id)
    // head (two triangles via degenerate-free manual push)
    const tip = tp(x2, 0)
    const bl = tp(x1 - 0.05, -headW)
    const br = tp(x1 - 0.05, headW)
    const base = this.pos.length / 3
    this.pos.push(tip[0], y, tip[1], bl[0], y, bl[1], br[0], y, br[1])
    for (let i = 0; i < 3; i++) this.nor.push(0, 1, 0)
    this.uv.push(0.5, 1, 0, 0, 1, 0)
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b)
    for (let i = 0; i < 3; i++) this.ids.push(id)
    this.idx.push(base, base + 1, base + 2)
  }

  /** Flat quad on the XZ plane (roads, decks, parks, markings). */
  planeXZ(cx: number, cz: number, w: number, d: number, y: number, color: THREE.Color, id = -1, rot = 0) {
    const hw = w / 2
    const hd = d / 2
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const pts: [number, number][] = [
      [-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd],
    ].map(([px, pz]) => [cx + px * cos - pz * sin, cz + px * sin + pz * cos])
    const base = this.pos.length / 3
    for (const [px, pz] of pts) this.pos.push(px, y, pz)
    for (let i = 0; i < 4; i++) this.nor.push(0, 1, 0)
    this.uv.push(0, 0, w / 4, 0, w / 4, d / 4, 0, d / 4)
    for (let i = 0; i < 4; i++) this.col.push(color.r, color.g, color.b)
    for (let i = 0; i < 4; i++) this.ids.push(id)
    // winding must match box() tops: front faces point +Y (seen from above)
    this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2)
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('buildingId', new THREE.Float32BufferAttribute(this.ids, 1))
    g.setIndex(this.idx)
    g.computeBoundingSphere()
    return g
  }
}

/** Ribbon (road / river / ramp strip) along a 2D polyline. */
export function ribbonGeometry(pts: [number, number][], width: number, y: number, color?: THREE.Color): THREE.BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const half = width / 2
  let dist = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let dx = next[0] - prev[0]
    let dz = next[1] - prev[1]
    const l = Math.hypot(dx, dz) || 1
    dx /= l
    dz /= l
    const nx = -dz
    const nz = dx
    if (i > 0) dist += Math.hypot(p[0] - prev[0], p[1] - prev[1])
    pos.push(p[0] + nx * half, y, p[1] + nz * half)
    pos.push(p[0] - nx * half, y, p[1] - nz * half)
    nor.push(0, 1, 0, 0, 1, 0)
    uv.push(0, dist / 8, width / 8, dist / 8)
    const cr = color ? color.r : 1
    const cg = color ? color.g : 1
    const cb = color ? color.b : 1
    col.push(cr, cg, cb, cr, cg, cb)
    if (i > 0) {
      const b = (i - 1) * 2
      idx.push(b, b + 2, b + 3, b, b + 3, b + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeBoundingSphere()
  return g
}

/** Vertical walls hanging below a ribbon (bridge sides, ramp skirts). */
export function ribbonWalls(pts: [number, number][], width: number, yTop: number, yBottom: number, color?: THREE.Color): THREE.BufferGeometry {
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const half = width / 2
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(pts.length - 1, i + 1)]
    let dx = next[0] - prev[0]
    let dz = next[1] - prev[1]
    const l = Math.hypot(dx, dz) || 1
    dx /= l
    dz /= l
    const nx = -dz
    const nz = dx
    // left wall
    pos.push(p[0] + nx * half, yTop, p[1] + nz * half, p[0] + nx * half, yBottom, p[1] + nz * half)
    nor.push(nx, 0, nz, nx, 0, nz)
    uv.push(0, 0, 1, 1)
    const cr = color ? color.r : 1
    const cg = color ? color.g : 1
    const cb = color ? color.b : 1
    col.push(cr, cg, cb, cr, cg, cb)
    // right wall
    pos.push(p[0] - nx * half, yTop, p[1] - nz * half, p[0] - nx * half, yBottom, p[1] - nz * half)
    nor.push(-nx, 0, -nz, -nx, 0, -nz)
    uv.push(0, 0, 1, 1)
    col.push(cr, cg, cb, cr, cg, cb)
    if (i > 0) {
      const b = (i - 1) * 4
      // left: b+0 top, b+1 bottom
      idx.push(b, b + 4, b + 5, b, b + 5, b + 1)
      // right: b+2 top, b+3 bottom
      idx.push(b + 2, b + 3, b + 7, b + 2, b + 7, b + 6)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeBoundingSphere()
  return g
}

// ---------------------------------------------------------------------------
// Procedural textures
// ---------------------------------------------------------------------------

/** Facade albedo: concrete base with a grid of windows. */
export function makeFacadeTexture(): THREE.CanvasTexture {
  const s = 256
  const c = document.createElement('canvas')
  c.width = s
  c.height = s
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#e6e9eb'
  ctx.fillRect(0, 0, s, s)
  // subtle panel noise
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.035})`
    ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2)
  }
  const cols = 4
  const rows = 4
  const padX = 14
  const padY = 16
  const cellW = s / cols
  const cellH = s / rows
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cellW + padX / 2
      const y = r * cellH + padY / 2
      const w = cellW - padX
      const h = cellH - padY
      // window glass
      const grad = ctx.createLinearGradient(x, y, x, y + h)
      grad.addColorStop(0, '#8fa9b8')
      grad.addColorStop(1, '#6d8b9d')
      ctx.fillStyle = grad
      ctx.fillRect(x, y, w, h)
      // frame
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'
      ctx.lineWidth = 2
      ctx.strokeRect(x, y, w, h)
      // mullion
      ctx.beginPath()
      ctx.moveTo(x + w / 2, y)
      ctx.lineTo(x + w / 2, y + h)
      ctx.strokeStyle = 'rgba(230,233,235,0.8)'
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/** Emissive mask: white window rectangles on black, for night lighting. */
export function makeWindowMaskTexture(): THREE.CanvasTexture {
  const s = 256
  const c = document.createElement('canvas')
  c.width = s
  c.height = s
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, s, s)
  const cols = 4
  const rows = 4
  const padX = 14
  const padY = 16
  const cellW = s / cols
  const cellH = s / rows
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cellW + padX / 2
      const y = r * cellH + padY / 2
      const w = cellW - padX
      const h = cellH - padY
      if (Math.random() < 0.42) continue // some windows stay dark
      const warm = Math.random()
      ctx.fillStyle = warm < 0.7 ? '#ffd9a0' : warm < 0.9 ? '#cfe6ff' : '#fff3d6'
      ctx.fillRect(x, y, w, h)
      // a few partially lit
      if (Math.random() < 0.3) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)'
        ctx.fillRect(x, y + h * 0.55, w, h * 0.45)
      }
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  return tex
}
