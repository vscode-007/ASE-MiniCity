import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { CityModel } from '../data/types'
import { junctionSeg } from './signalTiming'

// ---------------------------------------------------------------------------
// TrafficSignals — signalised junctions with vehicle heads (red/amber/green)
// and pedestrian boxes, running a simple 16 s demo cycle with per-junction
// phase offsets. Lamps are instanced and recoloured only on phase change.
// ---------------------------------------------------------------------------

const LAMP = {
  redOn: new THREE.Color('#ff4a44'),
  redOff: new THREE.Color('#48120f'),
  amberOn: new THREE.Color('#ffb32a'),
  amberOff: new THREE.Color('#4a3208'),
  greenOn: new THREE.Color('#3ee06a'),
  greenOff: new THREE.Color('#0e3d1e'),
  pedRedOn: new THREE.Color('#ff5a50'),
  pedRedOff: new THREE.Color('#48120f'),
  pedGreenOn: new THREE.Color('#43e08a'),
  pedGreenOff: new THREE.Color('#0e3d24'),
}

const box = (w: number, h: number, d: number, x: number, y: number, z = 0) => {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(x, y, z)
  return g
}

interface Signals {
  n: number
  /** approach list: travel dir, world pos, yaw */
  approaches: { tx: number; tz: number; px: number; pz: number; yaw: number; ns: boolean }[]
  /** junction index -> approach indices (3 or 4 depending on junction shape) */
  perJunction: number[][]
}

