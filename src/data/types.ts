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
  /** stable road id for the future simulation engine */
  id: string
  category: 'avenue' | 'street' | 'highway' | 'ramp'
  /** full carriageway width in metres */
  width: number
  /** posted speed limit (km/h) */
  speedLimit: number
  /** demo surface roads are two-way */
  oneWay: boolean
  /** indices into CityModel.intersections where this road is signalised */
  signalRefs: number[]
  /** which side carries the parallel parking strip (0 = none) */
  parkingSide: 1 | -1 | 0
  /** ids of crossings that lie across this road */
  crossings: string[]
}

/** A single parking bay. Parallel bays sit alongside ordinary streets. */
export interface ParkingSpace {
  id: string
  x: number
  z: number
  /** bay heading: 0 = along +X, π/2 = along +Z (parallel to the road) */
  rot: number
  /** bay length along the road / width across it (m) */
  len: number
  width: number
  type: 'parallel' | 'perpendicular' | 'angled'
  /** index into CityModel.roadLines */
  road: number
  /** occupied by a parked vehicle (kept in sync with CityModel.vehicles) */
  occupied: boolean
}

/** One approach arm of a signalised intersection. */
export interface IntersectionArm {
  /** travel direction of vehicles using this approach (into the junction) */
  dirX: number
  dirZ: number
  /** index into CityModel.roadLines of the approach road */
  road: number
  /** lateral lane offsets relative to the road centre (right-hand traffic) */
  approachLanes: number[]
  exitLanes: number[]
  /** painted stop bar position */
  stopLine: { x: number; z: number }
  /** hold line at the far edge of the zebra crossing */
  yieldLine: { x: number; z: number }
  signalGroup: 'ew' | 'ns'
}

/** A pedestrian crossing (zebra) attached to an intersection. */
export interface Crossing {
  id: string
  /** axis of the road being crossed: 'x' = east–west road */
  axis: 'x' | 'z'
  /** index into CityModel.intersections */
  intersection: number
  /** crossing footprint (rect over the carriageway) */
  x0: number
  z0: number
  x1: number
  z1: number
  /** sidewalk waiting corner nearest the crossing start */
  waitX: number
  waitZ: number
}

/** Geographical + logical structure of an intersection. */
export interface Intersection {
  id: string
  x: number
  z: number
  /** connected roadLine indices */
  roads: number[]
  /** one entry per approach direction that physically exists */
  arms: IntersectionArm[]
  /** conflict-zone half size (m) */
  box: number
  /** crossing ids controlled by this junction's signal group */
  crossings: string[]
  /** index used by signalTiming (position in the intersections array) */
  signalIdx: number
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
  /** signalised junctions — traffic signals, crossings, control zones */
  intersections: Intersection[]
  busStops: { x: number; z: number; rot: number }[]
  benches: { x: number; z: number; rot: number }[]
  signs: { x: number; z: number; rot: number; kind: 'speed' | 'cross' | 'street' }[]
  parkingStalls: ParkingSpace[]
  /** all pedestrian crossings (zebras), referenced by intersections */
  crossings: Crossing[]
}
