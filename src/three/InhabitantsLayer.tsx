import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { useCityStore } from '../store/useCityStore'
import type { CityModel, Person, PersonRole } from '../data/types'
import { crossFeed, pedWalk, vehFeed } from './signalTiming'
import { getSimPositions } from '../sim/simClient'

// ---------------------------------------------------------------------------
// InhabitantsLayer — populated streets from the first frame.
//
// Characters are assembled from anatomical parts (head with face features,
// torso, arms with elbows, hands, legs with knees, feet, hair) rendered as a
// handful of InstancedMeshes. Each resident gets its own colours, proportions
// and behaviour (walking, waiting, talking, phone, sitting, crossing) with a
// distance-driven pose update rate so the whole population stays cheap.
// ---------------------------------------------------------------------------

type PartName =
  | 'torso' | 'hips' | 'head' | 'hair' | 'faceSkin' | 'faceDark'
  | 'upperArm' | 'lowerArm' | 'hand'
  | 'upperLeg' | 'lowerLeg' | 'foot'
  | 'bag' | 'hardhat' | 'cap'

const box = (w: number, h: number, d: number, x: number, y: number, z = 0) => {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(x, y, z)
  return g
}

/** All geometries pivot at their joint: y 0 = joint, limbs extend downward. */
function buildPartGeometries(): Record<PartName, THREE.BufferGeometry> {
  const cyl = (rTop: number, rBot: number, h: number, y: number, seg = 8, zScale = 1) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg)
    if (zScale !== 1) g.scale(1, 1, zScale)
    g.translate(0, y, 0)
    return g
  }
  const sph = (r: number, y: number, sx = 1, sy = 1, sz = 1) => {
    const g = new THREE.SphereGeometry(r, 10, 8)
    g.scale(sx, sy, sz)
    g.translate(0, y, 0)
    return g
  }

  // torso — hips at 0, shoulders at 0.5 (elliptical chest + abdomen)
  const chest = cyl(0.165, 0.15, 0.3, 0.35, 10, 1.35)
  const abdomen = cyl(0.14, 0.13, 0.24, 0.1, 10, 1.3)
  const shoulderCap = sph(0.115, 0.47, 1.9, 0.75, 1.15)
  const torso = mergeGeometries([chest, abdomen, shoulderCap], false)!

  const hips = mergeGeometries([cyl(0.15, 0.145, 0.16, -0.07, 10, 1.25)], false)!

  // head pivots at the neck base (top of torso, local y 0)
  const headGeo = sph(0.115, 0.145, 1.06, 1.18, 0.98)
  const jaw = box(0.13, 0.075, 0.13, 0.035, 0.07)
  const head = mergeGeometries([headGeo, jaw], false)!

  // hair cap (pivot at neck)
  const hairTop = new THREE.SphereGeometry(0.124, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.62)
  hairTop.scale(1.05, 1.2, 1.02)
  hairTop.translate(0, 0.15, 0)
  const hairBack = box(0.09, 0.15, 0.18, -0.055, 0.1)
  const hair = mergeGeometries([hairTop, hairBack], false)!

  // face details (pivot at neck) — forward = +X
  const neck = cyl(0.052, 0.058, 0.1, 0.02, 8)
  const nose = box(0.04, 0.045, 0.032, 0.113, 0.15)
  const earL = sph(0.028, 0.15, 0.7, 1.2, 0.55)
  earL.translate(0.005, 0, 0.108)
  const earR = earL.clone()
  earR.translate(0, 0, -0.216)
  const faceSkin = mergeGeometries([neck, nose, earL, earR], false)!

  const eyeL = box(0.026, 0.03, 0.034, 0.104, 0.175, 0.041)
  const eyeR = box(0.026, 0.03, 0.034, 0.104, 0.175, -0.041)
  const browL = box(0.028, 0.013, 0.043, 0.106, 0.204, 0.042)
  const browR = box(0.028, 0.013, 0.043, 0.106, 0.204, -0.042)
  const mouth = box(0.028, 0.016, 0.05, 0.107, 0.105)
  const faceDark = mergeGeometries([eyeL, eyeR, browL, browR, mouth], false)!

  // arms — rounded deltoid at the shoulder, tapered cylinders
  const upperArm = mergeGeometries(
    [cyl(0.052, 0.046, 0.3, -0.15, 8), sph(0.068, -0.02, 1, 0.9, 1)],
    false,
  )!
  const lowerArm = cyl(0.045, 0.04, 0.28, -0.14, 8)
  const hand = mergeGeometries([sph(0.05, -0.045, 0.75, 1.25, 0.55)], false)!

  // legs — tapered cylinders with a slight thigh mass
  const upperLeg = mergeGeometries(
    [cyl(0.078, 0.064, 0.44, -0.22, 8), sph(0.085, -0.04, 1, 1, 1)],
    false,
  )!
  const lowerLeg = cyl(0.06, 0.05, 0.42, -0.21, 8)
  const foot = mergeGeometries([box(0.22, 0.075, 0.1, 0.045, -0.04), sph(0.05, -0.04, 1.1, 0.7, 0.9)], false)!
  // move the toe sphere forward
  foot.translate(0.04, 0, 0)

  // accessories (pivot at neck so they follow the head)
  const bagBody = box(0.1, 0.22, 0.25, 0, -0.5, 0.35)
  const bagHandle = box(0.035, 0.09, 0.15, 0, -0.35, 0.31)
  const bag = mergeGeometries([bagBody, bagHandle], false)!
  const hardhatDome = new THREE.SphereGeometry(0.135, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.55)
  hardhatDome.translate(0, 0.235, 0)
  const hardhatBrim = new THREE.CylinderGeometry(0.16, 0.16, 0.02, 10)
  hardhatBrim.translate(0, 0.23, 0)
  const hardhat = mergeGeometries([hardhatDome, hardhatBrim], false)!
  const capTop = new THREE.SphereGeometry(0.125, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.5)
  capTop.translate(0, 0.23, 0)
  const capBrim = box(0.11, 0.018, 0.13, 0.13, 0.235)
  const cap = mergeGeometries([capTop, capBrim], false)!

  return {
    torso, hips, head, hair, faceSkin, faceDark,
    upperArm, lowerArm, hand, upperLeg, lowerLeg, foot,
    bag, hardhat, cap,
  }
}

