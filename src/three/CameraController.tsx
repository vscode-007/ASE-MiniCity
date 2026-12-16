import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import * as THREE from 'three'
import { useCityStore, OVERVIEW_POS, OVERVIEW_TARGET } from '../store/useCityStore'
import { districtFocus, DISTRICTS } from '../data/districts'
import { streetGoalForCurrent, focusBuilding, focusPoint } from '../ui/focus'
import { CITY } from '../data/city'
import { terrainHeight } from '../data/hydro'
import { vehFeed } from './signalTiming'

// ---------------------------------------------------------------------------
// CameraController — smooth goal-based camera transitions on top of damped
// OrbitControls. Focus requests (sidebar, search, registry, dock) lerp the
// camera; any user drag immediately takes back control. Street mode walks at
// eye height with collision; aerial navigation is unrestricted within world
// bounds (§5 / §6).
// ---------------------------------------------------------------------------

// ---- collision grids for the camera body (built once) ---------------------
const COLL_CELL = 60
type BEntry = { x: number; z: number; hw: number; hd: number; h: number }
type CEntry = { x: number; z: number; r: number; top: number }
let _bGrid: Map<number, BEntry[]> | null = null
let _tGrid: Map<number, CEntry[]> | null = null
let _pGrid: Map<number, CEntry[]> | null = null
const ckey = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096)
function insertG<T>(g: Map<number, T[]>, cell: number, x: number, z: number, r: number, e: T) {
  const x0 = Math.floor((x - r) / cell)
  const x1 = Math.floor((x + r) / cell)
  const z0 = Math.floor((z - r) / cell)
  const z1 = Math.floor((z + r) / cell)
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const k = ckey(cx, cz)
      const a = g.get(k)
      if (a) a.push(e)
      else g.set(k, [e])
    }
  }
}
function queryG<T>(g: Map<number, T[]>, cell: number, x: number, z: number, r: number): T[] {
  const out: T[] = []
  const x0 = Math.floor((x - r) / cell)
  const x1 = Math.floor((x + r) / cell)
  const z0 = Math.floor((z - r) / cell)
  const z1 = Math.floor((z + r) / cell)
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      const a = g.get(ckey(cx, cz))
      if (a) for (const e of a) out.push(e)
    }
  }
  return out
}
function buildingGrid() {
  if (!_bGrid) {
    _bGrid = new Map()
    for (const b of CITY.buildings) {
      insertG(_bGrid, COLL_CELL, b.x, b.z, Math.max(b.w, b.d) / 2 + 2, {
        x: b.x,
        z: b.z,
        hw: b.w / 2 + 0.7,
        hd: b.d / 2 + 0.7,
        h: b.h,
      })
    }
  }
  return _bGrid
}
function treeGrid() {
  if (!_tGrid) {
    _tGrid = new Map()
    for (const t of CITY.trees) {
      const r = 0.75 * t.s + 0.5
      insertG(_tGrid, 40, t.x, t.z, r + 1, { x: t.x, z: t.z, r, top: 4.5 * t.s })
    }
  }
  return _tGrid
}
function parkedGridCam() {
  if (!_pGrid) {
    _pGrid = new Map()
    for (const st of CITY.parkingStalls) {
      if (!st.occupied) continue
      insertG(_pGrid, 50, st.x, st.z, 4, { x: st.x, z: st.z, r: 3.2, top: 2.4 })
    }
  }
  return _pGrid
}

