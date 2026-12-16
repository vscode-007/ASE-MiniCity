import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useCityStore } from '../store/useCityStore'
import { envState } from './env'
import { approachState, crossFeed } from './signalTiming'
import type { CityModel, Vehicle, VehicleKind } from '../data/types'

// ---------------------------------------------------------------------------
// VehicleLayer — recognisable 3D vehicles (body, greenhouse glass, wheels,
// lights, mirrors) instanced per body-style, plus a visual demo traffic flow
// that slows near intersections. Phase II simulation will take over movement.
// ---------------------------------------------------------------------------

type Part = 'paint' | 'glass' | 'wheel' | 'lightF' | 'lightR'

const box = (w: number, h: number, d: number, x: number, y: number, z = 0) => {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(x, y, z)
  return g
}
const wheel = (r: number, w: number, x: number, z: number) => {
  const g = new THREE.CylinderGeometry(r, r, w, 12)
  g.rotateX(Math.PI / 2) // axle along Z
  g.translate(x, r, z)
  return g
}

/** Body-style blueprints; forward = +X, ground = y 0. */
function buildKindParts(k: VehicleKind): Record<Part, THREE.BufferGeometry> {
  const paint: THREE.BufferGeometry[] = []
  const glass: THREE.BufferGeometry[] = []
  const wheels: THREE.BufferGeometry[] = []
  const lf: THREE.BufferGeometry[] = []
  const lr: THREE.BufferGeometry[] = []
  const add = (p: Part, g: THREE.BufferGeometry) => {
    if (p === 'paint') paint.push(g)
    else if (p === 'glass') glass.push(g)
    else if (p === 'wheel') wheels.push(g)
    else if (p === 'lightF') lf.push(g)
    else lr.push(g)
  }

  if (k === 'car' || k === 'taxi') {
    add('paint', box(4.4, 0.52, 1.82, 0, 0.47))
    add('paint', box(2.0, 0.1, 1.5, -0.15, 1.24)) // roof
    add('paint', box(0.2, 0.12, 0.28, 0.85, 1.02, 0.94)) // mirrors
    add('paint', box(0.2, 0.12, 0.28, 0.85, 1.02, -0.94))
    if (k === 'taxi') add('paint', box(0.55, 0.18, 0.3, 0, 1.38))
    add('glass', box(2.15, 0.5, 1.64, -0.12, 0.97))
    for (const sx of [1.42, -1.42]) for (const sz of [0.84, -0.84]) add('wheel', wheel(0.33, 0.24, sx, sz))
    for (const sz of [0.6, -0.6]) add('lightF', box(0.1, 0.15, 0.36, 2.2, 0.62, sz))
    for (const sz of [0.64, -0.64]) add('lightR', box(0.1, 0.15, 0.3, -2.2, 0.66, sz))
  } else if (k === 'van' || k === 'minibus') {
    const L = k === 'van' ? 4.9 : 5.6
    const H = k === 'van' ? 1.6 : 2.05
    const W = k === 'van' ? 1.92 : 2.0
    add('paint', box(L, H - 0.3, W, 0, (H - 0.3) / 2 + 0.3))
    add('paint', box(L - 0.3, 0.12, W - 0.14, 0, H + 0.06))
    add('paint', box(0.2, 0.12, 0.3, L / 2 - 0.6, H - 0.45, W / 2 + 0.08))
    add('paint', box(0.2, 0.12, 0.3, L / 2 - 0.6, H - 0.45, -W / 2 - 0.08))
    add('glass', box(L * 0.32, 0.55, W + 0.02, L * 0.26, H - 0.55))
    const r = k === 'van' ? 0.35 : 0.4
    for (const sx of [L * 0.33, -L * 0.3]) for (const sz of [W / 2 - 0.08, -W / 2 + 0.08]) add('wheel', wheel(r, 0.24, sx, sz))
    for (const sz of [W * 0.3, -W * 0.3]) add('lightF', box(0.1, 0.16, 0.3, L / 2 + 0.02, 0.66, sz))
    for (const sz of [W * 0.32, -W * 0.32]) add('lightR', box(0.1, 0.18, 0.26, -L / 2 - 0.02, 0.72, sz))
  } else if (k === 'bus') {
    add('paint', box(9.6, 1.7, 2.34, 0, 1.15))
    add('paint', box(9.3, 0.14, 2.2, 0, 2.07))
    add('glass', box(9.2, 0.78, 2.4, -0.1, 1.68))
    add('glass', box(0.1, 0.9, 2.1, 4.78, 1.62))
    for (const sx of [3.3, -3.0, -4.2]) for (const sz of [1.0, -1.0]) add('wheel', wheel(0.45, 0.3, sx, sz))
    for (const sz of [0.85, -0.85]) add('lightF', box(0.12, 0.2, 0.34, 4.84, 0.7, sz))
    for (const sz of [0.9, -0.9]) add('lightR', box(0.12, 0.24, 0.3, -4.84, 0.8, sz))
  } else if (k === 'truck') {
    add('paint', box(2.1, 1.55, 2.3, 2.45, 1.12))
    add('paint', box(4.6, 2.3, 2.36, -1.2, 1.55))
    add('paint', box(0.2, 0.14, 0.34, 3.3, 1.4, 1.2))
    add('paint', box(0.2, 0.14, 0.34, 3.3, 1.4, -1.2))
    add('glass', box(1.9, 0.5, 2.24, 2.4, 1.72))
    for (const sx of [2.6, -1.5, -2.8]) for (const sz of [1.02, -1.02]) add('wheel', wheel(0.46, 0.3, sx, sz))
    for (const sz of [0.85, -0.85]) add('lightF', box(0.12, 0.2, 0.32, 3.54, 0.72, sz))
    for (const sz of [0.9, -0.9]) add('lightR', box(0.12, 0.22, 0.28, -3.54, 0.8, sz))
  } else if (k === 'motorcycle') {
    add('paint', box(1.3, 0.36, 0.48, 0, 0.78))
    add('paint', box(0.7, 0.16, 0.42, -0.25, 1.0))
    add('paint', box(0.1, 0.5, 0.3, 0.7, 0.95)) // fork
    add('glass', box(0.3, 0.2, 0.34, 0.5, 1.12))
    add('wheel', wheel(0.33, 0.14, 0.72, 0))
    add('wheel', wheel(0.33, 0.14, -0.72, 0))
    add('lightF', box(0.12, 0.16, 0.2, 0.9, 1.05))
    add('lightR', box(0.1, 0.14, 0.2, -0.9, 0.95))
  } else {
    // emergency — van-based ambulance / response vehicle
    add('paint', box(5.4, 1.5, 1.96, 0, 1.05))
    add('paint', box(3.2, 0.7, 1.96, -0.9, 2.15))
    add('paint', box(0.2, 0.12, 0.3, 1.9, 1.3, 1.02))
    add('paint', box(0.2, 0.12, 0.3, 1.9, 1.3, -1.02))
    add('glass', box(1.8, 0.55, 1.9, 1.5, 1.6))
    add('glass', box(3.0, 0.5, 2.0, -0.9, 2.15))
    add('lightR', box(1.0, 0.16, 0.5, 0.4, 2.6)) // roof bar
    for (const sx of [1.75, -1.75]) for (const sz of [0.88, -0.88]) add('wheel', wheel(0.37, 0.26, sx, sz))
    for (const sz of [0.62, -0.62]) add('lightF', box(0.1, 0.16, 0.34, 2.72, 0.66, sz))
    for (const sz of [0.66, -0.66]) add('lightR', box(0.1, 0.16, 0.28, -2.72, 0.7, sz))
  }

  const merge = (arr: THREE.BufferGeometry[]) =>
    arr.length === 1 ? arr[0] : mergeGeometries(arr, false) ?? new THREE.BufferGeometry()
  return { paint: merge(paint), glass: merge(glass), wheel: merge(wheels), lightF: merge(lf), lightR: merge(lr) }
}