// ---- palettes --------------------------------------------------------------
const SKINS = ['#f2c9a2', '#eab98f', '#dca578', '#c98d5f', '#a8703f', '#8a5a38', '#6d4630']
const HAIRS = ['#241c18', '#3d2b1e', '#5f4226', '#8a6534', '#c9a94e', '#8b8b8b', '#c9c9c9', '#6e3f2a']
const SHOES = ['#1e2126', '#33383f', '#4f4238', '#dfe2e5', '#5c2f2f']
const PANTS = ['#2f3540', '#3a4048', '#4a4a52', '#5a5148', '#2a3a4a', '#6b6459', '#23262b']

const SHIRTS_BY_ROLE: Record<PersonRole, string[]> = {
  business: ['#2e3944', '#3a3f4b', '#23272e', '#4a4438', '#333a4d'],
  office: ['#cfd6dc', '#b8c4cc', '#9fb0bc', '#d8d3c8', '#aebfc9'],
  casual: ['#c96a4e', '#5e86b0', '#7ba05b', '#d9b44a', '#8f6fa8', '#d8d0c4', '#4f6d7a', '#b0574f'],
  student: ['#31465e', '#7a3b3b', '#3e5e46', '#54506e', '#8a4a2f'],
  work: ['#4a6fa5', '#3f6b52', '#6b5a3f', '#556070'],
  construction: ['#e8a13a', '#d9d032', '#e07830'],
  medical: ['#e8eef0', '#d5e6e4', '#b8d4d0', '#9fc9c4'],
  security: ['#39424e', '#2c333c', '#444d59'],
  retail: ['#a83f3f', '#3f6ba8', '#3f8a5f', '#8a3fa8', '#c98a2f'],
  sport: ['#e05a7a', '#4aa8e0', '#e0a83a', '#5ae09a', '#7a5ae0'],
}
const PANTS_BY_ROLE: Record<PersonRole, string[]> = {
  business: ['#262b33', '#2a2e36', '#31353d'],
  office: ['#3a4048', '#2f3540', '#4a4a52'],
  casual: PANTS,
  student: ['#2f3540', '#3a4048', '#444038'],
  work: ['#4a5560', '#3f4a52', '#555044'],
  construction: ['#5a5240', '#4a4638', '#6b6459'],
  medical: ['#cfd6dc', '#9fb0bc', '#d5e6e4'],
  security: ['#23262b', '#2f3540'],
  retail: ['#2f3540', '#3a4048', '#4a4a52'],
  sport: ['#2a2f36', '#3a4048', '#dfe2e5'],
}
const BAG_COLORS = ['#5a4632', '#3a3f45', '#6b5a4a', '#2f3540', '#7a6a52']

