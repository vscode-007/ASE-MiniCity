import { useMemo } from 'react'
import * as THREE from 'three'
import { MeshBuilder } from './geo'
import type { CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// StreetFurniture — benches (parks), bus shelters + route signs (kerbside
// stops) and roadside signs. Everything merges into one vertex-coloured mesh.
// ---------------------------------------------------------------------------

const C = {
  wood: new THREE.Color('#7a5236'),
  woodDark: new THREE.Color('#5f4029'),
  metal: new THREE.Color('#33383e'),
  roof: new THREE.Color('#4a5560'),
  glass: new THREE.Color('#8fb4c4'),
  panel: new THREE.Color('#2f6fb8'),
  pole: new THREE.Color('#8a9198'),
  signWhite: new THREE.Color('#f2f3f4'),
  signRed: new THREE.Color('#c9342c'),
  signBlue: new THREE.Color('#2f5fb8'),
  signGreen: new THREE.Color('#2f7a4f'),
}

function buildFurniture(model: CityModel): THREE.BufferGeometry {
  const b = new MeshBuilder()
  const rotAt = (b2: MeshBuilder, x: number, z: number, y: number, rot: number, fn: (rotated: (px: number, pz: number) => [number, number]) => void) => {
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const tp = (lx: number, lz: number): [number, number] => [x + lx * cos - lz * sin, z + lx * sin + lz * cos]
    fn(tp)
    void b2
    void y
  }

  // ---- park benches (facing +X local) --------------------------------------
  for (const bn of model.benches) {
    const y = 0.24
    const cos = Math.cos(bn.rot)
    const sin = Math.sin(bn.rot)
    const tp = (lx: number, lz: number): [number, number] => [bn.x + lx * cos - lz * sin, bn.z + lx * sin + lz * cos]
    const seat = (lx0: number, lz0: number, lx1: number, lz1: number, ly: number, col: THREE.Color) => {
      const a = tp(lx0, lz0)
      const c = tp(lx1, lz1)
      b.planeXZ((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, Math.abs(lx1 - lx0) || 0.1, Math.abs(lz1 - lz0) || 1.6, y + ly, col)
    }
    void seat
    // seat slab (depth 0.5 along local X, length 1.8 along local Z)
    {
      const pts: [number, number][] = [tp(-0.25, -0.9), tp(0.25, -0.9), tp(0.25, 0.9), tp(-0.25, 0.9)]
      b.quad(pts[0][0], y + 0.44, pts[0][1], pts[1][0], y + 0.44, pts[1][1], pts[2][0], y + 0.44, pts[2][1], pts[3][0], y + 0.44, pts[3][1], 0, 1, 0, 1, 1, C.wood)
      // backrest
      const bp: [number, number][] = [tp(-0.28, -0.9), tp(-0.28, 0.9)]
      b.quad(bp[0][0], y + 0.5, bp[0][1], bp[1][0], y + 0.5, bp[1][1], bp[1][0], y + 1.0, bp[1][1], bp[0][0], y + 1.0, bp[0][1], 0, 1, 0, 1, 1, C.woodDark)
      // legs
      for (const lz of [-0.75, 0.75]) {
        const lp = tp(0, lz)
        b.box(lp[0], y + 0.21, lp[1], 0.44, 0.42, 0.1, C.metal, -1, 16, 14.4, true, bn.rot)
      }
    }
  }
  void rotAt

  // ---- bus shelters (local +X faces the road) ------------------------------
  for (const bs of model.busStops) {
    const y = 0.47
    const cos = Math.cos(bs.rot)
    const sin = Math.sin(bs.rot)
    const tp = (lx: number, lz: number): [number, number] => [bs.x + lx * cos - lz * sin, bs.z + lx * sin + lz * cos]
    // roof
    {
      const pts = [tp(-0.9, -1.9), tp(0.9, -1.9), tp(0.9, 1.9), tp(-0.9, 1.9)]
      b.quad(pts[0][0], y + 2.55, pts[0][1], pts[1][0], y + 2.55, pts[1][1], pts[2][0], y + 2.55, pts[2][1], pts[3][0], y + 2.55, pts[3][1], 0, 1, 0, 1, 1, C.roof)
    }
    // back + side panels
    {
      const back = [tp(-0.85, -1.9), tp(-0.85, 1.9)]
      b.quad(back[0][0], y + 0.1, back[0][1], back[1][0], y + 0.1, back[1][1], back[1][0], y + 2.45, back[1][1], back[0][0], y + 2.45, back[0][1], 0, 1, 0, 1, 1, C.glass)
      for (const lz of [-1.85, 1.85]) {
        const a = tp(-0.85, lz)
        const c = tp(0.85, lz)
        b.quad(a[0], y + 0.1, a[1], c[0], y + 0.1, c[1], c[0], y + 2.45, c[1], a[0], y + 2.45, a[1], 0, 1, 0, 1, 1, C.glass)
      }
      // inner bench
      const bench = [tp(-0.6, -1.4), tp(-0.6, 1.4)]
      b.quad(bench[0][0], y + 0.5, bench[0][1], bench[1][0], y + 0.5, bench[1][1], bench[1][0], y + 0.62, bench[1][1], bench[0][0], y + 0.62, bench[0][1], 0, 1, 0, 1, 1, C.wood)
    }
    // route sign pole + blue plate at the kerb end
    {
      const sp = tp(0.95, 1.6)
      b.box(sp[0], y + 1.5, sp[1], 0.1, 3.0, 0.1, C.pole, -1, 4, 4, true)
      const pp = tp(0.95, 1.6)
      const yaw = Math.atan2(-sin, cos)
      // plate faces the road (local +X)
      const px = pp[0] + Math.cos(yaw) * 0.06
      const pz = pp[1] - Math.sin(yaw) * 0.06
      b.box(px, y + 2.7, pz, 0.07, 0.95, 0.75, C.panel, -1, 4, 4, true, yaw)
      b.box(px + Math.cos(yaw) * 0.05, y + 2.9, pz - Math.sin(yaw) * 0.05, 0.03, 0.28, 0.55, C.signWhite, -1, 4, 4, true, yaw)
    }
  }

  // ---- roadside signs ------------------------------------------------------
  for (const sg of model.signs) {
    const y = 0.47
    const cos = Math.cos(sg.rot)
    const sin = Math.sin(sg.rot)
    const yaw = Math.atan2(-sin, cos)
    const px = sg.x
    const pz = sg.z
    b.box(px, y + 1.4, pz, 0.09, 2.8, 0.09, C.pole, -1, 4, 4, true)
    const fx = px + Math.cos(yaw) * 0.07
    const fz = pz - Math.sin(yaw) * 0.07
    if (sg.kind === 'speed') {
      b.box(fx, y + 3.0, fz, 0.05, 0.85, 0.85, C.signRed, -1, 4, 4, true, yaw)
      b.box(fx + Math.cos(yaw) * 0.04, y + 3.0, fz - Math.sin(yaw) * 0.04, 0.04, 0.62, 0.62, C.signWhite, -1, 4, 4, true, yaw)
      b.box(fx + Math.cos(yaw) * 0.08, y + 3.0, fz - Math.sin(yaw) * 0.08, 0.02, 0.3, 0.18, C.metal, -1, 4, 4, true, yaw)
    } else if (sg.kind === 'cross') {
      b.box(fx, y + 2.9, fz, 0.05, 0.8, 0.62, C.signBlue, -1, 4, 4, true, yaw)
      b.box(fx + Math.cos(yaw) * 0.04, y + 2.9, fz - Math.sin(yaw) * 0.04, 0.03, 0.5, 0.36, C.signWhite, -1, 4, 4, true, yaw)
    } else {
      b.box(fx, y + 3.0, fz, 0.05, 0.42, 0.9, C.signGreen, -1, 4, 4, true, yaw)
      b.box(fx + Math.cos(yaw) * 0.04, y + 3.0, fz - Math.sin(yaw) * 0.04, 0.03, 0.14, 0.7, C.signWhite, -1, 4, 4, true, yaw)
    }
  }

  return b.build()
}

export function StreetFurniture({ model }: { model: CityModel }) {
  const geo = useMemo(() => buildFurniture(model), [model])
  const mat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.8, metalness: 0.08 }),
    [],
  )
  return <mesh geometry={geo} material={mat} castShadow receiveShadow />
}
