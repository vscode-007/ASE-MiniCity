import { useCityStore, OVERVIEW_POS, OVERVIEW_TARGET } from '../store/useCityStore'
import { districtFocus, DISTRICTS } from '../data/districts'
import type { Building, SearchItem } from '../data/types'
import { CITY } from '../data/city'

/** Camera focus helpers shared by sidebar, search, registry and dock. */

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
