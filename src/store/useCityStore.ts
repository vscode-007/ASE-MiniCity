import { create } from 'zustand'
import type { DistrictId } from '../data/types'

export type TimeOfDay = 'day' | 'evening' | 'night'
export type CameraMode = 'overview' | 'district' | 'street' | 'free'
export type SidePanel = 'none' | 'registry' | 'environment' | 'camera'

export interface CameraGoal {
  pos: [number, number, number]
  target: [number, number, number]
  token: number
}

interface CityState {
  // selection
  selectedBuildingId: string | null
  selectedDistrictId: DistrictId | null
  hoveredBuildingId: string | null

  // ui
  sidebarOpen: boolean
  showLabels: boolean
  showBoundaries: boolean
  showInhabitants: boolean
  showVehicles: boolean
  liveOn: boolean
  sidePanel: SidePanel
  searchOpen: boolean
  searchQuery: string
  inspectorExtended: boolean

  // environment
  timeOfDay: TimeOfDay
  shadowsEnabled: boolean

  // camera
  cameraMode: CameraMode
  cameraGoal: CameraGoal | null
  zoomPulse: number // increments to request zoom in (+1) / out (-1)
  focusToken: number

  // debug: pause the render loop (used by automated screenshot capture)
  debugFreeze: boolean

  // actions
  selectBuilding: (id: string | null) => void
  selectDistrict: (id: DistrictId | null) => void
  setSidebarOpen: (v: boolean) => void
  toggleLabels: () => void
  toggleBoundaries: () => void
  toggleInhabitants: () => void
  toggleVehicles: () => void
  toggleLive: () => void
  setSidePanel: (p: SidePanel) => void
  setSearchOpen: (v: boolean) => void
  setSearchQuery: (q: string) => void
  setInspectorExtended: (v: boolean) => void
  setTimeOfDay: (t: TimeOfDay) => void
  toggleShadows: () => void
  setCameraMode: (m: CameraMode) => void
  requestFocus: (pos: [number, number, number], target: [number, number, number], mode?: CameraMode) => void
  requestZoom: (dir: 1 | -1) => void
  setDebugFreeze: (v: boolean) => void
  resetAll: () => void
}

let token = 0

export const useCityStore = create<CityState>((set, get) => ({
  selectedBuildingId: null,
  selectedDistrictId: null,
  hoveredBuildingId: null,

  sidebarOpen: true,
  showLabels: true,
  showBoundaries: false,
  showInhabitants: true,
  showVehicles: true,
  liveOn: false,
  sidePanel: 'none',
  searchOpen: false,
  searchQuery: '',
  inspectorExtended: false,

  timeOfDay: 'day',
  shadowsEnabled: true,

  cameraMode: 'overview',
  cameraGoal: null,
  zoomPulse: 0,
  focusToken: 0,
  debugFreeze: false,

  selectBuilding: (id) =>
    set((s) => ({
      selectedBuildingId: id,
      selectedDistrictId: id ? (get().selectedDistrictId ?? null) : s.selectedDistrictId,
      inspectorExtended: false,
    })),
  selectDistrict: (id) => set({ selectedDistrictId: id, selectedBuildingId: null, inspectorExtended: false }),
  setSidebarOpen: (v) => set({ sidebarOpen: v }),
  toggleLabels: () => set((s) => ({ showLabels: !s.showLabels })),
  toggleBoundaries: () => set((s) => ({ showBoundaries: !s.showBoundaries })),
  toggleInhabitants: () => set((s) => ({ showInhabitants: !s.showInhabitants })),
  toggleVehicles: () => set((s) => ({ showVehicles: !s.showVehicles })),
  toggleLive: () => set((s) => ({ liveOn: !s.liveOn })),
  setSidePanel: (p) => set((s) => ({ sidePanel: s.sidePanel === p ? 'none' : p })),
  setSearchOpen: (v) => set({ searchOpen: v }),
  setSearchQuery: (q) => set({ searchQuery: q, searchOpen: q.length > 0 }),
  setInspectorExtended: (v) => set({ inspectorExtended: v }),
  setTimeOfDay: (t) => set({ timeOfDay: t }),
  toggleShadows: () => set((s) => ({ shadowsEnabled: !s.shadowsEnabled })),
  setCameraMode: (m) => set({ cameraMode: m }),

  requestFocus: (pos, target, mode) =>
    set((s) => ({
      cameraGoal: { pos, target, token: ++token },
      focusToken: s.focusToken + 1,
      cameraMode: mode ?? s.cameraMode,
    })),

  requestZoom: (dir) => set((s) => ({ zoomPulse: s.zoomPulse + dir })),

  setDebugFreeze: (v) => set({ debugFreeze: v }),

  resetAll: () =>
    set((s) => ({
      selectedBuildingId: null,
      selectedDistrictId: null,
      sidePanel: 'none',
      searchQuery: '',
      searchOpen: false,
      inspectorExtended: false,
      timeOfDay: 'day',
      showLabels: true,
      showBoundaries: false,
      showInhabitants: true,
      showVehicles: true,
      liveOn: false,
      cameraMode: 'overview',
      cameraGoal: OVERVIEW_GOAL(s.focusToken + 1),
      focusToken: s.focusToken + 1,
      zoomPulse: 0,
    })),
}))

/** Default elevated isometric framing of the whole metropolis. */
export const OVERVIEW_POS: [number, number, number] = [860, 1180, 1560]
export const OVERVIEW_TARGET: [number, number, number] = [-10, 0, -160]

function OVERVIEW_GOAL(t: number): CameraGoal {
  return { pos: OVERVIEW_POS, target: OVERVIEW_TARGET, token: t }
}