export function TrafficSignals({ model }: { model: CityModel }) {

  const built = useMemo(() => {
    const its = model.intersections
    const approaches: Signals['approaches'] = []
    const perJunction: number[][] = []
    for (const it of its) {
      // structured arms exist only where a road physically reaches the box
      const idxs: number[] = []
      for (const arm of it.arms) {
        const tx = arm.dirX
        const tz = arm.dirZ
        const rx = -tz
        const rz = tx
        // pole on the near-right corner of the approach, on the sidewalk
        const px = it.x - tx * 26 + rx * 12.5
        const pz = it.z - tz * 26 + rz * 12.5
        const yaw = Math.atan2(-tz, tx)
        idxs.push(approaches.length)
        approaches.push({ tx, tz, px, pz, yaw, ns: tx === 0 })
      }
      perJunction.push(idxs)
    }
    const n = its.length
    const na = approaches.length

    const poleGeo = box(0.15, 5.4, 0.15, 0, 2.7)
    const headGeo = mergeGeometries(
      [
        box(0.34, 1.18, 0.9, 0, 0, 0),
        box(0.5, 0.1, 1.0, -0.1, 0.62, 0), // hood
        // protective visor over each lamp
        box(0.16, 0.05, 0.3, 0.2, 0.49, 0),
        box(0.16, 0.05, 0.3, 0.2, 0.11, 0),
        box(0.16, 0.05, 0.3, 0.2, -0.27, 0),
      ],
      false,
    )!
    const pedGeo = box(0.28, 0.72, 0.5, 0, 0, 0)
    const lampGeo = new THREE.SphereGeometry(0.105, 8, 6)
    // pedestrian signal glyphs — a standing person and a walking person,
    // lit red/green in turn (the symbol itself is the display)
    const sphere = (r: number, x: number, y: number) => new THREE.SphereGeometry(r, 8, 6).translate(x, y, 0)
    const pedStandGeo = mergeGeometries(
      [
        sphere(0.05, 0, 0.14),
        box(0.035, 0.15, 0.085, 0, 0.03, 0),
        box(0.035, 0.13, 0.03, 0, -0.11, -0.024),
        box(0.035, 0.13, 0.03, 0, -0.11, 0.024),
      ],
      false,
    )!
    const pedWalkGeo = mergeGeometries(
      [
        sphere(0.05, 0.02, 0.14),
        box(0.035, 0.15, 0.085, 0.01, 0.03, 0),
        box(0.035, 0.14, 0.03, 0, 0, 0).rotateZ(0.55).translate(-0.03, -0.1, -0.026),
        box(0.035, 0.14, 0.03, 0, 0, 0).rotateZ(-0.45).translate(0.045, -0.1, 0.026),
      ],
      false,
    )!

    const mkInst = (geo: THREE.BufferGeometry, count: number, mat: THREE.Material, shadows = false) => {
      const m = new THREE.InstancedMesh(geo, mat, count)
      m.frustumCulled = false
      if (shadows) m.castShadow = true
      return m
    }
    const poleMat = new THREE.MeshStandardMaterial({ color: '#2f343a', roughness: 0.6, metalness: 0.55 })
    const headMat = new THREE.MeshStandardMaterial({ color: '#23272c', roughness: 0.7, metalness: 0.3 })
    const lampMat = new THREE.MeshBasicMaterial({ color: '#ffffff' })

    const poles = mkInst(poleGeo, na, poleMat, true)
    const heads = mkInst(headGeo, na, headMat, true)
    const pedBoxes = mkInst(pedGeo, na, headMat, true)
    const vehLamps = mkInst(lampGeo, na * 3, lampMat)
    const pedStand = mkInst(pedStandGeo, na, lampMat)
    const pedWalk = mkInst(pedWalkGeo, na, lampMat)

    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const one = new THREE.Vector3(1, 1, 1)
    approaches.forEach((a, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.yaw)
      // pole
      m.compose(p.set(a.px, 0.3, a.pz), q, one)
      poles.setMatrixAt(i, m)
      // head at pole top, shifted toward the carriageway (+X local)
      m.compose(p.set(a.px, 5.1, a.pz).add(new THREE.Vector3(Math.cos(a.yaw) * 0.55, 0, -Math.sin(a.yaw) * 0.55)), q, one)
      heads.setMatrixAt(i, m)
      // pedestrian box lower on the pole
      m.compose(p.set(a.px, 2.6, a.pz).add(new THREE.Vector3(Math.cos(a.yaw) * 0.3, 0, -Math.sin(a.yaw) * 0.3)), q, one)
      pedBoxes.setMatrixAt(i, m)
      // lamps: red, amber, green stacked on the head front (+X local)
      for (let k = 0; k < 3; k++) {
        const ly = 5.1 + [0.38, 0, -0.38][k]
        m.compose(
          p.set(a.px, ly, a.pz).add(new THREE.Vector3(Math.cos(a.yaw) * 0.74, 0, -Math.sin(a.yaw) * 0.74)),
          q,
          one,
        )
        vehLamps.setMatrixAt(i * 3 + k, m)
        vehLamps.setColorAt(i * 3 + k, LAMP.redOff)
      }
      // pedestrian glyphs on the box front: standing (red) over walking (green)
      const glyphYaw = q
      for (let k = 0; k < 2; k++) {
        const ly = 2.6 + [0.17, -0.17][k]
        m.compose(
          p.set(a.px, ly, a.pz).add(new THREE.Vector3(Math.cos(a.yaw) * 0.47, 0, -Math.sin(a.yaw) * 0.47)),
          glyphYaw,
          one,
        )
        const mesh = k === 0 ? pedStand : pedWalk
        mesh.setMatrixAt(i, m)
        mesh.setColorAt(i, k === 0 ? LAMP.pedRedOff : LAMP.pedGreenOff)
      }
    })

    const phase = new Int8Array(n) // segment index 0..3 (EWg, EWa, NSg, NSa) after axis mapping
    const lastSeg = new Int8Array(n).fill(-1)

    return { n, na, approaches, perJunction, poles, heads, pedBoxes, vehLamps, pedStand, pedWalk, phase, lastSeg, its }
  }, [model])

  useFrame(() => {
    const t = performance.now() / 1000
    let dirtyVeh = false
    let dirtyPed = false
    for (let i = 0; i < built.n; i++) {
      // shared cycle maths with VehicleLayer demo drivers (signalTiming.ts)
      const seg = junctionSeg(i, t)
      if (built.lastSeg[i] === seg) continue
      built.lastSeg[i] = seg
      const ewGreen = seg === 0
      const ewAmber = seg === 1
      const nsGreen = seg === 2
      const nsAmber = seg === 3
      for (const ai of built.perJunction[i]) {
        const a = built.approaches[ai]
        const green = a.ns ? nsGreen : ewGreen
        const amber = a.ns ? nsAmber : ewAmber
        built.vehLamps.setColorAt(ai * 3 + 0, green || amber ? LAMP.redOff : LAMP.redOn)
        built.vehLamps.setColorAt(ai * 3 + 1, amber ? LAMP.amberOn : LAMP.amberOff)
        built.vehLamps.setColorAt(ai * 3 + 2, green ? LAMP.greenOn : LAMP.greenOff)
        // pedestrians cross when their parallel traffic has red
        const pedGreen = a.ns ? !nsGreen && !nsAmber : !ewGreen && !ewAmber
        built.pedStand.setColorAt(ai, pedGreen ? LAMP.pedRedOff : LAMP.pedRedOn)
        built.pedWalk.setColorAt(ai, pedGreen ? LAMP.pedGreenOn : LAMP.pedGreenOff)
        dirtyVeh = true
        dirtyPed = true
      }
    }
    if (dirtyVeh) built.vehLamps.instanceColor!.needsUpdate = true
    if (dirtyPed) built.pedStand.instanceColor!.needsUpdate = true
    if (dirtyPed) built.pedWalk.instanceColor!.needsUpdate = true
  })

  // one-shot colour init
  useMemo(() => {
    if (built.vehLamps.instanceColor) built.vehLamps.instanceColor.needsUpdate = true
    if (built.pedStand.instanceColor) built.pedStand.instanceColor.needsUpdate = true
    if (built.pedWalk.instanceColor) built.pedWalk.instanceColor.needsUpdate = true
  }, [built])

  return (
    <group>
      <primitive object={built.poles} />
      <primitive object={built.heads} />
      <primitive object={built.pedBoxes} />
      <primitive object={built.vehLamps} />
      <primitive object={built.pedStand} />
      <primitive object={built.pedWalk} />
    </group>
  )
}
