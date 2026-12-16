// ---------------------------------------------------------------------------
// Hydrology of Meridian City — river centreline, harbour basin, channel.
// Shared by the city generator (placement rules) and the terrain renderer
// (height carving) so water and land always agree.
// ---------------------------------------------------------------------------

/** River control points: [z, x] — enters north, bulges east, sweeps south-west. */
const RIVER_CP: [number, number][] = [
  [-2000, 400],
  [-1300, 420],
  [-700, 560],
  [-100, 760],
  [400, 740],
  [900, 420],
  [1300, -150],
  [2000, -520],
]

function smooth(t: number) {
  return t * t * (3 - 2 * t)
}

/** River centreline x for a given z (single-valued, smooth). */
export function riverX(z: number): number {
  if (z <= RIVER_CP[0][0]) return RIVER_CP[0][1]
  const last = RIVER_CP[RIVER_CP.length - 1]
  if (z >= last[0]) return last[1]
  for (let i = 0; i < RIVER_CP.length - 1; i++) {
    const [z0, x0] = RIVER_CP[i]
    const [z1, x1] = RIVER_CP[i + 1]
    if (z >= z0 && z <= z1) {
      const t = smooth((z - z0) / (z1 - z0))
      return x0 + (x1 - x0) * t
    }
  }
  return last[1]
}

export function riverSlope(z: number): number {
  const e = 4
  return (riverX(z + e) - riverX(z - e)) / (2 * e)
}

export const RIVER_HALF_WIDTH = 72

/** Secondary channel linking the river to the harbour basin (north → south-east). */
export const CHANNEL: [number, number][] = [
  [593, 640],
  [720, 770],
  [860, 910],
  [960, 985],
]
export const CHANNEL_HALF_WIDTH = 34

/** Harbour basin (marina / port) in the south-east. */
export const BASIN = { x: 1085, z: 1035, rx: 250, rz: 185, rot: 0.18 }

function distToSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const vx = bx - ax
  const vz = bz - az
  const wx = px - ax
  const wz = pz - az
  const len2 = vx * vx + vz * vz
  let t = len2 > 0 ? (wx * vx + wz * vz) / len2 : 0
  t = Math.max(0, Math.min(1, t))
  const dx = px - (ax + vx * t)
  const dz = pz - (az + vz * t)
  return Math.sqrt(dx * dx + dz * dz)
}

function basinDist(x: number, z: number) {
  const c = Math.cos(-BASIN.rot)
  const s = Math.sin(-BASIN.rot)
  const dx = x - BASIN.x
  const dz = z - BASIN.z
  const lx = dx * c - dz * s
  const lz = dx * s + dz * c
  const q = Math.sqrt((lx / BASIN.rx) ** 2 + (lz / BASIN.rz) ** 2)
  // approximate euclidean distance to ellipse boundary (negative inside)
  return (q - 1) * Math.min(BASIN.rx, BASIN.rz)
}

/** Approximate distance from (x,z) to the nearest water edge (negative = in water). */
export function waterDistance(x: number, z: number): number {
  // river: distance to centreline adjusted for slope
  const dx = x - riverX(z)
  const slope = riverSlope(z)
  const dRiver = Math.abs(dx) / Math.sqrt(1 + slope * slope) - RIVER_HALF_WIDTH

  let dChan = Infinity
  for (let i = 0; i < CHANNEL.length - 1; i++) {
    const a = CHANNEL[i]
    const b = CHANNEL[i + 1]
    dChan = Math.min(dChan, distToSeg(x, z, a[0], a[1], b[0], b[1]) - CHANNEL_HALF_WIDTH)
  }

  const dBasin = basinDist(x, z)
  return Math.min(dRiver, dChan, dBasin)
}

export function isWater(x: number, z: number, margin = 0): boolean {
  return waterDistance(x, z) < margin
}

/** Distance to channel / harbour only (excludes the main river). */
export function otherWaterDistance(x: number, z: number): number {
  let dChan = Infinity
  for (let i = 0; i < CHANNEL.length - 1; i++) {
    const a = CHANNEL[i]
    const b = CHANNEL[i + 1]
    dChan = Math.min(dChan, distToSeg(x, z, a[0], a[1], b[0], b[1]) - CHANNEL_HALF_WIDTH)
  }
  return Math.min(dChan, basinDist(x, z))
}

/** Signed distance to the harbour ellipse only (for quay roads). */
export function basinEdgeDist(x: number, z: number): number {
  return basinDist(x, z)
}

// ---------------------------------------------------------------------------
// Terrain height
// ---------------------------------------------------------------------------

function hash2(x: number, y: number): number {
  let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return h - Math.floor(h)
}

function valueNoise(x: number, y: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = smooth(xf)
  const v = smooth(yf)
  const a = hash2(xi, yi)
  const b = hash2(xi + 1, yi)
  const c = hash2(xi, yi + 1)
  const d = hash2(xi + 1, yi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}

export function fbm(x: number, y: number): number {
  let v = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < 4; i++) {
    v += amp * valueNoise(x * freq, y * freq)
    freq *= 2.03
    amp *= 0.5
  }
  return v
}

const CORE = 1460 // flat urban core half-extent

/**
 * Terrain elevation. Flat inside the developed core, rolling hills outside,
 * carved down beneath water bodies.
 */
export function terrainHeight(x: number, z: number): number {
  // rolling countryside outside the core
  const edge = Math.max(Math.abs(x), Math.abs(z))
  let h = 0
  if (edge > CORE) {
    const t = Math.min(1, (edge - CORE) / 1400)
    const hills = fbm(x * 0.0012 + 40, z * 0.0012 + 17)
    h = t * t * (hills * 34 - 4)
    // gentle rise far away so the horizon reads as landscape
    const far = Math.max(0, edge - 3400)
    h += far * 0.012
  } else {
    // very slight undulation inside the city (keeps ground from looking dead flat)
    h = fbm(x * 0.004, z * 0.004) * 0.1 - 0.14
  }

  // coastline: the countryside drops into the open sea beyond ~4.5 km
  const edgeMax = Math.max(Math.abs(x), Math.abs(z))
  if (edgeMax > 4350) {
    const ct = Math.min(1, (edgeMax - 4350) / 700)
    h = Math.min(h, 6 - ct * 26)
  }

  // carve water — shoreline sits exactly at the feature edge (waterDistance = 0)
  const wd = waterDistance(x, z)
  if (wd < 16) {
    const carve = wd >= 0 ? -1.62 * (1 - wd / 16) : Math.max(-7.6, -1.62 + wd * 0.1)
    h = Math.min(h, carve)
  }
  return h
}