interface Runtime {
  mode: Person['mode']
  role: PersonRole
  seed: number
  ax: number; az: number; bx: number; bz: number
  speed: number
  // walk state
  x: number; z: number; rot: number
  dist: number
  towardB: boolean
  /** crossing pedestrian held at the kerb or pausing for traffic */
  held: boolean
  /** render scale (1 visible, 0 indoors/hidden) — eased toward target */
  scaleK: number
  /** sim-driven: currently on a zebra crossing (for VehicleLayer yield feed) */
  onCrossingSim: boolean
}

/**
 * True when a moving vehicle is within 11 m and heading for this point.
 * Stopped / yielding traffic never blocks (speed gate) — so a car braking
 * for the pedestrian cannot deadlock against them.
 */
function vehThreat(x: number, z: number, t: number): boolean {
  if (t - vehFeed.t > 0.5) return false
  for (let k = 0; k < vehFeed.n; k++) {
    const ddx = x - vehFeed.x[k]
    const ddz = z - vehFeed.z[k]
    const d2 = ddx * ddx + ddz * ddz
    if (d2 > 121) continue
    if (vehFeed.v[k] < 1.2) continue
    if (ddx * vehFeed.dx[k] + ddz * vehFeed.dz[k] > 0) return true
  }
  return false
}

const _q = new THREE.Quaternion()
const _v = new THREE.Vector3()
const _s = new THREE.Vector3()
const _M = new THREE.Matrix4()
const _L = new THREE.Matrix4()
const _R = new THREE.Matrix4()
const _Y = new THREE.Vector3(0, 1, 0)

/** parent · T(px,py,pz) · Ry(ry) · Rz(rz) → result in _M (callers copy out). */
function pivot(parent: THREE.Matrix4, px: number, py: number, pz: number, rz: number, ry = 0): THREE.Matrix4 {
  _L.makeTranslation(px, py, pz)
  if (ry !== 0) {
    _R.makeRotationY(ry)
    _L.multiply(_R)
  }
  if (rz !== 0) {
    _R.makeRotationZ(rz)
    _L.multiply(_R)
  }
  _M.multiplyMatrices(parent, _L)
  return _M
}