export function CameraController() {
  const controlsRef = useRef<OrbitControlsImpl | null>(null)
  const scene = useThree((s) => s.scene)
  const goalRef = useRef<{ pos: THREE.Vector3; tgt: THREE.Vector3 } | null>(null)
  const seenGoalToken = useRef(0)
  const seenZoomPulse = useRef(0)

  const goalToken = useCityStore((s) => s.cameraGoal?.token ?? 0)
  const zoomPulse = useCityStore((s) => s.zoomPulse)
  const cameraMode = useCityStore((s) => s.cameraMode)
  const selectedDistrictId = useCityStore((s) => s.selectedDistrictId)
  const keysRef = useRef<Set<string>>(new Set())

  // zoom in / out pulses
  useEffect(() => {
    const delta = zoomPulse - seenZoomPulse.current
    if (delta === 0) return
    seenZoomPulse.current = zoomPulse
    const controls = controlsRef.current
    const camera = controls?.object
    if (!controls || !camera) return
    const tgt = controls.target.clone()
    const offset = camera.position.clone().sub(tgt)
    const dist = offset.length()
    const factor = delta > 0 ? 0.76 : 1.3
    const newDist = Math.min(5200, Math.max(70, dist * factor))
    offset.setLength(newDist)
    goalRef.current = { pos: tgt.clone().add(offset), tgt }
  }, [zoomPulse])

  // camera mode transitions (dock buttons + district selection)
  useEffect(() => {
    const st = useCityStore.getState()
    const controls = controlsRef.current
    if (!controls) return
    if (st.cameraMode === 'overview') {
      goalRef.current = { pos: new THREE.Vector3(...OVERVIEW_POS), tgt: new THREE.Vector3(...OVERVIEW_TARGET) }
    } else if (st.cameraMode === 'district') {
      const d = DISTRICTS.find((x) => x.id === st.selectedDistrictId)
      if (d) {
        const f = districtFocus(d)
        goalRef.current = { pos: new THREE.Vector3(...f.pos), tgt: new THREE.Vector3(...f.target) }
      } else {
        goalRef.current = { pos: new THREE.Vector3(...OVERVIEW_POS), tgt: new THREE.Vector3(...OVERVIEW_TARGET) }
      }
    } else if (st.cameraMode === 'street') {
      // eye-height entry at the current selection (building → district → centre)
      const g = streetGoalForCurrent()
      goalRef.current = {
        pos: new THREE.Vector3(...g.pos),
        tgt: new THREE.Vector3(...g.target),
      }
    }
    // 'free' keeps the current view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraMode, selectedDistrictId])

  // react to explicit focus requests — declared LAST so an explicit
  // requestFocus always wins over the mode-derived goal in the same commit
  useEffect(() => {
    const g = useCityStore.getState().cameraGoal
    if (g && g.token !== seenGoalToken.current) {
      seenGoalToken.current = g.token
      goalRef.current = { pos: new THREE.Vector3(...g.pos), tgt: new THREE.Vector3(...g.target) }
    }
  }, [goalToken])

  // per-mode orbit limits: street stays human-scale, aerial zooms wide
  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    const street = cameraMode === 'street'
    controls.minDistance = street ? 6 : 30
    controls.maxDistance = street ? 420 : 9000
    // street goals look slightly upward from kerb height — permit it
    controls.minPolarAngle = street ? 0.05 : 0.1
    controls.maxPolarAngle = street ? Math.PI * 0.545 : Math.PI * 0.46
  }, [cameraMode])

  // snap the FOV the moment the mode changes — useFrame can be starved in
  // headless/low-fps environments, so apply the mode's target FOV immediately.
  useEffect(() => {
    const pc = controlsRef.current?.object as THREE.PerspectiveCamera | undefined
    if (!pc || typeof pc.fov !== 'number') return
    const want = cameraMode === 'street' ? 70 : 42
    if (Math.abs(pc.fov - want) > 15) {
      pc.fov = want
      pc.updateProjectionMatrix()
    }
  }, [cameraMode])

  // street keyboard navigation (WASD / arrows, Q/E height)
  useEffect(() => {
    const down = new Set<string>()
    const isNav = (code: string) =>
      ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)
    const onKeyD = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      if (e.code === 'Escape') {
        // clear exit: street → aerial overview; aerial → cancel any glide
        const st = useCityStore.getState()
        if (st.cameraMode === 'street') {
          st.setCameraMode('overview')
        } else {
          goalRef.current = null
          if (st.cameraGoal) useCityStore.setState({ cameraGoal: null })
        }
        return
      }
      down.add(e.code)
      keysRef.current = down
      if (isNav(e.code)) e.preventDefault()
    }
    const onKeyU = (e: KeyboardEvent) => {
      down.delete(e.code)
      keysRef.current = down
    }
    const onBlur = () => {
      down.clear()
      keysRef.current = down
    }
    window.addEventListener('keydown', onKeyD)
    window.addEventListener('keyup', onKeyU)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyD)
      window.removeEventListener('keyup', onKeyU)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // hand control back to the user the moment they drag
  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    const onStart = () => {
      goalRef.current = null
    }
    controls.addEventListener('start', onStart)
    return () => controls.removeEventListener('start', onStart)
  }, [])

  // double-click: focus the building under the cursor, else the location
  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    const el = controls.domElement
    if (!el) return
    const ray = new THREE.Raycaster()
    const onDbl = (ev: MouseEvent) => {
      if (useCityStore.getState().cameraMode === 'street') return
      const rect = el.getBoundingClientRect()
      const ndc = new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1,
      )
      ray.setFromCamera(ndc, controls.object)
      const hits = ray.intersectObjects(scene.children, true).slice(0, 8)
      for (const h of hits) {
        const p = h.point
        const b = CITY.buildings.find(
          (x) =>
            Math.abs(p.x - x.x) <= x.w / 2 + 2 &&
            Math.abs(p.z - x.z) <= x.d / 2 + 2 &&
            p.y <= x.h + 2,
        )
        if (b) {
          focusBuilding(b)
          return
        }
      }
      if (hits.length > 0) {
        // fallback: nearest building to the first hit point
        let best: { d: number; b: (typeof CITY.buildings)[number] } | null = null
        for (const x of CITY.buildings) {
          const d = Math.hypot(x.x - hits[0].point.x, x.z - hits[0].point.z)
          if (d < 60 && (!best || d < best.d)) best = { d, b: x }
        }
        if (best) focusBuilding(best.b)
        else focusPoint(hits[0].point.x, hits[0].point.z, 240, 400)
      }
    }
    el.addEventListener('dblclick', onDbl)
    return () => el.removeEventListener('dblclick', onDbl)
  }, [scene])

  // keep the camera body out of geometry and inside world bounds (§5/§6)
  const resolveCamera = (cam: THREE.Vector3, tgt: THREE.Vector3, street: boolean) => {
    const gh = terrainHeight(cam.x, cam.z)
    if (street) {
      const minY = Math.max(1.55, gh + 1.4)
      if (cam.y < minY) {
        const dy = minY - cam.y
        cam.y += dy
        tgt.y += dy
      } else if (cam.y > 40) {
        const dy = 40 - cam.y
        cam.y += dy
        tgt.y += dy
      }
    } else {
      const minY = Math.max(8, gh + 4)
      if (cam.y < minY) {
        const dy = minY - cam.y
        cam.y += dy
        tgt.y += dy
      } else if (cam.y > 4000) {
        const dy = 4000 - cam.y
        cam.y += dy
        tgt.y += dy
      }
    }
    // world bounds: the whole metro + surroundings, never re-centred
    tgt.x = Math.max(-6500, Math.min(6500, tgt.x))
    tgt.z = Math.max(-6500, Math.min(6500, tgt.z))
    if (tgt.y < 0.5) tgt.y = 0.5

    const pushCircle = (cx: number, cz: number, r: number) => {
      const dx = cam.x - cx
      const dz = cam.z - cz
      const d = Math.hypot(dx, dz)
      if (d > r) return
      const need = r - d
      const ux = d > 1e-4 ? dx / d : 1
      const uz = d > 1e-4 ? dz / d : 0
      cam.x += ux * need
      cam.z += uz * need
      tgt.x += ux * need
      tgt.z += uz * need
    }

    // buildings (skip when flying above the roofline)
    for (const e of queryG(buildingGrid(), COLL_CELL, cam.x, cam.z, 4)) {
      if (cam.y > e.h + 1.2) continue
      const dx = e.hw - Math.abs(cam.x - e.x)
      const dz = e.hd - Math.abs(cam.z - e.z)
      if (dx <= 0 || dz <= 0) continue
      if (dx < dz) {
        const px = cam.x >= e.x ? dx : -dx
        cam.x += px
        tgt.x += px
      } else {
        const pz = cam.z >= e.z ? dz : -dz
        cam.z += pz
        tgt.z += pz
      }
    }
    // trees
    if (cam.y < 14) {
      for (const e of queryG(treeGrid(), 40, cam.x, cam.z, 4)) {
        if (cam.y > e.top) continue
        pushCircle(e.x, e.z, e.r + 0.4)
      }
    }
    // parked vehicles (static) + live movers
    if (cam.y < 3.2) {
      for (const e of queryG(parkedGridCam(), 50, cam.x, cam.z, 4)) {
        pushCircle(e.x, e.z, e.r)
      }
      if (performance.now() / 1000 - vehFeed.t < 0.5) {
        for (let k = 0; k < vehFeed.n; k++) pushCircle(vehFeed.x[k], vehFeed.z[k], 3)
      }
    }
  }

  const applyGoalStep = (dt: number) => {
    const controls = controlsRef.current
    if (!controls || !goalRef.current) return
    // never let a malformed goal poison the camera
    if (
      !Number.isFinite(goalRef.current.pos.x) ||
      !Number.isFinite(goalRef.current.pos.y) ||
      !Number.isFinite(goalRef.current.tgt.x) ||
      !Number.isFinite(goalRef.current.tgt.y)
    ) {
      goalRef.current = null
      if (useCityStore.getState().cameraGoal) useCityStore.setState({ cameraGoal: null })
      return
    }
    const k = 1 - Math.exp(-3.4 * dt)
    const camera = controls.object
    camera.position.lerp(goalRef.current.pos, k)
    controls.target.lerp(goalRef.current.tgt, k)
    if (camera.position.distanceTo(goalRef.current.pos) < 2.5 && controls.target.distanceTo(goalRef.current.tgt) < 2) {
      camera.position.copy(goalRef.current.pos)
      controls.target.copy(goalRef.current.tgt)
      goalRef.current = null
      // clear the store goal so automation can observe arrival
      if (useCityStore.getState().cameraGoal) useCityStore.setState({ cameraGoal: null })
    }
  }

  // deterministic stepping for automation (headless rAF can be throttled)
  useEffect(() => {
    const w = window as unknown as { __mc?: Record<string, unknown> }
    w.__mc = w.__mc || {}
    w.__mc.getCamera = () => {
      const c = controlsRef.current
      if (!c) return null
      const p = c.object.position
      const t = c.target
      const fov = (c.object as THREE.PerspectiveCamera).fov
      return {
        pos: [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)],
        tgt: [+t.x.toFixed(1), +t.y.toFixed(1), +t.z.toFixed(1)],
        fov: typeof fov === 'number' ? +fov.toFixed(1) : null,
      }
    }
    w.__mc.stepCamera = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        if (!goalRef.current) break
        applyGoalStep(0.05)
      }
    }
    return () => {
      const w2 = window as unknown as { __mc?: Record<string, unknown> }
      if (w2.__mc) delete w2.__mc.stepCamera
    }
  }, [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const controls = controlsRef.current
    if (!controls) return
    const st = useCityStore.getState()
    const street = st.cameraMode === 'street'
    // keyboard navigation — walk in street mode, free-fly in aerial mode
    if (keysRef.current.size > 0) {
      const keys = keysRef.current
      const cam = controls.object
      const fwd = controls.target.clone().sub(cam.position)
      fwd.y = 0
      const fl = fwd.length() || 1
      fwd.multiplyScalar(1 / fl)
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
      const shift = keys.has('ShiftLeft') || keys.has('ShiftRight')
      const dist = cam.position.distanceTo(controls.target)
      const speed = street
        ? (shift ? 26 : 11) * dt
        : Math.min(800, Math.max(35, dist * 0.45)) * (shift ? 2.5 : 1) * dt
      const move = new THREE.Vector3()
      if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd)
      if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd)
      if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right)
      if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right)
      let dy = 0
      if (keys.has('KeyQ')) dy -= speed * (street ? 0.85 : 1.6) // Q lower
      if (keys.has('KeyE')) dy += speed * (street ? 0.85 : 1.6) // E raise
      if (move.lengthSq() > 0 || dy !== 0) {
        goalRef.current = null
        if (st.cameraGoal) useCityStore.setState({ cameraGoal: null })
        if (move.lengthSq() > 0) move.normalize().multiplyScalar(speed)
        move.y = dy
        cam.position.add(move)
        controls.target.add(move)
        resolveCamera(cam.position, controls.target, street)
      }
    }
    applyGoalStep(dt)
    // collision + bounds after any goal glide or drag
    resolveCamera(controls.object.position, controls.target, street)
    // human-eye FOV in street mode; aerial keeps the app's default 42°.
    // Snap across mode changes, ease within a mode.
    const pc = controls.object as THREE.PerspectiveCamera
    const wantFov = street ? 70 : 42
    if (typeof pc.fov === 'number' && Math.abs(pc.fov - wantFov) > 0.04) {
      if (Math.abs(pc.fov - wantFov) > 15) pc.fov = wantFov
      else pc.fov += (wantFov - pc.fov) * Math.min(1, 6 * dt)
      pc.updateProjectionMatrix()
    }
  })

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.075}
      rotateSpeed={0.55}
      zoomSpeed={0.8}
      panSpeed={0.6}
      minDistance={70}
      maxDistance={5400}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI * 0.46}
      enablePan
      screenSpacePanning={false}
      mouseButtons={{
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.PAN,
      }}
    />
  )
}
