// ---------------------------------------------------------------------------
// Meridian City — shared data types
// The future simulation engine will consume / produce these structures.
// ---------------------------------------------------------------------------

export interface Rect {
  x0: number
  z0: number
  x1: number
  z1: number
}

export type DistrictId =
  | 'financial'
  | 'residential'
  | 'commercial'
  | 'government'
  | 'healthcare'
  | 'education'
  | 'industrial'
  | 'entertainment'
  | 'transport'
  | 'technology'

export interface District {
  id: DistrictId
  name: string
  description: string
  icon: string // short glyph key, rendered as inline svg in the explorer
  rect: Rect
  accent: string
  centroid: [number, number]
  buildingCount: number
}

export type BuildingCategory =
  | 'Skyscraper'
  | 'Office Tower'
  | 'Corporate Headquarters'
  | 'Apartment Block'
  | 'Residential House'
  | 'Retail Store'
  | 'Shopping Centre'
  | 'Kiosk'
  | 'Government Building'
  | 'Hospital'
  | 'Clinic'
  | 'School'
  | 'University Building'
  | 'Warehouse'
  | 'Factory'
  | 'Hotel'
  | 'Restaurant'
  | 'Entertainment Venue'
  | 'Stadium'
  | 'Transit Terminal'
  | 'Parking Structure'
  | 'Research Campus'

export type ConstructionStatus = 'Operational' | 'Under Construction' | 'Renovating' | 'Planned'

export interface Building {
  id: string
  name: string
  category: BuildingCategory
  districtId: DistrictId
  x: number
  z: number
  w: number // footprint width  (x)
  d: number // footprint depth  (z)
  h: number // height in metres
  floors: number
  rotation: number // radians, usually 0
  style: 'solid' | 'glass' | 'glassDark' | 'brick' | 'industrial' | 'house'
  roof: 'flat' | 'pyramid' | 'crown' | 'setback' | 'sloped'
  occupancyCapacity: number
  constructionStatus: ConstructionStatus
  usage: string
  yearBuilt: number
}

export interface RoadRect {
  x: number
  z: number
  w: number
  d: number
  y: number
  kind: 'street' | 'avenue' | 'highway' | 'ramp' | 'bridge' | 'plaza' | 'median'
  /** orientation of the corridor this rect belongs to (sidewalks/medians included) */
  axis?: 'x' | 'z'
}

export interface RoadLine {
  // axis-aligned road centre line, used for markings / vehicles / lights
  axis: 'x' | 'z'
  coord: number
  from: number
  to: number
  lanes: number
  major: boolean
}

export interface Polyline {
  pts: [number, number][] // [x, z]
  width: number
}

export interface Park {
  id: string
  rect: Rect
  name: string
  kind: 'park' | 'plaza' | 'green'
}

export type VehicleKind = 'car' | 'taxi' | 'bus' | 'minibus' | 'van' | 'truck' | 'motorcycle' | 'emergency'

export interface Vehicle {
  x: number
  z: number
  y: number
  rot: number
  kind: VehicleKind
  color: string
  parked: boolean
  /** demo traffic: travels along its road line (visual only, Phase II takes over) */
  demo?: { lineIdx: number; dir: 1 | -1; speed: number; t: number }
}

export interface Boat {
  x: number
  z: number
  rot: number
  kind: 'yacht' | 'sail' | 'barge' | 'ferry'
}

export interface Streetlight {
  x: number
  z: number
  rot: number
}

export type PersonMode = 'walk' | 'idle' | 'talk' | 'phone' | 'sit' | 'cross' | 'enter'
export type PersonRole =
  | 'business' | 'office' | 'casual' | 'student' | 'work'
  | 'construction' | 'medical' | 'security' | 'retail' | 'sport'

export interface Person {
  x: number
  z: number
  rot: number
  mode: PersonMode
  role: PersonRole
  /** ping-pong walk path endpoints (walk / cross / enter) */
  ax?: number
  az?: number
  bx?: number
  bz?: number
  speed?: number
  districtId?: DistrictId
  /** animation seed for variety */
  seed?: number
}

export interface Landmark {
  id: string
  name: string
  kind: 'stadium' | 'station' | 'hospital' | 'university' | 'harbor' | 'interchange' | 'roundabout' | 'civic'
  x: number
  z: number
  districtId: DistrictId
}

export interface Street {
  id: string
  name: string
  axis: 'x' | 'z'
  coord: number
  from: number
  to: number
  major: boolean
}

export interface SearchItem {
  id: string
  label: string
  sub: string
  kind: 'district' | 'building' | 'street' | 'landmark' | 'park'
  x: number
  z: number
  refId?: string
}

export interface RegistryGroup {
  id: string
  label: string
  items: { id: string; label: string; sub: string; x: number; z: number; refId?: string }[]
}

/** Full static city model produced by the generator, consumed by all renderers. */
export interface CityModel {
  districts: District[]
  buildings: Building[]
  roads: RoadRect[]
  roadLines: RoadLine[]
  streets: Street[]
  water: Polyline[] // river / channels (banks included via width)
  basins: { x: number; z: number; rx: number; rz: number; rot: number }[]
  parks: Park[]
  trees: { x: number; z: number; s: number; kind: 'round' | 'cone' | 'palm' }[]
  vehicles: Vehicle[]
  boats: Boat[]
  streetlights: Streetlight[]
  people: Person[]
  landmarks: Landmark[]
  highways: { path: [number, number][]; elevated: boolean; width: number }[]
  ramps: Polyline[]
  bridges: { x: number; z: number; rot: number; len: number; width: number; kind: 'road' | 'rail' }[]
  searchIndex: SearchItem[]
  registry: RegistryGroup[]
  /** Curved riverside boulevards + harbour quay + roundabout descriptor. */
  bankRoads: Polyline[]
  quayRoad: Polyline
  roundabout: { x: number; z: number; r: number }
  /** major × major junction coordinates — traffic signals, crossings */
  intersections: { x: number; z: number }[]
  busStops: { x: number; z: number; rot: number }[]
  benches: { x: number; z: number; rot: number }[]
  signs: { x: number; z: number; rot: number; kind: 'speed' | 'cross' | 'street' }[]
  parkingStalls: { x: number; z: number; rot: number }[]
}
