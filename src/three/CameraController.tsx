import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import * as THREE from 'three'
import { useCityStore, OVERVIEW_POS, OVERVIEW_TARGET } from '../store/useCityStore'
import { districtFocus, DISTRICTS } from '../data/districts'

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
      const t = controls.target.clone()
      goalRef.current = {
        pos: new THREE.Vector3(t.x + 62, 26, t.z + 118),
        tgt: new THREE.Vector3(t.x, 7, t.z),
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
    applyGoalStep(Math.min(rawDt, 0.05))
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
