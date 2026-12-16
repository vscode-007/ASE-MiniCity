import { useCityStore, OVERVIEW_POS, OVERVIEW_TARGET } from '../store/useCityStore'
import { districtFocus, DISTRICTS } from '../data/districts'
import type { Building, SearchItem } from '../data/types'
import { CITY } from '../data/city'

/** Camera focus helpers shared by sidebar, search, registry and dock. */

/** Snap a point to the nearest generated road centre line; used by Street mode. */
export function nearestStreet(x: number, z: number): {
  px: number
  pz: number
  dirX: number
  dirZ: number
  major: boolean
} {
  let best = { px: x, pz: z, dirX: 1, dirZ: 0, major: false }
  let bestD = Infinity
  for (const l of CITY.roadLines) {
    const along = l.axis === 'x'
    // clamp point to segment [from, to]
    const c = along ? z : x
    const t = Math.max(l.from, Math.min(l.to, along ? x : z))
    const cx = along ? t : l.coord
    const cz = along ? l.coord : t
    const d = Math.hypot(x - cx, z - cz)
    if (d < bestD) {
      bestD = d
      best = {
        px: cx,
        pz: cz,
        dirX: along ? 1 : 0,
        dirZ: along ? 0 : 1,
        major: l.major,
      }
      void c
    }
  }
  return best
}

/** Camera goal for standing on a sidewalk at human eye height (1.7 m). */
export function streetGoalAt(x: number, z: number): {
  pos: [number, number, number]
  target: [number, number, number]
} {
  const s = nearestStreet(x, z)
  // sidewalk offset: stand on the +normal side, look down the street
  const nx = -s.dirZ
  const nz = s.dirX
  const off = s.major ? 18.5 : 9.5
  return {
    pos: [s.px + nx * off + s.dirX * -6, 1.7, s.pz + nz * off + s.dirZ * -6],
    target: [s.px + s.dirX * 12, 1.62, s.pz + s.dirZ * 12],
  }
}

/** Street goal facing a specific building from the nearest sidewalk. */
export function streetGoalForBuilding(b: Building): {
  pos: [number, number, number]
  target: [number, number, number]
} {
  const s = nearestStreet(b.x, b.z)
  const nx = -s.dirZ
  const nz = s.dirX
  const side = (b.x - s.px) * nx + (b.z - s.pz) * nz >= 0 ? 1 : -1
  const off = s.major ? 18.5 : 9.5
  const along = Math.max(-46, Math.min(46, (b.x - s.px) * s.dirX + (b.z - s.pz) * s.dirZ))
  const pos: [number, number, number] = [
    s.px + nx * off * side + s.dirX * along,
    1.7,
    s.pz + nz * off * side + s.dirZ * along,
  ]
  const target: [number, number, number] = [b.x, Math.min(Math.max(b.h * 0.3, 3), 12), b.z]
  return { pos, target }
}

/**
 * Street entry for the current selection: a selected building gets a view
 * near its entrance, otherwise the selected district, otherwise the city
 * centre — used by the dock button and the street-mode transition alike.
 */
export function streetGoalForCurrent(): {
  pos: [number, number, number]
  target: [number, number, number]
} {
  const s = useCityStore.getState()
  if (s.selectedBuildingId) {
    const b = CITY.buildings.find((x) => x.id === s.selectedBuildingId)
    if (b) return streetGoalForBuilding(b)
  }
  const d = DISTRICTS.find((x) => x.id === s.selectedDistrictId)
  if (d) {
    const f = districtFocus(d)
    return streetGoalAt(f.target[0], f.target[1])
  }
  return streetGoalAt(OVERVIEW_TARGET[0], OVERVIEW_TARGET[2])
}

export function focusOverview() {
  const s = useCityStore.getState()
  s.setCameraMode('overview')
  s.requestFocus(OVERVIEW_POS, OVERVIEW_TARGET, 'overview')
}

export function focusDistrict(id: string) {
  const d = DISTRICTS.find((x) => x.id === id)
  if (!d) return
  const s = useCityStore.getState()
  s.selectDistrict(d.id)
  s.setCameraMode('district')
  const f = districtFocus(d)
  s.requestFocus(f.pos, f.target, 'district')
}

export function focusBuilding(b: Building, closeSidebar = false) {
  const s = useCityStore.getState()
  s.selectBuilding(b.id)
  const dist = Math.max(140, Math.hypot(b.w, b.d) * 2.6)
  const height = Math.max(70, b.h * 1.5)
  s.requestFocus(
    [b.x + dist * 0.62, height + dist * 0.5, b.z + dist * 0.85],
    [b.x, b.h * 0.45, b.z],
    'free',
  )
  if (closeSidebar) s.setSidebarOpen(false)
}

export function focusPoint(x: number, z: number, height = 260, dist = 420) {
  const s = useCityStore.getState()
  s.requestFocus([x + dist * 0.5, height, z + dist * 0.75], [x, 6, z], 'free')
}

export function handleSearchSelect(item: SearchItem) {
  const s = useCityStore.getState()
  s.setSearchQuery('')
  s.setSearchOpen(false)
  if (item.kind === 'district' && item.refId) {
    focusDistrict(item.refId)
  } else if (item.kind === 'building' && item.refId) {
    const b = CITY.buildings.find((x) => x.id === item.refId)
    if (b) focusBuilding(b)
  } else if (item.kind === 'street') {
    if (item.x !== 0 && item.z === 0) focusPoint(item.x, 0, 340, 520)
    else if (item.z !== 0 && item.x === 0) focusPoint(0, item.z, 340, 520)
    else focusPoint(item.x, item.z, 340, 520)
  } else {
    focusPoint(item.x, item.z, 240, 380)
  }
}

export function handleRegistrySelect(refId: string | undefined, kindHint: string, x: number, z: number) {
  if (!refId) {
    focusPoint(x, z, 240, 400)
    return
  }
  if (DISTRICTS.some((d) => d.id === refId)) {
    focusDistrict(refId)
    return
  }
  const b = CITY.buildings.find((x2) => x2.id === refId)
  if (b) {
    focusBuilding(b)
    return
  }
  // landmarks & parks — point focus
  void kindHint
  focusPoint(x, z, 240, 400)
}
