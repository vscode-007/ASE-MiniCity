import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import * as THREE from 'three'
import { useCityStore, OVERVIEW_POS, OVERVIEW_TARGET } from '../store/useCityStore'
import { districtFocus, DISTRICTS } from '../data/districts'
import { streetGoalAt } from '../ui/focus'

// ---------------------------------------------------------------------------
// CameraController — smooth goal-based camera transitions on top of damped
// OrbitControls. Focus requests (sidebar, search, registry, dock) lerp the
// camera; any user drag immediately takes back control.
// ---------------------------------------------------------------------------

export function CameraController() {
  const controlsRef = useRef<OrbitControlsImpl | null>(null)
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
      // drop to kerbside height on the nearest street to the current target
      const t = controls.target.clone()
      const d = DISTRICTS.find((x) => x.id === st.selectedDistrictId)
      const f = d ? districtFocus(d).target : [t.x, t.z, 0]
      const g = streetGoalAt(f[0], f[1])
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

  // street mode: allow the camera close to the ground / buildings
  useEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    const street = cameraMode === 'street'
    controls.minDistance = street ? 6 : 70
    controls.maxDistance = street ? 420 : 5400
    // street goals look slightly upward from kerb height — permit it
    controls.minPolarAngle = street ? 0.05 : 0.12
    controls.maxPolarAngle = street ? Math.PI * 0.545 : Math.PI * 0.46
  }, [cameraMode])

  // street keyboard navigation (WASD / arrows, Q/E height)
  useEffect(() => {
    const down = new Set<string>()
    const isNav = (code: string) =>
      ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)
    const onKeyD = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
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

  const applyGoalStep = (dt: number) => {
    const controls = controlsRef.current
    if (!controls || !goalRef.current) return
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
      return { pos: [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)], tgt: [+t.x.toFixed(1), +t.y.toFixed(1), +t.z.toFixed(1)] }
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
    // keyboard driving in street mode
    if (useCityStore.getState().cameraMode === 'street' && keysRef.current.size > 0) {
      const controls = controlsRef.current
      if (controls) {
        const keys = keysRef.current
        const cam = controls.object
        const fwd = controls.target.clone().sub(cam.position)
        fwd.y = 0
        const fl = fwd.length() || 1
        fwd.multiplyScalar(1 / fl)
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x)
        const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 26 : 11) * dt
        const move = new THREE.Vector3()
        if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd)
        if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd)
        if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right)
        if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right)
        let dy = 0
        if (keys.has('KeyQ')) dy += speed * 0.85
        if (keys.has('KeyE')) dy -= speed * 0.85
        if (move.lengthSq() > 0 || dy !== 0) {
          goalRef.current = null
          if (useCityStore.getState().cameraGoal) useCityStore.setState({ cameraGoal: null })
          if (move.lengthSq() > 0) move.normalize().multiplyScalar(speed)
          move.y = dy
          const ny = Math.max(2.5, Math.min(60, cam.position.y + move.y))
          move.y = ny - cam.position.y
          cam.position.add(move)
          controls.target.add(move)
        }
      }
    }
    applyGoalStep(dt)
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
    />
  )
}