function posePerson(rt: Runtime, t: number, out: Record<PartName, THREE.Matrix4[]>, slot: number, root: THREE.Matrix4) {
  const hipY = rt.mode === 'sit' ? 0.52 : 0.95
  let bob = 0
  let legL = 0, legR = 0, kneeL = 0, kneeR = 0
  let armL = 0.05, armR = -0.05, elbowL = 0.18, elbowR = 0.18
  let lean = 0.02, headYaw = 0, headPitch = 0

  const ph = (rt.dist / 1.4) * Math.PI * 2 + rt.seed

  // a crossing pedestrian waiting at the kerb (or paused for traffic) stands
  // in the idle pose instead of marching in place
  const poseMode: string = rt.mode === 'cross' && rt.held ? 'idle' : rt.mode
  switch (poseMode) {
    case 'walk':
    case 'cross':
    case 'enter': {
      legL = Math.sin(ph) * 0.52
      legR = Math.sin(ph + Math.PI) * 0.52
      kneeL = Math.max(0, Math.sin(ph + Math.PI * 0.65)) * 0.85
      kneeR = Math.max(0, Math.sin(ph + Math.PI * 1.65)) * 0.85
      armL = Math.sin(ph + Math.PI) * 0.38
      armR = Math.sin(ph) * 0.38
      elbowL = 0.3 + Math.max(0, Math.sin(ph + Math.PI)) * 0.3
      elbowR = 0.3 + Math.max(0, Math.sin(ph)) * 0.3
      lean = 0.06
      bob = Math.abs(Math.sin(ph)) * 0.03
      headYaw = Math.sin(ph * 0.5) * 0.06
      break
    }
    case 'sit': {
      legL = 1.42; legR = 1.38
      kneeL = -1.4; kneeR = -1.36
      armL = -0.55; armR = -0.5
      elbowL = 1.05; elbowR = 1.0
      lean = -0.06
      headPitch = 0.12
      bob = Math.sin(t * 1.1 + rt.seed) * 0.008
      break
    }
    case 'phone': {
      armR = -1.62
      elbowR = 1.55
      armL = 0.08
      lean = 0.03
      headPitch = 0.2
      headYaw = -0.18
      legL = 0.05; legR = -0.05
      bob = Math.sin(t * 0.9 + rt.seed) * 0.01
      break
    }
    case 'talk': {
      armR = -0.45 + Math.sin(t * 2.1 + rt.seed) * 0.28
      elbowR = 1.0 + Math.sin(t * 2.6 + rt.seed) * 0.35
      armL = -0.12
      elbowL = 0.5
      headPitch = Math.sin(t * 1.5 + rt.seed) * 0.09
      headYaw = Math.sin(t * 0.8 + rt.seed) * 0.14
      legL = 0.05; legR = -0.06
      bob = Math.sin(t * 1.2 + rt.seed) * 0.012
      break
    }
    default: {
      const sway = Math.sin(t * 0.55 + rt.seed)
      armL = 0.06 + sway * 0.05
      armR = -0.06 + sway * 0.05
      legL = 0.04 + sway * 0.03
      legR = -0.05
      headYaw = Math.sin(t * 0.32 + rt.seed * 2) * 0.55
      headPitch = Math.sin(t * 0.47 + rt.seed) * 0.06
      lean = 0.015 + sway * 0.012
      bob = sway * 0.008
    }
  }

  // root: position + yaw + per-person proportions
  const sw = 0.94 + ((rt.seed * 13.7) % 1) * 0.14
  const sh = 0.93 + ((rt.seed * 7.3) % 1) * 0.16
  _q.setFromAxisAngle(_Y, rt.rot)
  root.compose(_v.set(rt.x, bob, rt.z), _q, _s.set(sw * rt.scaleK, sh * rt.scaleK, sw * rt.scaleK))

  // legs (pivot chain: hip → knee → ankle)
  for (const side of [-1, 1] as const) {
    const legA = side === -1 ? legL : legR
    const kneeA = side === -1 ? kneeL : kneeR
    const li = slot * 2 + (side === -1 ? 0 : 1)
    out.upperLeg[li].copy(pivot(root, 0, hipY, side * 0.095, legA))
    out.lowerLeg[li].copy(pivot(out.upperLeg[li], 0, -0.44, 0, kneeA))
    out.foot[li].copy(
      pivot(out.lowerLeg[li], 0, -0.42, 0, -kneeA + (rt.mode === 'sit' ? 1.4 : 0.06)),
    )
  }

  // torso, hips, head chain (reuse per-slot matrices as chain bases)
  out.torso[slot].copy(pivot(root, 0, hipY, 0, lean))
  const torso = out.torso[slot]
  out.hips[slot].copy(pivot(root, 0, hipY, 0, 0))
  out.head[slot].copy(pivot(torso, 0, 0.5, 0, headPitch, headYaw))
  const head = out.head[slot]
  out.hair[slot].copy(head)
  out.faceSkin[slot].copy(head)
  out.faceDark[slot].copy(head)

  // arms (shoulders)
  for (const side of [-1, 1] as const) {
    const armA = side === -1 ? armL : armR
    const elbowA = side === -1 ? elbowL : elbowR
    const li = slot * 2 + (side === -1 ? 0 : 1)
    out.upperArm[li].copy(pivot(torso, 0, 0.45, side * 0.21, armA))
    out.lowerArm[li].copy(pivot(out.upperArm[li], 0, -0.3, 0, elbowA))
    out.hand[li].copy(pivot(out.lowerArm[li], 0, -0.28, 0, 0.1))
  }
}

