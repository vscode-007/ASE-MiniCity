// ---------------------------------------------------------------------------
// Meridian City — procedural city generator.
// Produces the full static CityModel consumed by every renderer, the search
// interface and the registry. Deterministic (seeded) so the city is stable.
// ---------------------------------------------------------------------------

import { Rng } from './rng'
import { DISTRICTS } from './districts'
import { riverX, waterDistance, otherWaterDistance, isWater, BASIN, CHANNEL, fbm } from './hydro'
import type {
  Boat,
  Building,
  BuildingCategory,
  CityModel,
  Crossing,
  District,
  DistrictId,
  Intersection,
  IntersectionArm,
  Landmark,
  Park,
  ParkingSpace,
  Person,
  Polyline,
  Rect,
  RegistryGroup,
  RoadLine,
  RoadRect,
  SearchItem,
  Street,
  Streetlight,
  Vehicle,
} from './types'

// ---- grid layout ----------------------------------------------------------
const SPACING = 72
const GRID_N = 19 // lines at -1368 .. 1368 step 72
const MAJOR_EVERY = 5 // every 360 units (majors at -1080 … 1080)

const gridPos: number[] = []
for (let i = -GRID_N; i <= GRID_N; i++) gridPos.push(i * SPACING)
const isMajor = (v: number) => Math.round(v / SPACING) % MAJOR_EVERY === 0

const BRIDGE_Z = new Set([-1080, -360, 360, 1080]) // E-W roads that bridge the river
const BANK_OFFSET = 92 // riverside boulevard offset from centreline
const HIGHWAY_NS_X = 140
const HIGHWAY_EW_Z = 880

const NS_STREET_NAMES = ['Meridian Boulevard', 'Beacon Avenue', 'Concord Way', 'Union Boulevard', 'Harbor Avenue', 'Crestview Drive', 'Tidewater Avenue']
const EW_STREET_NAMES = ['Northgate Street', 'Aurora Avenue', 'Sterling Street', 'Market Street', 'Zephyr Avenue', 'Ridgeway Street', 'Southbank Road']

const NAME_PREFIX = ['Meridian', 'Aurora', 'Concord', 'Harborline', 'Vertex', 'Cascade', 'Sterling', 'Ironwood', 'Lumen', 'Northgate', 'Beacon', 'Crestview', 'Kingsley', 'Marlowe', 'Sable', 'Halcyon', 'Zephyr', 'Pinnacle', 'Ridgeway', 'Solace', 'Tidewater', 'Union', 'Vantage', 'Westgate', 'Atlas', 'Bridgeport', 'Copperleaf', 'Dunbar', 'Elmridge', 'Fairmount']

// ---- helpers ---------------------------------------------------------------

function inRect(r: Rect, x: number, z: number, pad = 0) {
  return x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad
}

function rectOverlap(a: Rect, b: Rect) {
  return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0
}

/** Contiguous "open land" runs along a line, splitting around water. */
function openRuns(
  axis: 'x' | 'z',
  fixed: number,
  from: number,
  to: number,
  blocked: (v: number) => boolean,
  step = 6,
): [number, number][] {
  const runs: [number, number][] = []
  let start: number | null = null
  for (let v = from; v <= to + step; v += step) {
    const b = v <= to && blocked(v)
    if (!b && start === null) start = v
    if (b && start !== null) {
      if (v - start >= 24) runs.push([start, v - step])
      start = null
    }
  }
  if (start !== null && to - start >= 24) runs.push([start, to])
  void axis
  void fixed
  return runs
}