const KINDS: VehicleKind[] = ['car', 'taxi', 'bus', 'minibus', 'van', 'truck', 'motorcycle', 'emergency']

const paintMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.38, metalness: 0.42 })
const glassMat = new THREE.MeshStandardMaterial({ color: '#1d2831', roughness: 0.12, metalness: 0.7 })
const wheelMat = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.92 })
const lightFMat = new THREE.MeshStandardMaterial({ color: '#f2f5f8', emissive: '#fff3d0', emissiveIntensity: 0, roughness: 0.3 })
const lightRMat = new THREE.MeshStandardMaterial({ color: '#9e2f26', emissive: '#ff2a18', emissiveIntensity: 0, roughness: 0.4 })

export function VehicleLayer({ model }: { model: CityModel }) {
  const show = useCityStore((s) => s.showVehicles)

  const built = useMemo(() => {
    const partGeos = new Map<VehicleKind, Record<Part, THREE.BufferGeometry>>()
    for (const k of KINDS) partGeos.set(k, buildKindParts(k))

    // group vehicles per kind, remember slots for movers
    const byKind = new Map<VehicleKind, { v: Vehicle; slot: number }[]>()
    for (const k of KINDS) byKind.set(k, [])
    model.vehicles.forEach((v, i) => byKind.get(v.kind)!.push({ v, slot: i }))

    const meshes = new Map<VehicleKind, Record<Part, THREE.InstancedMesh>>()
    const movers: {
      v: Vehicle
      lineIdx: number
      dir: number
      speed: number
      t: number
      lane: number
      kind: VehicleKind
      slot: number // per-kind slot (index within kind group)
    }[] = []
    const slotMaps = new Map<VehicleKind, Map<number, number>>() // global veh index -> kind slot

    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const sc = new THREE.Vector3(1, 1, 1)
    const col = new THREE.Color()

    for (const k of KINDS) {
      const group = byKind.get(k)!
      const n = group.length
      const rec = partGeos.get(k)!
      const partMeshes = {} as Record<Part, THREE.InstancedMesh>
      const mats: Record<Part, THREE.InstancedMesh> = {
        paint: new THREE.InstancedMesh(rec.paint, paintMat, n),
        glass: new THREE.InstancedMesh(rec.glass, glassMat, n),
        wheel: new THREE.InstancedMesh(rec.wheel, wheelMat, n),
        lightF: new THREE.InstancedMesh(rec.lightF, lightFMat, n),
        lightR: new THREE.InstancedMesh(rec.lightR, lightRMat, n),
      }
      const slotMap = new Map<number, number>()
      group.forEach(({ v, slot }, i) => {
        slotMap.set(slot, i)
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), v.rot)
        p.set(v.x, v.y, v.z)
        m.compose(p, q, sc)
        for (const part of Object.keys(mats) as Part[]) mats[part].setMatrixAt(i, m)
        if (v.kind === 'taxi' || v.kind === 'emergency' || v.kind === 'car') {
          mats.paint.setColorAt(i, col.set(v.color))
        } else {
          mats.paint.setColorAt(i, col.set(v.color))
        }
        if (v.demo && !v.parked && v.y < 5) {
          const line = model.roads.length >= 0 ? model.roadLines[v.demo.lineIdx] : undefined
          if (line) {
            const lane = line.axis === 'x' ? v.z - line.coord : v.x - line.coord
            movers.push({ v, lineIdx: v.demo.lineIdx, dir: v.demo.dir, speed: v.demo.speed, t: v.demo.t, lane, kind: k, slot: i })
          }
        }
      })
      for (const part of Object.keys(mats) as Part[]) {
        const mesh = mats[part]
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
        mesh.castShadow = part === 'paint' || part === 'wheel'
        mesh.receiveShadow = false
        mesh.frustumCulled = false
        mesh.name = `veh-${k}-${part}`
        partMeshes[part] = mesh
      }
      meshes.set(k, partMeshes)
      slotMaps.set(k, slotMap)
    }

    // boats (kept from the previous implementation)
    const boatHulls: THREE.Matrix4[] = []
    const boatCabs: THREE.Matrix4[] = []
    for (const b of model.boats) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot)
      const len = b.kind === 'barge' ? 26 : b.kind === 'ferry' ? 18 : b.kind === 'sail' ? 11 : 14
      const w = b.kind === 'barge' ? 7 : b.kind === 'ferry' ? 5.5 : 4
      p.set(b.x, -1.15, b.z)
      sc.set(len, 1.6, w)
      m.compose(p, q, sc)
      boatHulls.push(m.clone())
      p.set(b.x, -0.2, b.z)
      sc.set(len * 0.4, b.kind === 'sail' ? 0.6 : 1.5, w * 0.7)
      m.compose(p, q, sc)
      boatCabs.push(m.clone())
    }
    sc.set(1, 1, 1)
    const boatHullMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 }),
      boatHulls.length,
    )
    boatHulls.forEach((mm, i) => boatHullMesh.setMatrixAt(i, mm))
    model.boats.forEach((b, i) => boatHullMesh.setColorAt(i, col.set(b.kind === 'barge' ? '#5a6167' : b.kind === 'ferry' ? '#e8eaec' : '#f2f3f4')))
    boatHullMesh.instanceMatrix.needsUpdate = true
    if (boatHullMesh.instanceColor) boatHullMesh.instanceColor.needsUpdate = true
    boatHullMesh.castShadow = true
    boatHullMesh.frustumCulled = false
    const boatCabMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: '#37424c', roughness: 0.35, metalness: 0.3 }),
      boatCabs.length,
    )
    boatCabs.forEach((mm, i) => boatCabMesh.setMatrixAt(i, mm))
    boatCabMesh.instanceMatrix.needsUpdate = true
    boatCabMesh.frustumCulled = false

    return { meshes, movers, boatHullMesh, boatCabMesh }
  }, [model])

  const stateRef = useRef<{
    axis: 'x' | 'z'
    coord: number
    js: number[]
    jIdxs: number[]
    zebras: [number, number][]
  }[]>([])
  useMemo(() => {
    stateRef.current = model.roadLines.map((l) => {
      const pairs = model.intersections
        .map((it, idx) => ({ j: l.axis === 'x' ? it.x : it.z, idx, hit: (l.axis === 'x' ? it.z : it.x) === l.coord }))
        .filter((p) => p.hit)
        .sort((a, b) => a.j - b.j)
      const js = pairs.map((p) => p.j)
      const jIdxs = pairs.map((p) => p.idx)
      // zebra crossings: crosswalk bars at ±21..34 m around every signalised
      // junction, plus the minor-street crossings beside E-W avenues
      // (zones mirror the markings drawn in RoadNetworkRenderer)
      const zebras: [number, number][] = []
      for (const j of js) zebras.push([j + 21, j + 34], [j - 34, j - 21])
      if (l.axis === 'z' && !l.major) {
        for (const m of model.roadLines) {
          if (!m.major || m.axis !== 'x') continue
          if (l.coord < m.from + 40 || l.coord > m.to - 40) continue
          if (m.coord < l.from || m.coord > l.to) continue
          zebras.push([m.coord + 21, m.coord + 34], [m.coord - 34, m.coord - 21])
        }
      }
      return { axis: l.axis, coord: l.coord, js, jIdxs, zebras }
    })
  }, [model])

  const dummy = useMemo(() => new THREE.Matrix4(), [])
  const vq = useMemo(() => new THREE.Quaternion(), [])
  const vp = useMemo(() => new THREE.Vector3(), [])
  const one = useMemo(() => new THREE.Vector3(1, 1, 1), [])
  const yAxis = useMemo(() => new THREE.Vector3(0, 1, 0), [])

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    // headlights glow at night
    lightFMat.emissiveIntensity = envState.night * 1.8
    lightRMat.emissiveIntensity = envState.night * 1.1
    if (!show || built.movers.length === 0) return
    const now = performance.now() / 1000
    const pedLive = now - crossFeed.t < 0.5
    for (const mv of built.movers) {
      const line = model.roadLines[mv.lineIdx]
      const st = stateRef.current[mv.lineIdx]
      if (!line || !st) continue
      let factor = 1

      // --- traffic rules: obey the signal at the junction ahead -------------
      let nd = Infinity
      let nk = -1
      for (let k = 0; k < st.js.length; k++) {
        const d = (st.js[k] - mv.t) * mv.dir
        if (d > 0 && d < nd) {
          nd = d
          nk = k
        }
      }
      let stopAlong: number | null = null
      if (nk >= 0) {
        const j = st.js[nk]
        // hold at the far edge of the zebra (34 m from the junction centre)
        const distToStop = nd - 34
        const state = approachState(st.jIdxs[nk], line.axis === 'z', now)
        const mustStop = state === 'red' || (state === 'amber' && distToStop > 14)
        if (mustStop) {
          if (distToStop > 0.4) {
            // ease to a stop before the crossing
            factor = Math.min(factor, Math.max(0, Math.min(1, distToStop / 26)))
            stopAlong = j - mv.dir * 34
          } else if (distToStop > -0.5) {
            factor = 0 // held at the stop line
          }
          // already inside the junction: keep moving to clear it
        } else {
          // green / amber-to-roll: gentle approach caution
          const d = Math.abs(mv.t - j)
          if (d < 42) factor = Math.min(factor, 0.3 + 0.7 * Math.max(0, (d - 12) / 30))
        }
      }

      // --- zebra crossings: crawl through, and yield to people in our lane --
      for (const [z0, z1] of st.zebras) {
        if (mv.t > z0 && mv.t < z1) factor = Math.min(factor, 0.42)
      }
      if (pedLive) {
        for (let k = 0; k < crossFeed.n; k++) {
          const alongP = line.axis === 'x' ? crossFeed.x[k] : crossFeed.z[k]
          const latP = (line.axis === 'x' ? crossFeed.z[k] : crossFeed.x[k]) - st.coord
          if (Math.abs(latP - mv.lane) > 3.4) continue
          const ahead = (alongP - mv.t) * mv.dir
          if (ahead > 0 && ahead < 18) {
            factor = 0
            break
          }
        }
      }

      const step = mv.speed * factor * dt * mv.dir
      let nt = mv.t + step
      if (
        stopAlong !== null &&
        (stopAlong - mv.t) * mv.dir > 0 &&
        (stopAlong - nt) * mv.dir <= 0
      ) {
        nt = stopAlong // never cross the stop line while signals say stop
      }
      mv.t = nt
      const lo = line.from + 14
      const hi = line.to - 14
      if (mv.t > hi) { mv.t = hi; mv.dir = -1 }
      if (mv.t < lo) { mv.t = lo; mv.dir = 1 }
      const x = line.axis === 'x' ? mv.t : line.coord + mv.lane
      const z = line.axis === 'x' ? line.coord + mv.lane : mv.t
      const yaw =
        line.axis === 'x'
          ? mv.dir > 0 ? 0 : Math.PI
          : mv.dir > 0 ? -Math.PI / 2 : Math.PI / 2
      vq.setFromAxisAngle(yAxis, yaw)
      vp.set(x, mv.v.y, z)
      dummy.compose(vp, vq, one)
      const parts = built.meshes.get(mv.kind)!
      for (const part of ['paint', 'glass', 'wheel', 'lightF', 'lightR'] as Part[]) {
        parts[part].setMatrixAt(mv.slot, dummy)
      }
    }
    for (const k of KINDS) {
      const parts = built.meshes.get(k)!
      for (const part of ['paint', 'glass', 'wheel', 'lightF', 'lightR'] as Part[]) {
        parts[part].instanceMatrix.needsUpdate = true
      }
    }
  })

  if (!show) return null

  return (
    <group>
      {KINDS.map((k) => {
        const parts = built.meshes.get(k)!
        return (
          <group key={k}>
            <primitive object={parts.paint} />
            <primitive object={parts.glass} />
            <primitive object={parts.wheel} />
            <primitive object={parts.lightF} />
            <primitive object={parts.lightR} />
          </group>
        )
      })}
      <primitive object={built.boatHullMesh} />
      <primitive object={built.boatCabMesh} />
    </group>
  )
}