export function InhabitantsLayer({ model }: { model: CityModel }) {
  const show = useCityStore((s) => s.showInhabitants)
  const camera = useThree((s) => s.camera)

  const built = useMemo(() => {
    const geos = buildPartGeometries()
    const people = model.people
    const n = people.length

    // accessory subsets
    const bagIdx: number[] = []
    const hatIdx: number[] = []
    const capIdx: number[] = []
    people.forEach((p, i) => {
      const r = (i * 2654435761) % 1000 / 1000
      if (r < 0.24) bagIdx.push(i)
      if (p.role === 'construction' && r < 0.85) hatIdx.push(i)
      else if ((p.role === 'work' || p.role === 'security') && r > 0.7) capIdx.push(i)
      else if (p.role === 'sport' && r > 0.82) capIdx.push(i)
    })

    const mk = (geo: THREE.BufferGeometry, count: number, mat?: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(
        geo,
        mat ??
          new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.82, metalness: 0.02 }),
        count,
      )
      mesh.castShadow = true
      mesh.receiveShadow = false
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      return mesh
    }

    const meshes: Record<PartName, THREE.InstancedMesh> = {
      torso: mk(geos.torso, n),
      hips: mk(geos.hips, n),
      head: mk(geos.head, n),
      hair: mk(geos.hair, n),
      faceSkin: mk(geos.faceSkin, n),
      faceDark: mk(geos.faceDark, n, new THREE.MeshStandardMaterial({ color: '#2b2320', roughness: 0.6 })),
      upperArm: mk(geos.upperArm, n * 2),
      lowerArm: mk(geos.lowerArm, n * 2),
      hand: mk(geos.hand, n * 2),
      upperLeg: mk(geos.upperLeg, n * 2),
      lowerLeg: mk(geos.lowerLeg, n * 2),
      foot: mk(geos.foot, n * 2),
      bag: mk(geos.bag, Math.max(1, bagIdx.length)),
      hardhat: mk(geos.hardhat, Math.max(1, hatIdx.length)),
      cap: mk(geos.cap, Math.max(1, capIdx.length)),
    }

    // per-person colours
    const col = new THREE.Color()
    const rOf = (i: number, m: number) => (Math.sin(i * 12.9898 + m * 78.233) * 43758.5453) % 1
    const pick = (arr: string[], i: number, m: number) => arr[Math.floor(Math.abs(rOf(i, m)) * arr.length) % arr.length]

    people.forEach((p, i) => {
      const skin = pick(SKINS, i, 1)
      const hairC = pick(HAIRS, i, 2)
      const shirt = pick(SHIRTS_BY_ROLE[p.role] ?? SHIRTS_BY_ROLE.casual, i, 3)
      const pants = pick(PANTS_BY_ROLE[p.role] ?? PANTS, i, 4)
      const shoe = pick(SHOES, i, 5)
      meshes.torso.setColorAt(i, col.set(shirt))
      meshes.upperArm.setColorAt(i * 2, col.set(shirt))
      meshes.upperArm.setColorAt(i * 2 + 1, col.set(shirt))
      meshes.lowerArm.setColorAt(i * 2, col.set(shirt))
      meshes.lowerArm.setColorAt(i * 2 + 1, col.set(shirt))
      meshes.hand.setColorAt(i * 2, col.set(skin))
      meshes.hand.setColorAt(i * 2 + 1, col.set(skin))
      meshes.hips.setColorAt(i, col.set(pants))
      meshes.upperLeg.setColorAt(i * 2, col.set(pants))
      meshes.upperLeg.setColorAt(i * 2 + 1, col.set(pants))
      meshes.lowerLeg.setColorAt(i * 2, col.set(pants))
      meshes.lowerLeg.setColorAt(i * 2 + 1, col.set(pants))
      meshes.foot.setColorAt(i * 2, col.set(shoe))
      meshes.foot.setColorAt(i * 2 + 1, col.set(shoe))
      meshes.head.setColorAt(i, col.set(skin))
      meshes.faceSkin.setColorAt(i, col.set(skin))
      meshes.hair.setColorAt(i, col.set(hairC))
    })
    bagIdx.forEach((pi, k) => meshes.bag.setColorAt(k, col.set(pick(BAG_COLORS, pi, 6))))
    hatIdx.forEach((_, k) => meshes.hardhat.setColorAt(k, col.set('#e8c33a')))
    capIdx.forEach((pi, k) => meshes.cap.setColorAt(k, col.set(pick(['#31465e', '#7a3b3b', '#23262b', '#3f6ba8'], pi, 7))))

    // runtime state
    const rt: Runtime[] = people.map((p, i) => ({
      mode: p.mode,
      role: p.role,
      seed: p.seed ?? (i % 17) * 0.37,
      ax: p.ax ?? p.x,
      az: p.az ?? p.z,
      bx: p.bx ?? p.x,
      bz: p.bz ?? p.z,
      speed: p.speed ?? 1.3,
      x: p.x,
      z: p.z,
      rot: p.rot,
      dist: (i % 7) * 0.4,
      towardB: true,
      held: false,
      scaleK: 1,
      onCrossingSim: false,
    }))

    // accessory slot maps
    const bagSlot = new Map<number, number>()
    bagIdx.forEach((pi, k) => bagSlot.set(pi, k))
    const hatSlot = new Map<number, number>()
    hatIdx.forEach((pi, k) => hatSlot.set(pi, k))
    const capSlot = new Map<number, number>()
    capIdx.forEach((pi, k) => capSlot.set(pi, k))

    // start hidden accessories far below ground until posed
    const hide = new THREE.Matrix4().makeTranslation(0, -500, 0)
    meshes.bag.setMatrixAt(0, hide)
    meshes.hardhat.setMatrixAt(0, hide)
    meshes.cap.setMatrixAt(0, hide)

    // crossing pedestrians feed the demo-traffic yield check (signalTiming)
    const crossIdx: number[] = []
    rt.forEach((r, i) => {
      if (r.mode === 'cross') crossIdx.push(i)
    })
    // per-crossing signal metadata: nearest junction + which road is crossed
    const crossJ = new Int32Array(rt.length).fill(-1)
    const crossNs = new Uint8Array(rt.length)
    rt.forEach((r, i) => {
      if (r.mode !== 'cross') return
      const mx = (r.ax + r.bx) / 2
      const mz = (r.az + r.bz) / 2
      let bi = -1
      let bd = Infinity
      model.intersections.forEach((it, k) => {
        const d = Math.hypot(mx - it.x, mz - it.z)
        if (d < bd) {
          bd = d
          bi = k
        }
      })
      crossJ[i] = bi
      // walking across x spans an N-S road; walking across z spans an E-W road
      crossNs[i] = Math.abs(r.bx - r.ax) > 0.5 ? 1 : 0
    })

    return { meshes, rt, bagSlot, hatSlot, capSlot, n, crossIdx, crossJ, crossNs }
  }, [model])

  // pose scratch
  const scratch = useMemo(() => {
    const out = {} as Record<PartName, THREE.Matrix4[]>
    for (const k of Object.keys(built.meshes) as PartName[]) {
      const count = built.meshes[k].count
      out[k] = Array.from({ length: count }, () => new THREE.Matrix4())
    }
    return out
  }, [built])
  const rootScratch = useMemo(() => new THREE.Matrix4(), [])
  const hidden = useMemo(() => new THREE.Matrix4().makeTranslation(0, -500, 0), [])
  const frameRef = useRef(0)

  // automation surface: crossing-pedestrian state for acceptance scripts
  useEffect(() => {
    const w = window as unknown as { __mc?: Record<string, unknown> }
    w.__mc = w.__mc || {}
    w.__mc.crossState = () =>
      built.crossIdx.map((pi) => {
        const rt = built.rt[pi]
        return { x: rt.x, z: rt.z, held: rt.held, ax: rt.ax, az: rt.az, bx: rt.bx, bz: rt.bz, j: built.crossJ[pi], ns: built.crossNs[pi] }
      })
    return () => {
      if (w.__mc) delete w.__mc.crossState
    }
  }, [built])

  useFrame((_, rawDt) => {
    if (!show) return
    const dt = Math.min(rawDt, 0.05)
    const t = performance.now() / 1000
    frameRef.current++
    const camPos = camera.position
    const frame = frameRef.current

    // Phase 2: positions/poses come from the autonomous simulation core when
    // connected; the legacy client-side walkers remain as a fallback.
    const simP = getSimPositions()
    const simActive = simP !== null && simP.length === built.n * 6
    for (let i = 0; i < built.n; i++) {
      const rt = built.rt[i]
      if (simActive && simP) {
        const b6 = i * 6
        const tx = simP[b6]
        const tz = simP[b6 + 1]
        const th = simP[b6 + 2]
        const pose = simP[b6 + 3]
        const vis = simP[b6 + 4]
        const onX = simP[b6 + 5]
        const k = 1 - Math.exp(-7 * dt)
        const px = rt.x
        const pz = rt.z
        rt.x += (tx - rt.x) * k
        rt.z += (tz - rt.z) * k
        rt.dist += Math.hypot(rt.x - px, rt.z - pz)
        let dth = th - rt.rot
        while (dth > Math.PI) dth -= Math.PI * 2
        while (dth < -Math.PI) dth += Math.PI * 2
        rt.rot += dth * Math.min(1, 6 * dt)
        rt.mode = pose === 0 ? 'walk' : pose === 2 ? 'talk' : pose === 3 ? 'sit' : 'idle'
        rt.held = pose === 1
        rt.onCrossingSim = onX > 0.5
        rt.scaleK += ((vis > 0.5 ? 1 : 0) - rt.scaleK) * Math.min(1, 8 * dt)
      } else if (rt.mode === 'walk' || rt.mode === 'cross' || rt.mode === 'enter') {
        // legacy ping-pong walkers — used only when the sim server is down
        const tx = rt.towardB ? rt.bx : rt.ax
        const tz = rt.towardB ? rt.bz : rt.az
        const dx = tx - rt.x
        const dz = tz - rt.z
        const d = Math.hypot(dx, dz)
        let held = false
        if (rt.mode === 'cross') {
          const j = built.crossJ[i]
          const mayGo =
            j >= 0 &&
            pedWalk(j, built.crossNs[i] === 1, t) &&
            !vehThreat(rt.x, rt.z, t)
          const distA = Math.hypot(rt.x - rt.ax, rt.z - rt.az)
          const distB = Math.hypot(rt.x - rt.bx, rt.z - rt.bz)
          const atEnd = distA < 0.5 || distB < 0.5
          if (d < 0.35) {
            // arrived at a kerb: only turn around when the walk phase is on
            if (!mayGo) {
              held = true
            } else {
              rt.towardB = !rt.towardB
            }
          } else if (atEnd && !mayGo) {
            held = true // waiting at the kerb for the signal
          } else if (!atEnd && vehThreat(rt.x, rt.z, t)) {
            held = true // on the crossing with a vehicle closing — pause
          }
          if (held) {
            // stand facing the crossing they are about to use
            const fx = (rt.towardB ? rt.ax : rt.bx) - rt.x
            const fz = (rt.towardB ? rt.az : rt.bz) - rt.z
            if (fx !== 0 || fz !== 0) rt.rot = Math.atan2(-fz, fx)
          }
        }
        rt.held = held
        if (!held) {
          if (d < 0.35) {
            rt.towardB = !rt.towardB
          } else {
            const step = rt.speed * dt
            const move = Math.min(step, d)
            rt.x += (dx / d) * move
            rt.z += (dz / d) * move
            rt.dist += move
            rt.rot = Math.atan2(-dz, dx)
          }
        }
      }

      // LOD: nearby every frame, mid every 2nd, far every 4th
      const cdx = rt.x - camPos.x
      const cdz = rt.z - camPos.z
      const camDist = Math.hypot(cdx, cdz)
      if (camDist > 2600) continue
      const stride = camDist < 420 ? 1 : camDist < 1100 ? 2 : 4
      if (frame % stride !== i % stride) continue

      posePerson(rt, t, scratch, i, rootScratch)

    }

    // publish live crossing-pedestrian positions for VehicleLayer yielding
    if (simActive) {
      if (crossFeed.x.length !== built.n) {
        crossFeed.x = new Float32Array(built.n)
        crossFeed.z = new Float32Array(built.n)
      }
      let m = 0
      for (let i = 0; i < built.n; i++) {
        const rp = built.rt[i]
        if (rp.onCrossingSim && rp.scaleK > 0.4) {
          crossFeed.x[m] = rp.x
          crossFeed.z[m] = rp.z
          m++
        }
      }
      crossFeed.n = m
    } else {
      if (crossFeed.x.length !== built.crossIdx.length) {
        crossFeed.x = new Float32Array(built.crossIdx.length)
        crossFeed.z = new Float32Array(built.crossIdx.length)
      }
      for (let k = 0; k < built.crossIdx.length; k++) {
        const rp = built.rt[built.crossIdx[k]]
        crossFeed.x[k] = rp.x
        crossFeed.z[k] = rp.z
      }
      crossFeed.n = built.crossIdx.length
    }
    crossFeed.t = t

    // write matrices (posePerson already filled scratch arrays)
    for (const k of Object.keys(built.meshes) as PartName[]) {
      const mesh = built.meshes[k]
      const arr = scratch[k]
      if (k === 'bag' || k === 'hardhat' || k === 'cap') continue // handled below
      for (let s = 0; s < arr.length; s++) mesh.setMatrixAt(s, arr[s])
      mesh.instanceMatrix.needsUpdate = true
    }

    // accessories: follow their owner's head; unused slots stay hidden
    const bagArr = scratch.bag
    for (let s = 0; s < built.meshes.bag.count; s++) bagArr[s].copy(hidden)
    for (const [pi, s] of built.bagSlot) bagArr[s].copy(scratch.head[pi])
    built.meshes.bag.instanceMatrix.needsUpdate = true

    const hatArr = scratch.hardhat
    for (let s = 0; s < built.meshes.hardhat.count; s++) hatArr[s].copy(hidden)
    for (const [pi, s] of built.hatSlot) hatArr[s].copy(scratch.head[pi])
    built.meshes.hardhat.instanceMatrix.needsUpdate = true

    const capArr = scratch.cap
    for (let s = 0; s < built.meshes.cap.count; s++) capArr[s].copy(hidden)
    for (const [pi, s] of built.capSlot) capArr[s].copy(scratch.head[pi])
    built.meshes.cap.instanceMatrix.needsUpdate = true
  })

  // dev/verification hook: rendered-resident state (Phase 2 §19 acceptance)
  useEffect(() => {
    const w = window as unknown as { __mc?: Record<string, unknown> }
    w.__mc = w.__mc ?? {}
    w.__mc.inhabitantState = () => {
      let hidden = 0
      let moving = 0
      let checksum = 0
      for (const rt of built.rt) {
        if (rt.scaleK < 0.5) hidden++
        if (rt.mode === 'walk') moving++
        checksum += rt.x * 0.001 + rt.z * 0.002
      }
      return { n: built.n, hidden, moving, checksum: Math.round(checksum * 1000) / 1000 }
    }
    return () => {
      if (w.__mc) delete w.__mc.inhabitantState
    }
  }, [built])

  // colours set once + initial pose so the population is correct on frame 1
  useMemo(() => {
    for (const k of Object.keys(built.meshes) as PartName[]) {
      const m = built.meshes[k]
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
    const t0 = performance.now() / 1000
    for (let i = 0; i < built.n; i++) posePerson(built.rt[i], t0, scratch, i, rootScratch)
    for (const k of Object.keys(built.meshes) as PartName[]) {
      if (k === 'bag' || k === 'hardhat' || k === 'cap') continue
      const mesh = built.meshes[k]
      const arr = scratch[k]
      for (let s2 = 0; s2 < arr.length; s2++) mesh.setMatrixAt(s2, arr[s2])
      mesh.instanceMatrix.needsUpdate = true
    }
    for (const [pi, s2] of built.bagSlot) scratch.bag[s2].copy(scratch.head[pi])
    for (const [pi, s2] of built.hatSlot) scratch.hardhat[s2].copy(scratch.head[pi])
    for (const [pi, s2] of built.capSlot) scratch.cap[s2].copy(scratch.head[pi])
    built.meshes.bag.setMatrixAt(0, scratch.bag[0] ?? hidden)
    built.meshes.hardhat.setMatrixAt(0, scratch.hardhat[0] ?? hidden)
    built.meshes.cap.setMatrixAt(0, scratch.cap[0] ?? hidden)
    built.meshes.bag.instanceMatrix.needsUpdate = true
    built.meshes.hardhat.instanceMatrix.needsUpdate = true
    built.meshes.cap.instanceMatrix.needsUpdate = true
  }, [built, scratch, rootScratch, hidden])

  if (!show) return null
  return (
    <group>
      {(Object.keys(built.meshes) as PartName[]).map((k) => (
        <primitive key={k} object={built.meshes[k]} />
      ))}
    </group>
  )
}