export function buildCityModel(): CityModel {
  const rng = new Rng(20261215)
  const districts: District[] = DISTRICTS.map((d) => ({ ...d }))
  const byId = new Map(districts.map((d) => [d.id, d]))

  const roads: RoadRect[] = []
  const roadLines: RoadLine[] = []
  const streets: Street[] = []
  const water: Polyline[] = []
  const basins = [{ x: BASIN.x, z: BASIN.z, rx: BASIN.rx, rz: BASIN.rz, rot: BASIN.rot }]
  const parks: Park[] = []
  const trees: CityModel['trees'] = []
  const vehicles: Vehicle[] = []
  const boats: Boat[] = []
  const streetlights: Streetlight[] = []
  const people: Person[] = []
  const landmarks: Landmark[] = []
  const highways: CityModel['highways'] = []
  const ramps: Polyline[] = []
  const bridges: CityModel['bridges'] = []

  // ---- water polylines -----------------------------------------------------
  const riverPts: [number, number][] = []
  for (let z = -2000; z <= 2000; z += 24) riverPts.push([riverX(z), z])
  water.push({ pts: riverPts, width: 144 })
  water.push({ pts: CHANNEL.map((p) => [p[0], p[1]] as [number, number]), width: 68 })

  // ---- district helpers ----------------------------------------------------
  const districtAt = (x: number, z: number): District | null => {
    for (const d of districts) if (inRect(d.rect, x, z)) return d
    return null
  }

  // ---- exclusion zones -----------------------------------------------------
  const exclusions: { test: (x: number, z: number) => boolean }[] = []
  // stadium
  exclusions.push({
    test: (x, z) => {
      const dx = (x - 60) / 170
      const dz = (z - 520) / 135
      return dx * dx + dz * dz < 1
    },
  })
  const exRects: Rect[] = [
    { x0: -460, z0: 1070, x1: -180, z1: 1250 }, // central station
    { x0: -740, z0: 1246, x1: 360, z1: 1310 }, // rail yard
    { x0: -240, z0: -1210, x1: 200, z1: -1010 }, // civic campus
    { x0: 1005, z0: -85, x1: 1205, z1: 85 }, // hospital
    { x0: -1060, z0: 580, x1: -680, z1: 940 }, // university
    { x0: 1160, z0: 540, x1: 1330, z1: 740 }, // power plant
    { x0: 940, z0: 780, x1: 1280, z1: 890 }, // port quay / cranes
  ]
  exclusions.push({ test: (x, z) => exRects.some((r) => inRect(r, x, z)) })
  // highway corridors
  exclusions.push({ test: (x) => Math.abs(x - HIGHWAY_NS_X) < 40 })
  exclusions.push({ test: (_x, z) => Math.abs(z - HIGHWAY_EW_Z) < 40 })
  // cloverleaf loops
  const loopCenters: [number, number][] = [
    [HIGHWAY_NS_X - 110, HIGHWAY_EW_Z - 110],
    [HIGHWAY_NS_X + 110, HIGHWAY_EW_Z - 110],
    [HIGHWAY_NS_X - 110, HIGHWAY_EW_Z + 110],
    [HIGHWAY_NS_X + 110, HIGHWAY_EW_Z + 110],
  ]
  exclusions.push({
    test: (x, z) =>
      loopCenters.some(([cx, cz]) => {
        const d = Math.hypot(x - cx, z - cz)
        return d > 95 && d < 125
      }),
  })
  const roundabout = { x: -360, z: 360, r: 55 }
  exclusions.push({ test: (x, z) => Math.hypot(x - roundabout.x, z - roundabout.z) < roundabout.r })

  const isExcluded = (x: number, z: number) => exclusions.some((e) => e.test(x, z))

  // ---- parks ---------------------------------------------------------------
  const addPark = (id: string, x0: number, z0: number, x1: number, z1: number, name: string, kind: Park['kind'] = 'park') => {
    // skip if any corner is in water
    const corners: [number, number][] = [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]
    if (corners.some(([x, z]) => waterDistance(x, z) < 6)) return
    parks.push({ id, rect: { x0, z0, x1, z1 }, name, kind })
  }
  addPark('park-civic', -150, -1230, 130, -970, 'Civic Lawn', 'green')
  addPark('park-north', -1160, -1250, -720, -970, 'Northgate Park')
  addPark('park-west', -1250, -400, -970, -140, 'Westgate Green')
  addPark('park-commons', -170, -340, 150, -100, 'Financial Commons')
  addPark('park-quad', -1010, 630, -750, 880, 'University Quad', 'green')
  addPark('park-stadium', -140, 350, 260, 670, 'Stadium Grounds', 'green')
  addPark('park-south', -330, 690, -20, 840, 'South Commons')
  addPark('park-tech', 890, -1170, 1200, -910, 'Tech Green')
  addPark('park-health', 910, -180, 1190, 80, 'Healing Gardens')
  addPark('park-eastbelt', 880, 400, 1010, 550, 'East Green Belt')
  addPark('park-harborview', 870, 690, 1010, 830, 'Harborview Park')
  addPark('park-plaza', -580, 950, -380, 1110, 'Transit Plaza', 'plaza')
  // riverfront promenades (stepped rects hugging the banks)
  for (let z = -1260; z <= -100; z += 60) {
    const fx = riverX(z)
    addPark(`park-rf-w${z}`, fx - 155, z - 30, fx - 104, z + 30, 'Riverfront Promenade')
  }
  for (let z = -1260; z <= 300; z += 60) {
    const fx = riverX(z)
    addPark(`park-rf-e${z}`, fx + 104, z - 30, fx + 155, z + 30, 'Eastbank Walk')
  }

  const parkAt = (x: number, z: number) => parks.find((p) => inRect(p.rect, x, z))

  // ---- road network --------------------------------------------------------
  const blockedNS = (c: number, v: number) => {
    // v = z — stop at the river corridor (ends on the riverside boulevard)
    if (Math.abs(c - riverX(v)) < 106) return true
    if (otherWaterDistance(c, v) < 46) return true
    return false
  }
  const blockedEW = (c: number, v: number) => {
    // v = x, c = z — designated bridge roads run continuously
    if (BRIDGE_Z.has(c)) return false
    if (Math.abs(v - riverX(c)) < 106) return true
    if (otherWaterDistance(v, c) < 46) return true
    return false
  }

  const addRoadRun = (axis: 'x' | 'z', coord: number, a: number, b: number, major: boolean) => {
    if (b - a < 20) return
    const half = major ? 16 : 7
    const w = axis === 'x' ? b - a : half * 2
    const d = axis === 'x' ? half * 2 : b - a
    const x = axis === 'x' ? (a + b) / 2 : coord
    const z = axis === 'x' ? coord : (a + b) / 2
    roads.push({ x, z, w, d, y: 0.15, kind: major ? 'avenue' : 'street', axis })
    roadLines.push({
      axis,
      coord,
      from: a,
      to: b,
      lanes: major ? 3 : 2,
      major,
      id: `rd-${roadLines.length}`,
      category: major ? 'avenue' : 'street',
      width: half * 2,
      speedLimit: major ? 60 : 40,
      oneWay: false,
      signalRefs: [],
      parkingSide: 0,
      crossings: [],
    })
    // sidewalks
    const sw = 4
    if (axis === 'x') {
      roads.push({ x, z: coord - half - sw / 2, w, d: sw, y: 0.3, kind: 'plaza', axis })
      roads.push({ x, z: coord + half + sw / 2, w, d: sw, y: 0.3, kind: 'plaza', axis })
    } else {
      roads.push({ x: coord - half - sw / 2, z, w: sw, d, y: 0.3, kind: 'plaza', axis })
      roads.push({ x: coord + half + sw / 2, z, w: sw, d, y: 0.3, kind: 'plaza', axis })
    }
    // green median on avenues
    if (major) {
      if (axis === 'x') roads.push({ x, z: coord, w, d: 3.4, y: 0.34, kind: 'median', axis })
      else roads.push({ x: coord, z, w: 3.4, d, y: 0.34, kind: 'median', axis })
    }
  }

  // N-S roads
  for (const c of gridPos) {
    const major = isMajor(c)
    const runs = openRuns('z', c, -1320, 1320, (v) => blockedNS(c, v))
    for (const [a, b] of runs) addRoadRun('z', c, a, b, major)
  }
  // E-W roads
  for (const c of gridPos) {
    const major = isMajor(c)
    const runs = openRuns('x', c, -1320, 1320, (v) => blockedEW(c, v))
    for (const [a, b] of runs) addRoadRun('x', c, a, b, major)
    // bridges: for designated crossings, find the water span and build a bridge
    if (BRIDGE_Z.has(c)) {
      const span = openRuns('x', c, -1320, 1320, (v) => !isWater(v, c, 2))
      // invert: water span = complement between land runs
      for (let i = 0; i < span.length - 1; i++) {
        const w0 = span[i][1]
        const w1 = span[i + 1][0]
        if (w1 - w0 > 40) {
          bridges.push({
            x: (w0 + w1) / 2,
            z: c,
            rot: 0,
            len: w1 - w0 + 26,
            width: (major ? 32 : 14) + 8,
            kind: 'road',
          })
        }
      }
    }
  }

  // ---- clip sidewalk / median bands at crossing carriageways ---------------
  // Bands are laid along their whole run, which would pave straight across
  // every intersecting roadway (and let cars appear to drive over the
  // pavement). Subtract each crossing corridor from the bands so they stop
  // at the kerb of the road they meet.
  {
    const isBand = (r: RoadRect) => r.kind === 'plaza' || r.kind === 'median'
    const asphalts = roads.filter((r) => !isBand(r))
    const out: RoadRect[] = []
    for (const b of roads) {
      if (!isBand(b)) {
        out.push(b)
        continue
      }
      const alongX = b.w >= b.d // long axis of the band
      const lo = alongX ? b.x - b.w / 2 : b.z - b.d / 2
      const hi = alongX ? b.x + b.w / 2 : b.z + b.d / 2
      const shortC = alongX ? b.z : b.x
      const shortHalf = alongX ? b.d / 2 : b.w / 2
      const cuts: [number, number][] = []
      for (const a of asphalts) {
        if (a.axis && b.axis && a.axis === b.axis) continue // parallel carriageway never crosses its own band
        const aShortC = alongX ? a.z : a.x
        const aShortHalf = alongX ? a.d / 2 : a.w / 2
        if (Math.abs(aShortC - shortC) >= aShortHalf + shortHalf) continue // no overlap across
        const aLo = alongX ? a.x - a.w / 2 : a.z - a.d / 2
        const aHi = alongX ? a.x + a.w / 2 : a.z + a.d / 2
        const cLo = Math.max(lo, aLo)
        const cHi = Math.min(hi, aHi)
        if (cHi > cLo + 0.01) cuts.push([cLo, cHi])
      }
      if (!cuts.length) {
        out.push(b)
        continue
      }
      cuts.sort((p, q) => p[0] - q[0])
      let cursor = lo
      const emit = (p0: number, p1: number) => {
        if (p1 - p0 < 2) return
        const c = (p0 + p1) / 2
        out.push(alongX ? { ...b, x: c, w: p1 - p0 } : { ...b, z: c, d: p1 - p0 })
      }
      for (const [c0, c1] of cuts) {
        if (c0 > cursor) emit(cursor, c0)
        cursor = Math.max(cursor, c1)
      }
      emit(cursor, hi)
    }
    roads.length = 0
    for (const r of out) roads.push(r)
  }

  // riverside boulevards
  const bankRoad = (side: -1 | 1): [number, number][] => {
    const pts: [number, number][] = []
    for (let z = -1320; z <= 1320; z += 20) pts.push([riverX(z) + side * BANK_OFFSET, z])
    return pts
  }
  const bankRoads: Polyline[] = [
    { pts: bankRoad(-1), width: 17 },
    { pts: bankRoad(1), width: 17 },
  ]

  // quay road around the harbour
  const quayPts: [number, number][] = []
  for (let a = 0; a < Math.PI * 2; a += 0.12) {
    const lx = Math.cos(a) * (BASIN.rx + 42)
    const lz = Math.sin(a) * (BASIN.rz + 42)
    const c = Math.cos(BASIN.rot)
    const s = Math.sin(BASIN.rot)
    quayPts.push([BASIN.x + lx * c - lz * s, BASIN.z + lx * s + lz * c])
  }
  const quayRoad: Polyline = { pts: quayPts, width: 15 }

  // ---- street name list ----------------------------------------------------
  const majorXS = gridPos.filter(isMajor)
  const majorZS = gridPos.filter(isMajor)
  majorXS.forEach((x, i) => streets.push({ id: `st-ns-${i}`, name: NS_STREET_NAMES[i % NS_STREET_NAMES.length], axis: 'z', coord: x, from: -1320, to: 1320, major: true }))
  majorZS.forEach((z, i) => streets.push({ id: `st-ew-${i}`, name: EW_STREET_NAMES[i % EW_STREET_NAMES.length], axis: 'x', coord: z, from: -1320, to: 1320, major: true }))

  // ---- landmark exclusion test --------------------------------------------
  const inLandmarkZone = (x: number, z: number) => isExcluded(x, z)

  // ---- building generation -------------------------------------------------
  const buildings: Building[] = []
  let bldgCounter = 0

  interface Profile {
    cell: number // target lot size (metres) — buildings are subdivided to this
    coverage: number
    hMin: number
    hMax: number
    glass: number
    houses?: boolean
  }
  const profiles: Record<string, Profile> = {
    financial: { cell: 20, coverage: 0.85, hMin: 40, hMax: 210, glass: 0.62 },
    commercial: { cell: 20, coverage: 0.8, hMin: 10, hMax: 78, glass: 0.35 },
    government: { cell: 40, coverage: 0.74, hMin: 12, hMax: 42, glass: 0.15 },
    healthcare: { cell: 20, coverage: 0.7, hMin: 9, hMax: 58, glass: 0.3 },
    education: { cell: 20, coverage: 0.66, hMin: 8, hMax: 38, glass: 0.2 },
    industrial: { cell: 60, coverage: 1.0, hMin: 8, hMax: 20, glass: 0.05 },
    entertainment: { cell: 20, coverage: 0.72, hMin: 8, hMax: 46, glass: 0.3 },
    transport: { cell: 40, coverage: 0.8, hMin: 8, hMax: 64, glass: 0.35 },
    technology: { cell: 20, coverage: 0.76, hMin: 14, hMax: 118, glass: 0.66 },
    residential: { cell: 12, coverage: 0.62, hMin: 4, hMax: 40, glass: 0.18 },
  }

  const usageFor = (cat: BuildingCategory): string => {
    switch (cat) {
      case 'Skyscraper': return 'Commercial Office'
      case 'Office Tower': return 'Commercial Office'
      case 'Corporate Headquarters': return 'Corporate'
      case 'Apartment Block': return 'Residential'
      case 'Residential House': return 'Residential'
      case 'Retail Store': return 'Retail'
      case 'Shopping Centre': return 'Retail'
      case 'Kiosk': return 'Retail'
      case 'Government Building': return 'Government'
      case 'Hospital': return 'Medical'
      case 'Clinic': return 'Medical'
      case 'School': return 'Education'
      case 'University Building': return 'Education'
      case 'Warehouse': return 'Logistics'
      case 'Factory': return 'Industrial'
      case 'Hotel': return 'Hospitality'
      case 'Restaurant': return 'Hospitality'
      case 'Entertainment Venue': return 'Leisure'
      case 'Stadium': return 'Leisure'
      case 'Transit Terminal': return 'Transit'
      case 'Parking Structure': return 'Parking'
      case 'Research Campus': return 'Research'
      default: return 'Mixed Use'
    }
  }

  const categoryFor = (d: District, r: () => number, h: number, wide: boolean): BuildingCategory => {
    switch (d.id) {
      case 'financial':
        return h > 120 ? 'Skyscraper' : h > 60 ? 'Office Tower' : r() < 0.3 ? 'Corporate Headquarters' : 'Office Tower'
      case 'commercial':
        return wide && h < 22 ? 'Shopping Centre' : h < 14 ? (r() < 0.35 ? 'Restaurant' : 'Retail Store') : 'Office Tower'
      case 'government':
        return r() < 0.75 ? 'Government Building' : 'Office Tower'
      case 'healthcare':
        return h > 40 ? 'Hospital' : r() < 0.4 ? 'Clinic' : 'Hospital'
      case 'education':
        return r() < 0.55 ? 'University Building' : r() < 0.8 ? 'School' : 'Office Tower'
      case 'industrial':
        return wide ? (r() < 0.6 ? 'Warehouse' : 'Factory') : r() < 0.5 ? 'Warehouse' : 'Factory'
      case 'entertainment':
        return h < 16 ? (r() < 0.5 ? 'Restaurant' : 'Entertainment Venue') : 'Entertainment Venue'
      case 'transport':
        return h > 40 ? 'Hotel' : wide ? 'Transit Terminal' : r() < 0.45 ? 'Parking Structure' : 'Hotel'
      case 'technology':
        return h > 70 ? 'Skyscraper' : wide ? 'Research Campus' : 'Office Tower'
      case 'residential':
        return h < 9 ? 'Residential House' : 'Apartment Block'
      default:
        return 'Office Tower'
    }
  }

  const nameFor = (cat: BuildingCategory, r: () => number): string => {
    const p = NAME_PREFIX[Math.floor(r() * NAME_PREFIX.length)]
    switch (cat) {
      case 'Skyscraper': return `${p} ${r() < 0.5 ? 'Tower' : 'Spire'}`
      case 'Office Tower': return `${p} ${['Tower', 'Centre', 'Plaza', 'Building', 'Square'][Math.floor(r() * 5)]}`
      case 'Corporate Headquarters': return `${p} ${['Group Headquarters', 'Global Centre', 'House'][Math.floor(r() * 3)]}`
      case 'Apartment Block': return `${p} ${['Residences', 'Court', 'Apartments', 'Lofts'][Math.floor(r() * 4)]}`
      case 'Residential House': return `${p} ${['Cottage', 'Residence', 'House'][Math.floor(r() * 3)]}`
      case 'Retail Store': return `${p} ${['Store', 'Outfitters', 'Market'][Math.floor(r() * 3)]}`
      case 'Shopping Centre': return `${p} ${['Shopping Centre', 'Galleria', 'Mercantile'][Math.floor(r() * 3)]}`
      case 'Kiosk': return `${p} Kiosk`
      case 'Government Building': return `${p} ${['Civic Hall', 'Administration Building', 'Courthouse', 'Public Office'][Math.floor(r() * 4)]}`
      case 'Hospital': return `${p} General Hospital`
      case 'Clinic': return `${p} ${['Clinic', 'Medical Centre'][Math.floor(r() * 2)]}`
      case 'School': return `${p} ${['Primary School', 'Secondary School', 'Academy'][Math.floor(r() * 3)]}`
      case 'University Building': return `${p} ${['Faculty of Science', 'Engineering Block', 'Library', 'Lecture Hall'][Math.floor(r() * 4)]}`
      case 'Warehouse': return `${p} ${['Logistics Depot', 'Warehouse', 'Distribution Centre'][Math.floor(r() * 3)]}`
      case 'Factory': return `${p} ${['Works', 'Manufacturing Plant', 'Fabrication Yard'][Math.floor(r() * 3)]}`
      case 'Hotel': return `${p} ${['Grand Hotel', 'Hotel', 'Suites'][Math.floor(r() * 3)]}`
      case 'Restaurant': return `${p} ${['Kitchen', 'Bistro', 'Dining Hall'][Math.floor(r() * 3)]}`
      case 'Entertainment Venue': return `${p} ${['Theatre', 'Cinema', 'Music Hall', 'Club'][Math.floor(r() * 4)]}`
      case 'Stadium': return `${p} Stadium`
      case 'Transit Terminal': return `${p} ${['Terminal', 'Transit Centre'][Math.floor(r() * 2)]}`
      case 'Parking Structure': return `${p} Parking Garage`
      case 'Research Campus': return `${p} ${['Innovation Campus', 'Research Park', 'Labs'][Math.floor(r() * 3)]}`
      default: return `${p} Building`
    }
  }

  const waterOk = (x0: number, z0: number, x1: number, z1: number) => {
    const pts: [number, number][] = [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [(x0 + x1) / 2, (z0 + z1) / 2]]
    return pts.every(([x, z]) => waterDistance(x, z) > 34)
  }

  const skips: Record<string, number> = { tiny: 0, water: 0, landmark: 0, park: 0, riverside: 0, district: 0, cells: 0, lots: 0, pocket: 0 }

  const tryPlaceBuilding = (
    d: District,
    cx: number,
    cz: number,
    bw: number,
    bd: number,
    profile: Profile,
    opts?: { nearAvenue?: boolean },
  ) => {
    skips.lots++
    skips[`lots-${d.id}`] = (skips[`lots-${d.id}`] ?? 0) + 1
    if (bw < 8 || bd < 8) {
      skips.tiny++
      return
    }
    const x0 = cx - bw / 2
    const x1 = cx + bw / 2
    const z0 = cz - bd / 2
    const z1 = cz + bd / 2
    if (!waterOk(x0, z0, x1, z1)) {
      skips.water++
      return
    }
    if (inLandmarkZone(cx, cz)) {
      skips.landmark++
      return
    }
    if (parkAt(cx, cz)) {
      skips.park++
      return
    }
    if (waterDistance(cx, cz) < 110) {
      skips.riverside++
      return
    }
    const dist = districtAt(cx, cz)
    if (!dist || dist.id !== d.id) {
      skips.district++
      return
    }

    const r = () => rng.float(0, 1)
    const wide = bw * bd > profile.cell * profile.cell * 0.85
    const cat = categoryFor(d, r, 0, wide) // provisional, height decided below

    // height: district profile + centrality falloff
    const dcx = (d.rect.x0 + d.rect.x1) / 2
    const dcz = (d.rect.z0 + d.rect.z1) / 2
    const dspan = Math.max(d.rect.x1 - d.rect.x0, d.rect.z1 - d.rect.z0)
    const centrality = 1 - Math.min(1, Math.hypot(cx - dcx, cz - dcz) / (dspan * 0.75))
    let h: number
    if (d.id === 'financial') {
      const coreBoost = 1 - Math.min(1, Math.hypot(cx + 20, cz + 400) / 950)
      h = (26 + 235 * Math.pow(coreBoost, 1.65)) * rng.float(0.5, 1.12)
      if (rng.chance(0.06)) h *= rng.float(1.25, 1.6)
    } else if (d.id === 'industrial') {
      h = rng.float(profile.hMin, profile.hMax) * rng.float(0.8, 1.25)
    } else {
      h = profile.hMin + (profile.hMax - profile.hMin) * Math.pow(centrality, 1.2) * rng.float(0.35, 1.15) + rng.float(0, profile.hMax * 0.25)
    }
    if (d.id === 'residential') {
      // houses in the interior, apartments along the avenues
      const nearAvenue =
        opts?.nearAvenue ??
        gridPos.some((g) => isMajor(g) && Math.min(Math.abs(cx - g), Math.abs(cz - g)) < 145)
      h = nearAvenue ? rng.float(13, 42) : rng.float(4.5, 8)
    }
    h = Math.max(profile.hMin * 0.6, Math.min(d.id === 'financial' ? 290 : profile.hMax * 1.3, h))

    const isHouse = cat === 'Residential House'
    const floors = Math.max(1, Math.round(h / (isHouse ? 3.1 : d.id === 'industrial' ? 5.5 : 3.8)))
    const area = bw * bd

    bldgCounter++
    const styleRoll = rng.float(0, 1)
    let style: Building['style'] = 'solid'
    if (isHouse) style = 'house'
    else if (d.id === 'industrial') style = styleRoll < 0.7 ? 'industrial' : 'solid'
    else if (d.id === 'residential') style = styleRoll < 0.82 ? 'solid' : 'brick'
    else if (styleRoll < profile.glass) style = h > 45 ? 'glass' : 'glassDark'
    else if (styleRoll < 0.94) style = 'solid'
    else style = 'brick'

    let roof: Building['roof'] = 'flat'
    if (isHouse) roof = rng.chance(0.8) ? 'pyramid' : 'sloped'
    else if (h > 90) roof = rng.chance(0.55) ? 'crown' : rng.chance(0.5) ? 'setback' : 'flat'
    else if (h > 40 && rng.chance(0.3)) roof = 'setback'
    else if (rng.chance(0.14)) roof = 'crown'

    const finalCat = categoryFor(d, r, h, wide)

    const b: Building = {
      id: `bldg-${String(bldgCounter).padStart(4, '0')}`,
      name: nameFor(finalCat, r),
      category: finalCat,
      districtId: d.id,
      x: cx,
      z: cz,
      w: bw,
      d: bd,
      h: Math.round(h * 10) / 10,
      floors,
      rotation: 0,
      style,
      roof,
      occupancyCapacity: Math.max(4, Math.round((area * floors) / (isHouse ? 26 : finalCat === 'Warehouse' || finalCat === 'Factory' ? 60 : 11))),
      constructionStatus: rng.chance(0.035) ? (rng.chance(0.5) ? 'Under Construction' : 'Renovating') : 'Operational',
      usage: usageFor(finalCat),
      yearBuilt: 1952 + Math.floor(rng.float(0, 73)),
    }
    buildings.push(b)
    d.buildingCount++
  }

  for (const d of districts) {
    const profile = profiles[d.id]
    // cells between grid lines that intersect this district
    for (let i = 0; i < gridPos.length - 1; i++) {
      for (let j = 0; j < gridPos.length - 1; j++) {
        const rx0 = gridPos[i]
        const rx1 = gridPos[i + 1]
        const rz0 = gridPos[j]
        const rz1 = gridPos[j + 1]
        const cell: Rect = { x0: rx0, z0: rz0, x1: rx1, z1: rz1 }
        if (!rectOverlap(cell, d.rect)) continue
        // clip to district
        const ix0 = Math.max(rx0, d.rect.x0)
        const ix1 = Math.min(rx1, d.rect.x1)
        const iz0 = Math.max(rz0, d.rect.z0)
        const iz1 = Math.min(rz1, d.rect.z1)
        // inset for roads / sidewalks / setback
        const majorX = isMajor(rx0) ? 16 : 7
        const majorZ = isMajor(rz0) ? 16 : 7
        const rightInset = isMajor(rx1) ? 16 : 7
        const bottomInset = isMajor(rz1) ? 16 : 7
        const setback = d.id === 'financial' ? 3 : d.id === 'residential' ? 5 : 4
        const ax0 = ix0 + majorX + 4 + setback
        const ax1 = ix1 - rightInset - 4 - setback
        const az0 = iz0 + majorZ + 4 + setback
        const az1 = iz1 - bottomInset - 4 - setback
        if (ax1 - ax0 < 22 || az1 - az0 < 22) continue

        // pocket park?
        skips.cells++
        skips[`cells-${d.id}`] = (skips[`cells-${d.id}`] ?? 0) + 1
        const cellCx = (ax0 + ax1) / 2
        const cellCz = (az0 + az1) / 2
        const parkChance = d.id === 'residential' ? 0.1 : d.id === 'education' || d.id === 'entertainment' ? 0.08 : 0.045
        if (
          rng.chance(parkChance) &&
          !inLandmarkZone(cellCx, cellCz) &&
          waterDistance(cellCx, cellCz) > 130 &&
          !parkAt(cellCx, cellCz)
        ) {
          skips.pocket++
          parks.push({ id: `park-cell-${i}-${j}-${d.id}`, rect: { x0: ax0, z0: az0, x1: ax1, z1: az1 }, name: `${d.name} Green`, kind: 'green' })
          continue
        }

        // subdivide into lots
        const w = ax1 - ax0
        const dd = az1 - az0
        let nW: number
        let nD: number
        let covBase = profile.coverage
        const touchesAvenue = isMajor(rx0) || isMajor(rx1) || isMajor(rz0) || isMajor(rz1)

        const inFinancialCore = d.id === 'financial' && Math.hypot(cellCx + 20, cellCz + 400) < 260
        const inTechCore = d.id === 'technology' && Math.hypot(cellCx - 1085, cellCz + 870) < 250
        if (inFinancialCore || inTechCore) {
          // downtown core: one massive tower per block
          nW = 1
          nD = 1
          covBase = Math.min(0.95, profile.coverage + 0.1)
        } else if (d.id === 'residential') {
          if (touchesAvenue) {
            // two apartment bars along the avenue, houses behind
            if (dd >= w) {
              nW = 1
              nD = 2
            } else {
              nW = 2
              nD = 1
            }
            covBase = 0.74
          } else {
            nW = Math.max(1, Math.floor(w / profile.cell))
            nD = Math.max(1, Math.floor(dd / profile.cell))
          }
        } else {
          nW = Math.max(1, Math.floor(w / profile.cell))
          nD = Math.max(1, Math.floor(dd / profile.cell))
        }
        const cw = w / nW
        const cd = dd / nD
        for (let a = 0; a < nW; a++) {
          for (let b = 0; b < nD; b++) {
            const lx = ax0 + a * cw + cw / 2
            const lz = az0 + b * cd + cd / 2
            const cov = covBase * rng.float(0.84, 1)
            const bw = Math.max(8, cw * cov * rng.float(0.88, 1))
            const bd = Math.max(8, cd * cov * rng.float(0.88, 1))
            tryPlaceBuilding(d, lx + rng.float(-1.2, 1.2), lz + rng.float(-1.2, 1.2), bw, bd, profile, {
              nearAvenue: touchesAvenue,
            })
          }
        }
      }
    }
  }

  // ---- landmarks -----------------------------------------------------------
  landmarks.push({ id: 'lm-stadium', name: 'Meridian Arena', kind: 'stadium', x: 60, z: 520, districtId: 'entertainment' })
  landmarks.push({ id: 'lm-station', name: 'Central Union Station', kind: 'station', x: -320, z: 1160, districtId: 'transport' })
  landmarks.push({ id: 'lm-hospital', name: 'Meridian General Hospital', kind: 'hospital', x: 1105, z: 0, districtId: 'healthcare' })
  landmarks.push({ id: 'lm-uni', name: 'Meridian State University', kind: 'university', x: -870, z: 760, districtId: 'education' })
  landmarks.push({ id: 'lm-harbor', name: 'Southbank Harbour', kind: 'harbor', x: BASIN.x, z: BASIN.z, districtId: 'industrial' })
  landmarks.push({ id: 'lm-interchange', name: 'Meridian Interchange', kind: 'interchange', x: HIGHWAY_NS_X, z: HIGHWAY_EW_Z, districtId: 'transport' })
  landmarks.push({ id: 'lm-roundabout', name: 'Commons Roundabout', kind: 'roundabout', x: roundabout.x, z: roundabout.z, districtId: 'entertainment' })
  landmarks.push({ id: 'lm-civic', name: 'City Hall', kind: 'civic', x: -20, z: -1100, districtId: 'government' })
  landmarks.push({ id: 'lm-rail', name: 'Southbank Rail Yard', kind: 'station', x: -190, z: 1278, districtId: 'transport' })

  // ---- highways (elevated) -------------------------------------------------
  highways.push({ path: [[HIGHWAY_NS_X, -1500], [HIGHWAY_NS_X, 1500]], elevated: true, width: 26 })
  highways.push({ path: [[-1500, HIGHWAY_EW_Z], [1500, HIGHWAY_EW_Z]], elevated: true, width: 26 })
  // cloverleaf loops (elevated circular ramps)
  for (const [cx, cz] of loopCenters) {
    const pts: [number, number][] = []
    const startA = Math.atan2(HIGHWAY_EW_Z - cz, HIGHWAY_NS_X - cx) // toward intersection
    for (let t = 0; t <= 1.001; t += 1 / 40) {
      const ang = startA + t * Math.PI * 1.5 // 270° loop
      pts.push([cx + Math.cos(ang) * 110, cz + Math.sin(ang) * 110])
    }
    ramps.push({ pts, width: 15 })
  }

  // ---- street infrastructure data ------------------------------------------
  const yawDXZ = (dx: number, dz: number) => Math.atan2(-dz, dx)
  const intersections: { x: number; z: number }[] = []
  const ixLines: number[][] = [] // parallel to intersections: [lineA, lineB] indices
  const junctions = new Map<number, number[]>() // roadLine index -> along coords
  for (let i = 0; i < roadLines.length; i++) {
    for (let j = i + 1; j < roadLines.length; j++) {
      const a = roadLines[i]
      const b = roadLines[j]
      if (a.axis === b.axis) continue
      const ew = a.axis === 'x' ? a : b
      const ns = a.axis === 'x' ? b : a
      if (ns.coord < ew.from || ns.coord > ew.to) continue
      if (ew.coord < ns.from || ew.coord > ns.to) continue
      if (waterDistance(ns.coord, ew.coord) < 42) continue
      if (Math.hypot(ns.coord - roundabout.x, ew.coord - roundabout.z) < 78) continue
      if (!ew.major || !ns.major) continue
      intersections.push({ x: ns.coord, z: ew.coord })
      const liEw = roadLines.indexOf(ew)
      const liNs = roadLines.indexOf(ns)
      ixLines.push([liEw, liNs])
      if (!junctions.has(liEw)) junctions.set(liEw, [])
      if (!junctions.has(liNs)) junctions.set(liNs, [])
      junctions.get(liEw)!.push(ns.coord)
      junctions.get(liNs)!.push(ew.coord)
    }
  }

  // three-way junctions: a major run terminating on another major road
  for (let i = 0; i < roadLines.length; i++) {
    const L = roadLines[i]
    if (!L.major) continue
    for (let j = 0; j < roadLines.length; j++) {
      if (i === j) continue
      const M = roadLines[j]
      if (!M.major || M.axis === L.axis) continue
      for (const e of [L.from, L.to]) {
        // endpoint of L must land inside M's carriageway
        const near = L.axis === 'z' ? Math.abs(e - M.coord) : Math.abs(e - M.coord)
        if (near > 18) continue
        const cx = L.axis === 'z' ? L.coord : M.coord
        const cz = L.axis === 'z' ? M.coord : L.coord
        if (M.from > (L.axis === 'z' ? cx : cz) || M.to < (L.axis === 'z' ? cx : cz)) continue
        if (L.from > (L.axis === 'z' ? cz : cx) || L.to < (L.axis === 'z' ? cz : cx)) continue
        if (intersections.some((it) => Math.abs(it.x - cx) < 1 && Math.abs(it.z - cz) < 1)) continue
        if (waterDistance(cx, cz) < 42) continue
        if (Math.hypot(cx - roundabout.x, cz - roundabout.z) < 78) continue
        intersections.push({ x: cx, z: cz })
        ixLines.push(L.axis === 'z' ? [i, j] : [j, i])
        if (!junctions.has(i)) junctions.set(i, [])
        if (!junctions.has(j)) junctions.set(j, [])
        junctions.get(i)!.push(L.axis === 'z' ? cz : cx)
        junctions.get(j)!.push(L.axis === 'z' ? cx : cz)
        break
      }
    }
  }

  // junction mouth exclusion zones for parking bays (all road crossings on
  // major roads — signalised junctions get the larger clearance)
  const junctionZones = new Map<number, { t: number; major: boolean }[]>()
  const addZone = (li: number, t: number, major: boolean) => {
    const arr = junctionZones.get(li) ?? []
    const ex = arr.find((z) => Math.abs(z.t - t) < 1)
    if (ex) {
      ex.major = ex.major || major
      return
    }
    arr.push({ t, major })
    junctionZones.set(li, arr)
  }
  for (let i = 0; i < roadLines.length; i++) {
    for (let j = i + 1; j < roadLines.length; j++) {
      const A = roadLines[i]
      const B = roadLines[j]
      if (A.axis === B.axis) continue
      const both = A.major && B.major
      if (A.axis === 'x') {
        if (B.coord < A.from || B.coord > A.to) continue
        if (A.coord < B.from || A.coord > B.to) continue
        addZone(i, B.coord, both)
        addZone(j, A.coord, both)
      } else {
        if (A.coord < B.from || A.coord > B.to) continue
        if (B.coord < A.from || B.coord > A.to) continue
        addZone(i, B.coord, both)
        addZone(j, A.coord, both)
      }
    }
  }

  const busStops: { x: number; z: number; rot: number }[] = []
  for (const l of roadLines) {
    if (!l.major) continue
    for (let t = l.from + 80; t < l.to - 80; t += rng.float(190, 340)) {
      if (!rng.chance(0.6)) continue
      const side = rng.chance(0.5) ? 1 : -1
      const off = 18.4 * side
      const x = l.axis === 'x' ? t : l.coord + off
      const z = l.axis === 'x' ? l.coord + off : t
      if (waterDistance(x, z) < 22) continue
      if (isExcluded(x, z)) continue
      const js = junctions.get(roadLines.indexOf(l)) ?? []
      if (js.some((j) => Math.abs(t - j) < 40)) continue
      const rot = l.axis === 'x' ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : side > 0 ? Math.PI : 0
      busStops.push({ x, z, rot })
    }
  }

  const benches: { x: number; z: number; rot: number }[] = []
  for (const pk of parks) {
    const w = pk.rect.x1 - pk.rect.x0
    const dd = pk.rect.z1 - pk.rect.z0
    const n = Math.max(2, Math.min(9, Math.floor((w * dd) / 2400)))
    for (let i = 0; i < n; i++) {
      const edge = i % 4
      const tt = 0.14 + 0.72 * (((i * 37) % 100) / 100)
      let x: number
      let z: number
      let rot: number
      if (edge === 0) { x = pk.rect.x0 + w * tt; z = pk.rect.z0 + 3.2; rot = -Math.PI / 2 }
      else if (edge === 1) { x = pk.rect.x0 + w * tt; z = pk.rect.z1 - 3.2; rot = Math.PI / 2 }
      else if (edge === 2) { x = pk.rect.x0 + 3.2; z = pk.rect.z0 + dd * tt; rot = 0 }
      else { x = pk.rect.x1 - 3.2; z = pk.rect.z0 + dd * tt; rot = Math.PI }
      benches.push({ x, z, rot })
    }
  }

  const signs: { x: number; z: number; rot: number; kind: 'speed' | 'cross' | 'street' }[] = []
  intersections.forEach((it, i) => {
    if (i % 2 === 1) return
    signs.push({ x: it.x + 21, z: it.z + 19.5, rot: yawDXZ(-1, 0), kind: 'speed' })
    signs.push({ x: it.x - 19.5, z: it.z - 21, rot: yawDXZ(1, 0), kind: 'speed' })
    signs.push({ x: it.x - 21, z: it.z + 19.5, rot: yawDXZ(0, -1), kind: 'cross' })
    signs.push({ x: it.x + 19.5, z: it.z - 21, rot: yawDXZ(0, 1), kind: 'street' })
  })

  // ---- parking bays --------------------------------------------------------
  // Parallel bays on ordinary avenues, clipped well clear of every junction
  // mouth, crossing, bus stop and building. Configurable clearances.
  const PARKING = {
    bayLen: 5.6,
    bayWidth: 2.4,
    step: 6.2,
    offset: 14.2, // lateral centre of the bay strip (inside the 16 m kerb)
    /** min clearance from a signalised junction boundary (zebra 34 + margin) */
    junctionClearance: 44,
    /** min clearance from an uncontrolled minor-street mouth (turning zone) */
    minorJunctionClearance: 24,
    buildingMargin: 1.6,
    busStopClearance: 12,
  }
  const parkingStalls: ParkingSpace[] = []
  roadLines.forEach((l, li) => {
    if (!l.major) return
    const zones = junctionZones.get(li) ?? []
    const side = (li % 2 === 0 ? 1 : -1) as 1 | -1
    l.parkingSide = side
    const off = PARKING.offset * side
    let bayNo = 0
    for (let t = l.from + 30; t < l.to - 30; t += PARKING.step) {
      const blocked = zones.some(
        (zn) => Math.abs(t - zn.t) < (zn.major ? PARKING.junctionClearance : PARKING.minorJunctionClearance),
      )
      if (blocked) continue
      const x = l.axis === 'x' ? t : l.coord + off
      const z = l.axis === 'x' ? l.coord + off : t
      if (waterDistance(x, z) < 15) continue
      if (isExcluded(x, z)) continue
      // never inside a building footprint (validated at build time)
      if (
        buildings.some(
          (b) => Math.abs(x - b.x) < b.w / 2 + PARKING.buildingMargin && Math.abs(z - b.z) < b.d / 2 + PARKING.buildingMargin,
        )
      )
        continue
      if (busStops.some((bs) => Math.hypot(bs.x - x, bs.z - z) < PARKING.busStopClearance)) continue
      const rot = l.axis === 'x' ? 0 : Math.PI / 2
      parkingStalls.push({
        id: `pk-${li}-${bayNo++}`,
        x,
        z,
        rot,
        len: PARKING.bayLen,
        width: PARKING.bayWidth,
        type: 'parallel',
        road: li,
        occupied: false,
      })
    }
  })

  // ---- vehicles ------------------------------------------------------------
  const CAR_COLORS = ['#e8e9ea', '#cfd3d6', '#8d949a', '#3c4247', '#2b5f8a', '#7a2f2f', '#d9dde0', '#5c6469', '#b8bcc0']
  const COLORS_BY_KIND: Record<Vehicle['kind'], string[]> = {
    car: CAR_COLORS,
    taxi: ['#e8c33a', '#f0d24a'],
    bus: ['#3f6ba8', '#c9cdd2', '#2f7a5f'],
    minibus: ['#dfe3e6', '#8fa8bf'],
    van: ['#e8eaec', '#cfd3d6', '#5c6469', '#3f6ba8'],
    truck: ['#c9cdd2', '#8d949a', '#a85a3f'],
    motorcycle: ['#2b2f34', '#8a2f2f', '#3f5f8a'],
    emergency: ['#f2f3f4', '#e8eaec'],
  }
  const kindRollFor = (major: boolean): Vehicle['kind'] => {
    const r = rng.float(0, 1)
    if (r < 0.6) return 'car'
    if (r < 0.68) return 'taxi'
    if (r < 0.76) return 'van'
    if (r < 0.8) return 'motorcycle'
    if (r < 0.85) return major ? 'bus' : 'minibus'
    if (r < 0.9) return 'minibus'
    if (r < 0.965) return major ? 'truck' : 'van'
    return 'emergency'
  }
  /** yaw for travelling along (dx,dz) with +X = vehicle forward */
  const yawFor = (dx: number, dz: number) => Math.atan2(-dz, dx)

  const placeVehiclesOnLine = (l: RoadLine, lineIdx: number) => {
    const half = l.major ? 16 : 7
    // keep travel lanes clear of the parking strip on avenues (bays at ±14.2)
    const laneMax = l.major ? half - 4.6 : half - 2
    // never spawn inside an uncontrolled crossing: minor roads keep clear of
    // every mouth (signal junctions are fine — in-box cars simply clear)
    const zones = junctionZones.get(lineIdx) ?? []
    const dir = rng.chance(0.5) ? 1 : -1
    for (let t = l.from + 10; t < l.to - 10; t += rng.float(38, 95)) {
      if (!l.major && zones.some((zn) => Math.abs(t - zn.t) < (zn.major ? 16 : 10))) continue
      if (rng.chance(0.3)) continue
      const lane = rng.float(3.5, laneMax)
      const x = l.axis === 'x' ? t : l.coord + lane * dir
      const z = l.axis === 'x' ? l.coord + lane * dir : t
      if (waterDistance(x, z) < 12) continue
      const kind = kindRollFor(l.major)
      const travel = l.axis === 'x' ? [dir, 0] : [0, dir]
      const rot = yawFor(travel[0], travel[1])
      const v: Vehicle = { x, z, rot, kind, color: rng.pick(COLORS_BY_KIND[kind]), parked: false, y: 0 }
      // demo movement on ground roads only (visual demonstration)
      if (kind !== 'motorcycle' || rng.chance(0.6)) {
        if (rng.chance(0.3)) {
          v.demo = { lineIdx, dir: dir as 1 | -1, speed: rng.float(7, 13), t }
        }
      }
      vehicles.push(v)
      // oncoming lane
      if (rng.chance(0.6)) {
        const lane2 = rng.float(3.5, laneMax)
        const x2 = l.axis === 'x' ? t + rng.float(-8, 8) : l.coord - lane2 * dir
        const z2 = l.axis === 'x' ? l.coord - lane2 * dir : t + rng.float(-8, 8)
        if (waterDistance(x2, z2) > 12) {
          const k2 = kindRollFor(l.major)
          const travel2 = l.axis === 'x' ? [-dir, 0] : [0, -dir]
          const v2: Vehicle = { x: x2, z: z2, rot: yawFor(travel2[0], travel2[1]), kind: k2, color: rng.pick(COLORS_BY_KIND[k2]), parked: false, y: 0 }
          if (rng.chance(0.3)) v2.demo = { lineIdx, dir: (-dir) as 1 | -1, speed: rng.float(7, 13), t: l.axis === 'x' ? x2 : z2 }
          vehicles.push(v2)
        }
      }
    }
  }
  roadLines.forEach((l, i) => placeVehiclesOnLine(l, i))

  // parked cars populate generated parking stalls (one vehicle per bay)
  for (const st of parkingStalls) {
    if (!rng.chance(0.42)) continue
    const kind: Vehicle['kind'] = rng.chance(0.86) ? 'car' : rng.chance(0.5) ? 'taxi' : 'motorcycle'
    st.occupied = true
    vehicles.push({ x: st.x, z: st.z, rot: st.rot, kind, color: rng.pick(COLORS_BY_KIND[kind]), parked: true, y: 0 })
  }

  // highway traffic (on the elevated deck)
  for (const hw of highways) {
    const vertical = hw.path[0][0] === hw.path[1][0]
    const coord = vertical ? hw.path[0][0] : hw.path[0][1]
    for (let t = -1480; t < 1480; t += rng.float(50, 140)) {
      const side = rng.chance(0.5) ? 1 : -1
      const lane = 4 + rng.float(0, 6) * side
      const x = vertical ? coord + lane : t
      const z = vertical ? t : coord + lane
      const hk: Vehicle['kind'] = rng.chance(0.82) ? 'car' : rng.chance(0.6) ? 'bus' : 'truck'
      // east side travels south (-Z), west side north (+Z); north side east (+X), south side west (-X)
      const rot = vertical ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : side > 0 ? 0 : Math.PI
      vehicles.push({
        x, z,
        rot,
        kind: hk,
        color: rng.pick(COLORS_BY_KIND[hk]),
        parked: false,
        y: 9.1,
      })
    }
  }

  // ---- boats ---------------------------------------------------------------
  const boatZ = [-950, -420, 120, 640, 1150]
  for (const z of boatZ) {
    boats.push({ x: riverX(z) + rng.float(-24, 24), z, rot: Math.atan(riverX(z + 10) - riverX(z - 10)) / 20 + Math.PI / 2, kind: rng.chance(0.5) ? 'yacht' : 'ferry' })
  }
  for (let i = 0; i < 9; i++) {
    const a = rng.float(0, Math.PI * 2)
    const rr = rng.float(0.45, 0.8)
    const lx = Math.cos(a) * BASIN.rx * rr
    const lz = Math.sin(a) * BASIN.rz * rr
    const c = Math.cos(BASIN.rot)
    const s = Math.sin(BASIN.rot)
    boats.push({ x: BASIN.x + lx * c - lz * s, z: BASIN.z + lx * s + lz * c, rot: a + Math.PI / 2, kind: rng.chance(0.6) ? 'yacht' : 'sail' })
  }
  boats.push({ x: 760, z: 800, rot: 2.2, kind: 'barge' })

  // ---- streetlights --------------------------------------------------------
  for (const l of roadLines) {
    if (!l.major) continue
    const half = l.major ? 16 : 7
    const jsL = junctions.get(roadLines.indexOf(l)) ?? []
    for (let t = l.from + 12; t < l.to - 12; t += 48) {
      if (jsL.some((j) => Math.abs(t - j) < 18)) continue // keep junction boxes clear
      for (const side of [-1, 1]) {
        const x = l.axis === 'x' ? t : l.coord + (half - 1) * side
        const z = l.axis === 'x' ? l.coord + (half - 1) * side : t
        if (waterDistance(x, z) < 14) continue
        streetlights.push({ x, z, rot: l.axis === 'x' ? (side > 0 ? Math.PI : 0) : side > 0 ? -Math.PI / 2 : Math.PI / 2 })
      }
    }
  }

  // ---- pedestrians ---------------------------------------------------------
  const ROLE_BY_DISTRICT: Record<string, Person['role']> = {
    financial: 'business', commercial: 'retail', government: 'office', healthcare: 'medical',
    education: 'student', industrial: 'work', entertainment: 'casual', transport: 'casual',
    technology: 'office', residential: 'casual',
  }
  const roleFor = (id?: DistrictId): Person['role'] => {
    if (id === 'industrial' && rng.chance(0.45)) return 'construction'
    if (id === 'residential' && rng.chance(0.18)) return 'sport'
    if (id === 'commercial' && rng.chance(0.15)) return 'security'
    if (id === 'transport' && rng.chance(0.2)) return 'work'
    return ROLE_BY_DISTRICT[id ?? 'residential'] ?? 'casual'
  }
  const yawToward = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(-(tz - fz), tx - fx)
  const walkPath = (p: Person, dx: number, dz: number, len: number) => {
    const hx = (dx * len) / 2
    const hz = (dz * len) / 2
    p.ax = p.x - hx; p.az = p.z - hz
    p.bx = p.x + hx; p.bz = p.z + hz
    p.speed = rng.float(1.1, 1.7)
    p.rot = yawToward(p.x, p.z, p.bx, p.bz)
  }

  // sidewalks along major avenues
  for (const l of roadLines) {
    if (!l.major) continue
    const half = 16
    for (let t = l.from + 10; t < l.to - 10; t += rng.float(17, 36)) {
      if (rng.chance(0.3)) continue
      const side = rng.chance(0.5) ? 1 : -1
      const off = side * (half + rng.float(1.1, 3.1))
      const x = l.axis === 'x' ? t : l.coord + off
      const z = l.axis === 'x' ? l.coord + off : t
      if (waterDistance(x, z) < 18) continue
      const d = districtAt(x, z)
      const modeRoll = rng.float(0, 1)
      const mode: Person['mode'] = modeRoll < 0.5 ? 'walk' : modeRoll < 0.7 ? 'idle' : modeRoll < 0.86 ? 'phone' : 'talk'
      const p: Person = { x, z, rot: rng.float(0, Math.PI * 2), mode, role: roleFor(d?.id), seed: rng.float(0, 6.28), districtId: d?.id }
      if (mode === 'walk') {
        const along = l.axis === 'x'
        walkPath(p, along ? (rng.chance(0.5) ? 1 : -1) : 0, along ? 0 : (rng.chance(0.5) ? 1 : -1), rng.float(24, 80))
      } else if (mode === 'talk') {
        p.rot = rng.chance(0.5) ? 0 : Math.PI
      }
      people.push(p)
    }
  }

  // pedestrian crossings + corner waiting at major junctions
  intersections.forEach((it, idx) => {
    if (idx % 2 === 0) {
      for (const dir of [-1, 1] as const) {
        if (!rng.chance(0.75)) continue
        const bx = it.x + dir * 22 + rng.float(-3, 3)
        const p: Person = {
          x: bx, z: it.z - 18.5, rot: -Math.PI / 2, mode: 'cross', role: roleFor(districtAt(bx, it.z)?.id),
          seed: rng.float(0, 6.28), ax: bx, az: it.z - 18.5, bx: bx, bz: it.z + 18.5, speed: rng.float(1.3, 1.7),
        }
        people.push(p)
      }
      // waiting at corners
      for (const [ox, oz] of [[-19, -19], [19, 19]] as const) {
        if (!rng.chance(0.6)) continue
        people.push({
          x: it.x + ox, z: it.z + oz, rot: yawToward(it.x + ox, it.z + oz, it.x, it.z),
          mode: rng.chance(0.4) ? 'phone' : 'idle', role: roleFor(districtAt(it.x + ox, it.z + oz)?.id),
          seed: rng.float(0, 6.28),
        })
      }
    }
  })

  // shopfront clusters — people outside retail / food / leisure frontages
  const SHOP_CATS = new Set(['Retail Store', 'Shopping Centre', 'Restaurant', 'Hotel', 'Entertainment Venue', 'Kiosk'])
  for (const b of buildings) {
    if (!SHOP_CATS.has(b.category)) continue
    if (!rng.chance(0.55)) continue
    const n = 1 + Math.floor(rng.float(0, 3.4))
    for (let i = 0; i < n; i++) {
      const side = Math.floor(rng.float(0, 4))
      const out = 2.6
      const px = side === 0 ? b.x + b.w / 2 + out : side === 1 ? b.x - b.w / 2 - out : b.x + rng.float(-b.w / 3, b.w / 3)
      const pz = side === 2 ? b.z + b.d / 2 + out : side === 3 ? b.z - b.d / 2 - out : b.z + rng.float(-b.d / 3, b.d / 3)
      if (waterDistance(px, pz) < 14) continue
      const nx = side === 0 ? 1 : side === 1 ? -1 : 0
      const nz = side === 2 ? 1 : side === 3 ? -1 : 0
      const modeRoll = rng.float(0, 1)
      const mode: Person['mode'] = modeRoll < 0.4 ? 'idle' : modeRoll < 0.7 ? 'talk' : modeRoll < 0.9 ? 'phone' : 'enter'
      const p: Person = { x: px, z: pz, rot: yawToward(px, pz, px - nx, pz - nz), mode, role: roleFor(b.districtId), seed: rng.float(0, 6.28), districtId: b.districtId }
      if (mode === 'enter') walkPath(p, -nx, -nz, rng.float(5, 9))
      people.push(p)
    }
  }

  // park life: benches with sitters, strolling and chatting pairs
  for (const p of parks) {
    const n = Math.min(9, Math.max(3, Math.floor(((p.rect.x1 - p.rect.x0) * (p.rect.z1 - p.rect.z0)) / 2600)))
    for (let i = 0; i < n; i++) {
      const roll = rng.float(0, 1)
      const x = rng.float(p.rect.x0 + 4, p.rect.x1 - 4)
      const z = rng.float(p.rect.z0 + 4, p.rect.z1 - 4)
      if (roll < 0.3 && benches.length > 0) {
        // sit on a bench that belongs to this park
        const mine = benches.filter((bn) => bn.x >= p.rect.x0 && bn.x <= p.rect.x1 && bn.z >= p.rect.z0 && bn.z <= p.rect.z1)
        if (mine.length > 0) {
          const bn = mine[Math.floor(rng.float(0, mine.length - 0.01))]
          people.push({ x: bn.x, z: bn.z, rot: bn.rot, mode: 'sit', role: roleFor(districtAt(x, z)?.id), seed: rng.float(0, 6.28) })
          continue
        }
      }
      if (roll < 0.55) {
        const ax = rng.float(-1, 1), az = rng.float(-1, 1)
        const len = rng.float(14, 40)
        const p2: Person = { x, z, rot: 0, mode: 'walk', role: roleFor(districtAt(x, z)?.id), seed: rng.float(0, 6.28) }
        walkPath(p2, ax, az, len)
        people.push(p2)
      } else if (roll < 0.8) {
        people.push({ x, z, rot: rng.float(0, 6.28), mode: 'idle', role: roleFor(districtAt(x, z)?.id), seed: rng.float(0, 6.28) })
      } else {
        const r = rng.float(0, 6.28)
        const a: Person = { x, z, rot: r, mode: 'talk', role: roleFor(districtAt(x, z)?.id), seed: rng.float(0, 6.28) }
        people.push(a)
        people.push({ x: x + Math.cos(r) * 1.3, z: z - Math.sin(r) * 1.3, rot: r + Math.PI, mode: 'talk', role: roleFor(districtAt(x, z)?.id), seed: rng.float(0, 6.28) })
      }
    }
  }

  // bus-stop waiting passengers
  for (const bs of busStops) {
    const n = 1 + Math.floor(rng.float(0, 2.6))
    for (let i = 0; i < n; i++) {
      people.push({
        x: bs.x + rng.float(-3, 3), z: bs.z + rng.float(-3, 3),
        rot: bs.rot + rng.float(-0.4, 0.4),
        mode: rng.chance(0.5) ? 'phone' : 'idle',
        role: roleFor(districtAt(bs.x, bs.z)?.id), seed: rng.float(0, 6.28),
      })
    }
  }

  // riverside boulevard traffic, lights and pedestrians
  for (const br of bankRoads) {
    for (let i = 0; i < br.pts.length - 1; i++) {
      const [x0, z0] = br.pts[i]
      const [x1, z1] = br.pts[i + 1]
      const dx = x1 - x0
      const dz = z1 - z0
      const len = Math.hypot(dx, dz)
      const nx = -dz / len
      const nz = dx / len
      const segRot = Math.atan2(dz, dx)
      // cars
      if (rng.chance(0.55)) {
        const off = rng.float(2.5, 5.5) * (rng.chance(0.5) ? 1 : -1)
        vehicles.push({
          x: x0 + dx / 2 + nx * off,
          z: z0 + dz / 2 + nz * off,
          rot: yawFor(off > 0 ? dx : -dx, off > 0 ? dz : -dz),
          kind: rng.chance(0.85) ? 'car' : 'van',
          color: rng.pick(CAR_COLORS),
          parked: false,
          y: 0,
        })
      }
      // lights every ~60 m
      if (i % 3 === 0) {
        const off = 7.6
        streetlights.push({ x: x0 + nx * off, z: z0 + nz * off, rot: segRot + Math.PI / 2 })
      }
      // pedestrians
      if (rng.chance(0.65)) {
        const off = 10.4 * (rng.chance(0.5) ? 1 : -1)
        const px = x0 + dx / 2 + nx * off
        const pz = z0 + dz / 2 + nz * off
        const bp: Person = { x: px, z: pz, rot: rng.float(0, Math.PI * 2), mode: rng.chance(0.55) ? 'walk' : 'idle', role: roleFor(districtAt(px, pz)?.id), seed: rng.float(0, 6.28) }
        if (bp.mode === 'walk') walkPath(bp, dx / len, dz / len, rng.float(20, 60))
        people.push(bp)
      }
    }
  }

  // ---- trees ---------------------------------------------------------------
  // along avenues (median + kerb)
  for (const l of roadLines) {
    if (!l.major) continue
    const jsT = junctions.get(roadLines.indexOf(l)) ?? []
    for (let t = l.from + 16; t < l.to - 16; t += 34) {
      if (jsT.some((j) => Math.abs(t - j) < 22)) continue // no median trees inside junctions
      const x = l.axis === 'x' ? t : l.coord
      const z = l.axis === 'x' ? l.coord : t
      if (waterDistance(x, z) < 16) continue
      if (isExcluded(x, z) && Math.hypot(x - roundabout.x, z - roundabout.z) > roundabout.r) continue
      trees.push({ x: x + rng.float(-1, 1), z: z + rng.float(-1, 1), s: rng.float(0.8, 1.35), kind: rng.chance(0.85) ? 'round' : 'cone' })
    }
    // kerb trees
    if (l.major) {
      for (let t = l.from + 24; t < l.to - 24; t += 42) {
        if (rng.chance(0.4)) continue
        const side = rng.chance(0.5) ? 1 : -1
        const x = l.axis === 'x' ? t : l.coord + 19 * side
        const z = l.axis === 'x' ? l.coord + 19 * side : t
        if (waterDistance(x, z) < 18) continue
        trees.push({ x, z, s: rng.float(0.7, 1.1), kind: rng.chance(0.75) ? 'round' : 'cone' })
      }
    }
  }
  // riverside rows
  for (let z = -1300; z <= 1300; z += 26) {
    for (const side of [-1, 1]) {
      const x = riverX(z) + side * (BANK_OFFSET + 13)
      if (waterDistance(x, z) < 10) continue
      if (rng.chance(0.25)) continue
      trees.push({ x: x + rng.float(-2, 2), z: z + rng.float(-3, 3), s: rng.float(0.9, 1.4), kind: rng.chance(0.7) ? 'round' : 'cone' })
    }
  }
  // parks
  for (const p of parks) {
    const area = (p.rect.x1 - p.rect.x0) * (p.rect.z1 - p.rect.z0)
    const n = Math.min(160, Math.floor(area / 650))
    for (let i = 0; i < n; i++) {
      const x = rng.float(p.rect.x0 + 6, p.rect.x1 - 6)
      const z = rng.float(p.rect.z0 + 6, p.rect.z1 - 6)
      trees.push({ x, z, s: rng.float(0.9, 1.7), kind: rng.chance(0.65) ? 'round' : 'cone' })
    }
  }
  // countryside scatter
  for (let i = 0; i < 2600; i++) {
    const ang = rng.float(0, Math.PI * 2)
    const rad = rng.float(1500, 4200)
    const x = Math.cos(ang) * rad * rng.float(0.75, 1.15)
    const z = Math.sin(ang) * rad * rng.float(0.75, 1.15)
    if (waterDistance(x, z) < 14) continue
    const density = fbm(x * 0.0016 + 9, z * 0.0016 + 3)
    if (rng.float(0, 1) > density * 1.35) continue
    trees.push({ x, z, s: rng.float(1, 2.4), kind: rng.chance(0.6) ? 'round' : 'cone' })
  }

  // ---- search index & registry --------------------------------------------
  const searchIndex: SearchItem[] = []
  for (const d of districts) {
    searchIndex.push({ id: `dist-${d.id}`, label: d.name.toUpperCase(), sub: `${d.description} · District`, kind: 'district', x: d.centroid[0], z: d.centroid[1], refId: d.id })
  }
  for (const s of streets) {
    searchIndex.push({ id: s.id, label: s.name, sub: s.axis === 'z' ? 'North–South Avenue' : 'East–West Avenue', kind: 'street', x: s.axis === 'z' ? s.coord : 0, z: s.axis === 'x' ? s.coord : 0 })
  }
  for (const lm of landmarks) {
    searchIndex.push({ id: lm.id, label: lm.name, sub: `${lm.kind} · ${byId.get(lm.districtId)?.name ?? ''}`, kind: 'landmark', x: lm.x, z: lm.z, refId: lm.id })
  }
  for (const p of parks) {
    searchIndex.push({ id: p.id, label: p.name, sub: `Park · ${p.kind}`, kind: 'park', x: (p.rect.x0 + p.rect.x1) / 2, z: (p.rect.z0 + p.rect.z1) / 2, refId: p.id })
  }
  for (const b of buildings) {
    searchIndex.push({ id: b.id, label: b.name, sub: `${b.category} · ${byId.get(b.districtId)?.name ?? ''}`, kind: 'building', x: b.x, z: b.z, refId: b.id })
  }

  const registry: RegistryGroup[] = [
    {
      id: 'buildings',
      label: 'Buildings',
      items: [...buildings]
        .sort((a, b) => b.h - a.h)
        .slice(0, 60)
        .map((b) => ({ id: b.id, label: b.name, sub: `${b.category} · ${b.floors} floors · ${Math.round(b.h)} m`, x: b.x, z: b.z, refId: b.id })),
    },
    {
      id: 'districts',
      label: 'Districts',
      items: districts.map((d) => ({ id: d.id, label: `${d.name} District`, sub: `${d.buildingCount} buildings · ${d.description}`, x: d.centroid[0], z: d.centroid[1], refId: d.id })),
    },
    {
      id: 'infrastructure',
      label: 'Infrastructure',
      items: [
        { id: 'infra-ns', label: 'Meridian Freeway (N–S)', sub: 'Elevated highway', x: HIGHWAY_NS_X, z: 0 },
        { id: 'infra-ew', label: 'Southbank Freeway (E–W)', sub: 'Elevated highway', x: 0, z: HIGHWAY_EW_Z },
        ...bridges.map((b, i) => ({ id: `infra-br-${i}`, label: `River Crossing ${i + 1}`, sub: `Bridge · ${(EW_STREET_NAMES.find((_, j) => BRIDGE_Z.has(majorZS[j])) as string) ?? 'Road'} · ${Math.round(b.len)} m`, x: b.x, z: b.z })),
        { id: 'infra-rb', label: 'Commons Roundabout', sub: 'Traffic circle', x: roundabout.x, z: roundabout.z },
        { id: 'infra-quay', label: 'Harbour Quay Road', sub: 'Port road', x: BASIN.x + BASIN.rx + 42, z: BASIN.z },
        ...bankRoads.map((_, i) => ({ id: `infra-bank-${i}`, label: i === 0 ? 'Westbank Boulevard' : 'Eastbank Boulevard', sub: 'Riverside drive', x: riverX(0) + (i === 0 ? -BANK_OFFSET : BANK_OFFSET), z: 0 })),
      ],
    },
    {
      id: 'public',
      label: 'Public Facilities',
      items: [
        ...landmarks.filter((l) => ['stadium', 'hospital', 'university', 'civic'].includes(l.kind)).map((l) => ({ id: l.id, label: l.name, sub: l.kind, x: l.x, z: l.z, refId: l.id })),
        ...parks.slice(0, 14).map((p) => ({ id: p.id, label: p.name, sub: 'Public space', x: (p.rect.x0 + p.rect.x1) / 2, z: (p.rect.z0 + p.rect.z1) / 2, refId: p.id })),
        ...buildings.filter((b) => b.category === 'Hospital' || b.category === 'School').slice(0, 20).map((b) => ({ id: b.id, label: b.name, sub: b.category, x: b.x, z: b.z, refId: b.id })),
      ],
    },
    {
      id: 'transport',
      label: 'Transportation',
      items: [
        { id: 'lm-station', label: 'Central Union Station', sub: 'Rail terminal', x: -320, z: 1160, refId: 'lm-station' },
        { id: 'lm-harbor', label: 'Southbank Harbour', sub: 'Marina & port', x: BASIN.x, z: BASIN.z, refId: 'lm-harbor' },
        { id: 'lm-interchange', label: 'Meridian Interchange', sub: 'Cloverleaf interchange', x: HIGHWAY_NS_X, z: HIGHWAY_EW_Z, refId: 'lm-interchange' },
        { id: 'lm-rail', label: 'Southbank Rail Yard', sub: 'Freight & passenger rail', x: -190, z: 1278, refId: 'lm-rail' },
        ...buildings.filter((b) => b.category === 'Transit Terminal' || b.category === 'Parking Structure').slice(0, 18).map((b) => ({ id: b.id, label: b.name, sub: b.category, x: b.x, z: b.z, refId: b.id })),
      ],
    },
  ]

  // ---- intersection control zones: arms, stop lines, crossings ------------
  const crossings: Crossing[] = []
  const signalIntersections: Intersection[] = intersections.map((it, i) => {
    const roads = ixLines[i] ?? []
    const arms: IntersectionArm[] = []
    const crossIds: string[] = []
    for (const [tx, tz] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      // an approach arm exists only where a road physically reaches the box
      const rAxis = tx !== 0 ? 'x' : 'z'
      const rCoord = tx !== 0 ? it.z : it.x
      const along = tx !== 0 ? it.x - tx * 30 : it.z - tz * 30
      const li = roads.find((idx) => {
        const l = roadLines[idx]
        return l.axis === rAxis && Math.abs(l.coord - rCoord) < 0.5 && along >= l.from && along <= l.to
      })
      if (li === undefined) continue
      const rx = -tz
      const rz = tx
      const sign = tx > 0 || tz < 0 ? 1 : -1
      const base = roadLines[li].major ? [4, 7.5, 11] : [4.5]
      const approachLanes = base.map((v) => +(v * sign).toFixed(1))
      arms.push({
        dirX: tx,
        dirZ: tz,
        road: li,
        approachLanes,
        exitLanes: approachLanes.slice(),
        stopLine: { x: it.x - tx * 27 + rx * 7.5, z: it.z - tz * 27 + rz * 7.5 },
        yieldLine: { x: it.x - tx * 34, z: it.z - tz * 34 },
        signalGroup: tx !== 0 ? 'ew' : 'ns',
      })
    }
    // four zebras per junction — but only where the crossed road actually
    // extends past the box (three-way junctions miss one side)
    const rlEw = roads.find((idx) => roadLines[idx].axis === 'x')
    const rlNs = roads.find((idx) => roadLines[idx].axis === 'z')
    for (const dir of [-1, 1] as const) {
      const xa = dir > 0 ? it.x + 21 : it.x - 33
      const xb = dir > 0 ? it.x + 33 : it.x - 21
      const za = dir > 0 ? it.z + 21 : it.z - 33
      const zb = dir > 0 ? it.z + 33 : it.z - 21
      const ewSpans =
        rlEw !== undefined && roadLines[rlEw].from <= xa && roadLines[rlEw].to >= xb
      const nsSpans =
        rlNs !== undefined && roadLines[rlNs].from <= za && roadLines[rlNs].to >= zb
      if (ewSpans) {
        const cz: Crossing = {
          id: `cr-${i}-ew-${dir > 0 ? 'e' : 'w'}`,
          axis: 'x',
          intersection: i,
          x0: xa,
          x1: xb,
          z0: it.z - 13,
          z1: it.z + 13,
          waitX: it.x + dir * 27.5,
          waitZ: it.z - 17.5,
        }
        crossings.push(cz)
        crossIds.push(cz.id)
        roadLines[rlEw!].crossings.push(cz.id)
      }
      if (nsSpans) {
        const cn: Crossing = {
          id: `cr-${i}-ns-${dir > 0 ? 'n' : 's'}`,
          axis: 'z',
          intersection: i,
          x0: it.x - 13,
          x1: it.x + 13,
          z0: za,
          z1: zb,
          waitX: it.x - 17.5,
          waitZ: it.z + dir * 27.5,
        }
        crossings.push(cn)
        crossIds.push(cn.id)
        roadLines[rlNs!].crossings.push(cn.id)
      }
    }
    for (const li of roads) roadLines[li].signalRefs.push(i)
    return { id: `jn-${i}`, x: it.x, z: it.z, roads, arms, box: 16, crossings: crossIds, signalIdx: i }
  })

  return {
    districts,
    buildings,
    roads,
    roadLines,
    streets,
    water,
    basins,
    parks,
    trees,
    vehicles,
    boats,
    streetlights,
    people,
    landmarks,
    highways,
    ramps,
    bridges,
    searchIndex,
    registry,
    // extras consumed by renderers (kept on the model for a single source of truth)
    ...({
      bankRoads,
      quayRoad,
      roundabout,
      debugSkips: skips,
      intersections: signalIntersections,
      crossings,
      busStops,
      benches,
      signs,
      parkingStalls,
    } as object),
  } as CityModel
}
