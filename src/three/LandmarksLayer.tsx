import { useMemo } from 'react'
import * as THREE from 'three'
import { MeshBuilder } from './geo'
import { facadeTex, roofMat, facadeMat, metalMat } from './materials'
import { BASIN } from '../data/hydro'
import type { CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// LandmarksLayer — hand-placed signature structures: arena, central station
// & rail yard, hospital, university, power plant, harbour works, city hall.
// Built as merged geometry with facade/roof materials; id = -1 (not
// individually selectable — camera focus comes from the registry).
// ---------------------------------------------------------------------------

const FIELD = new THREE.Color('#6fae5a')

function scaleCylinderUVs(geo: THREE.CylinderGeometry, circumference: number, height: number) {
  const uv = geo.attributes.uv as THREE.BufferAttribute
  const uRep = Math.max(1, Math.round(circumference / 16))
  const vRep = Math.max(1, Math.round(height / 14.4))
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * uRep, uv.getY(i) * vRep)
  }
  uv.needsUpdate = true
}

function buildLandmarks(model: CityModel) {
  const solid = new MeshBuilder() // facade-textured
  const plain = new MeshBuilder() // roof-textured (dark caps etc.)
  const extras: THREE.Mesh[] = []

  const id = -1
  const concrete = new THREE.Color('#dcdee1')
  const dark = new THREE.Color('#4a5157')
  const steel = new THREE.Color('#9aa2a8')

  // ---- Meridian Arena (stadium) -------------------------------------------
  {
    const cx = 60
    const cz = 520
    // outer elliptical wall as tangent boxes
    const segs = 30
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2
      const a2 = ((i + 1) / segs) * Math.PI * 2
      const x0 = cx + Math.cos(a) * 150
      const z0 = cz + Math.sin(a) * 115
      const x1 = cx + Math.cos(a2) * 150
      const z1 = cz + Math.sin(a2) * 115
      const mx = (x0 + x1) / 2
      const mz = (z0 + z1) / 2
      const len = Math.hypot(x1 - x0, z1 - z0)
      const ang = Math.atan2(z1 - z0, x1 - x0)
      // approximate with an axis-aligned box when nearly aligned, else thin rotated plate via plane
      plain.box(mx, 0, mz, Math.max(Math.abs(x1 - x0), 6), 30, Math.max(Math.abs(z1 - z0), 6), concrete, id, 16, 14.4, false)
      void len
      void ang
    }
    // roof ring (4 slabs forming a frame with an opening)
    plain.box(cx, 30, cz - 100, 250, 3, 34, new THREE.Color('#b9bec3'), id, 16, 14.4, true)
    plain.box(cx, 30, cz + 100, 250, 3, 34, new THREE.Color('#b9bec3'), id, 16, 14.4, true)
    plain.box(cx - 128, 30, cz, 34, 3, 170, new THREE.Color('#b9bec3'), id, 16, 14.4, true)
    plain.box(cx + 128, 30, cz, 34, 3, 170, new THREE.Color('#b9bec3'), id, 16, 14.4, true)
    // pitch
    extras.push(
      (() => {
        const g = new THREE.CircleGeometry(1, 48)
        const uv = g.attributes.uv as THREE.BufferAttribute
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 30, uv.getY(i) * 24)
        const mesh = new THREE.Mesh(
          g,
          new THREE.MeshStandardMaterial({ color: FIELD, roughness: 0.95 }),
        )
        mesh.rotation.x = -Math.PI / 2
        mesh.scale.set(96, 74, 1)
        mesh.position.set(cx, 1.4, cz)
        mesh.receiveShadow = true
        return mesh
      })(),
    )
    // grandstand bowl (inner slope)
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2
      const x = cx + Math.cos(a) * 122
      const z = cz + Math.sin(a) * 92
      plain.box(x, 4, z, 26, 10, 22, new THREE.Color('#8d949a'), id, 16, 14.4, true)
      void a
    }
    // floodlights
    for (const [ox, oz] of [[-140, -105], [140, -105], [-140, 105], [140, 105]]) {
      plain.box(cx + ox, 0, cz + oz, 3, 38, 3, steel, id, 4, 4, true)
      plain.box(cx + ox, 38, cz + oz, 10, 3, 4, new THREE.Color('#2f353a'), id, 4, 4, true)
    }
  }

  // ---- Central Union Station ----------------------------------------------
  {
    const cx = -320
    const cz = 1160
    solid.box(cx, 0, cz, 210, 26, 46, new THREE.Color('#e4e2dc'), id, 16, 14.4, false)
    plain.box(cx, 26, cz, 214, 1.6, 50, dark, id, 16, 14.4, true)
    // clock tower
    solid.box(cx + 120, 0, cz, 20, 58, 20, new THREE.Color('#e8e6e0'), id, 16, 14.4, false)
    plain.box(cx + 120, 58, cz, 22, 2, 22, dark, id, 16, 14.4, true)
    plain.pyramid(cx + 120, 60, cz, 20, 20, 12, new THREE.Color('#5d6d74'), id)
    // entrance canopy
    plain.box(cx - 40, 9, cz + 34, 120, 2.2, 24, new THREE.Color('#b9bec3'), id, 16, 14.4, true)
    // platforms
    for (let i = 0; i < 3; i++) {
      const pz = 1197 + i * 20
      plain.box(cx, 0, pz, 180, 1, 9, new THREE.Color('#a7adb2'), id, 16, 14.4, true)
      // trains
      if (i < 2) {
        extras.push(
          (() => {
            const mesh = new THREE.Mesh(
              new THREE.BoxGeometry(110, 3.6, 3.4),
              new THREE.MeshStandardMaterial({ color: i === 0 ? '#d9dee2' : '#cfd6da', roughness: 0.35, metalness: 0.5 }),
            )
            mesh.position.set(cx - 15 + i * 40, 2.6, pz)
            mesh.castShadow = true
            return mesh
          })(),
        )
      }
    }
    // rail yard tracks
    for (let i = 0; i < 4; i++) {
      const tz = 1262 + i * 12
      plain.box(-190, 0, tz, 540, 0.5, 2.4, new THREE.Color('#3f4347'), id, 8, 8, true)
      if (i % 2 === 0) {
        extras.push(
          (() => {
            const mesh = new THREE.Mesh(
              new THREE.BoxGeometry(150, 3.2, 3),
              new THREE.MeshStandardMaterial({ color: '#8f5f4a', roughness: 0.6, metalness: 0.3 }),
            )
            mesh.position.set(-320 + i * 90, 2, tz)
            mesh.castShadow = true
            return mesh
          })(),
        )
      }
    }
  }

  // ---- Meridian General Hospital (H plan) ---------------------------------
  {
    const cx = 1105
    solid.box(cx, 0, -48, 160, 32, 42, new THREE.Color('#eceef0'), id, 16, 14.4, false)
    plain.box(cx, 32, -48, 164, 1.4, 46, dark, id, 16, 14.4, true)
    solid.box(cx, 0, 48, 160, 32, 42, new THREE.Color('#eceef0'), id, 16, 14.4, false)
    plain.box(cx, 32, 48, 164, 1.4, 46, dark, id, 16, 14.4, true)
    solid.box(cx, 0, 0, 44, 40, 110, new THREE.Color('#e6e9ec'), id, 16, 14.4, false)
    plain.box(cx, 40, 0, 48, 1.4, 114, dark, id, 16, 14.4, true)
    // helipad
    extras.push(
      (() => {
        const mesh = new THREE.Mesh(
          new THREE.CircleGeometry(14, 32),
          new THREE.MeshStandardMaterial({ color: '#57606a', roughness: 0.9 }),
        )
        mesh.rotation.x = -Math.PI / 2
        mesh.position.set(cx, 41.5, 0)
        return mesh
      })(),
    )
    // entrance canopy
    plain.box(cx - 90, 8, 0, 60, 1.6, 30, new THREE.Color('#b9bec3'), id, 16, 14.4, true)
  }

  // ---- Meridian State University ------------------------------------------
  {
    const facadeC = new THREE.Color('#e0dcd2')
    solid.box(-880, 0, 604, 150, 20, 36, facadeC, id, 16, 14.4, false)
    plain.box(-880, 20, 604, 154, 1.4, 40, dark, id, 16, 14.4, true)
    solid.box(-880, 0, 916, 150, 20, 36, facadeC, id, 16, 14.4, false)
    plain.box(-880, 20, 916, 154, 1.4, 40, dark, id, 16, 14.4, true)
    solid.box(-1040, 0, 760, 36, 20, 150, facadeC, id, 16, 14.4, false)
    plain.box(-1040, 20, 760, 40, 1.4, 154, dark, id, 16, 14.4, true)
    solid.box(-720, 0, 760, 36, 24, 150, facadeC, id, 16, 14.4, false)
    plain.box(-720, 24, 760, 40, 1.4, 154, dark, id, 16, 14.4, true)
    // clock tower
    solid.box(-880, 0, 760, 18, 46, 18, new THREE.Color('#e8e4da'), id, 16, 14.4, false)
    plain.pyramid(-880, 46, 760, 20, 20, 10, new THREE.Color('#5d6d74'), id)
  }

  // ---- Power plant ---------------------------------------------------------
  {
    const cx = 1245
    solid.box(cx, 0, 630, 66, 40, 54, new THREE.Color('#c8ccd0'), id, 16, 14.4, false)
    plain.box(cx, 40, 630, 70, 1.6, 58, dark, id, 16, 14.4, true)
    solid.box(cx - 60, 0, 690, 46, 26, 96, new THREE.Color('#bcc1c6'), id, 16, 14.4, false)
    plain.box(cx - 60, 26, 690, 50, 1.4, 100, dark, id, 16, 14.4, true)
    // silos (cylinders with facade window UVs)
    const siloGeo = new THREE.CylinderGeometry(13, 13, 38, 20, 1, false)
    scaleCylinderUVs(siloGeo, 2 * Math.PI * 13, 38)
    for (const [sx, sz] of [[1305, 600] as const, [1305, 672] as const]) {
      const mesh = new THREE.Mesh(siloGeo, facadeMat)
      mesh.position.set(sx, 19, sz)
      mesh.castShadow = true
      mesh.receiveShadow = true
      extras.push(mesh)
    }
    // stack
    const stackGeo = new THREE.CylinderGeometry(5, 6.5, 78, 16, 1, false)
    const stack = new THREE.Mesh(stackGeo, new THREE.MeshStandardMaterial({ color: '#c5c2ba', roughness: 0.85 }))
    stack.position.set(1195, 39, 715)
    stack.castShadow = true
    extras.push(stack)
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(5.4, 5.7, 8, 16, 1, true),
      new THREE.MeshStandardMaterial({ color: '#b4553f', roughness: 0.8 }),
    )
    band.position.set(1195, 62, 715)
    extras.push(band)
  }

  // ---- Southbank Harbour ---------------------------------------------------
  {
    // piers reaching into the basin
    const pierMat = new THREE.MeshStandardMaterial({ color: '#6b6156', roughness: 0.9 })
    for (const px of [985, 1085, 1185]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(11, 1.4, 118), pierMat)
      pier.position.set(px, -0.9, 950)
      pier.castShadow = true
      extras.push(pier)
    }
    // quay warehouses
    solid.box(1010, 0, 838, 84, 15, 38, new THREE.Color('#c9ced2'), id, 16, 14.4, false)
    plain.box(1010, 15, 838, 88, 1.4, 42, dark, id, 16, 14.4, true)
    solid.box(1130, 0, 838, 84, 15, 38, new THREE.Color('#c4c9cd'), id, 16, 14.4, false)
    plain.box(1130, 15, 838, 88, 1.4, 42, dark, id, 16, 14.4, true)
    solid.box(1250, 0, 838, 70, 15, 38, new THREE.Color('#c9ced2'), id, 16, 14.4, false)
    plain.box(1250, 15, 838, 74, 1.4, 42, dark, id, 16, 14.4, true)
    // gantry cranes
    const craneColor = new THREE.Color('#c8a24a')
    for (const [gx, gz] of [[1010, 905] as const, [1115, 915] as const, [1220, 925] as const]) {
      plain.box(gx, 0, gz, 4, 44, 4, craneColor, id, 4, 4, true)
      plain.box(gx, 44, gz + 20, 3.2, 2.4, 48, craneColor, id, 4, 4, true)
      plain.box(gx, 40, gz - 8, 3.2, 2.4, 18, new THREE.Color('#8b8f93'), id, 4, 4, true)
      plain.box(gx, 0, gz, 16, 2.2, 16, new THREE.Color('#585f65'), id, 4, 4, true)
    }
    void BASIN
  }

  // ---- City Hall -----------------------------------------------------------
  {
    const cx = -20
    const cz = -1115
    solid.box(cx, 0, cz, 160, 28, 56, new THREE.Color('#e6e4dd'), id, 16, 14.4, false)
    plain.box(cx, 28, cz, 164, 1.6, 60, dark, id, 16, 14.4, true)
    // portico
    solid.box(cx, 0, cz + 42, 70, 20, 26, new THREE.Color('#eae8e1'), id, 16, 14.4, false)
    for (let i = 0; i < 6; i++) {
      const colGeo = new THREE.CylinderGeometry(1.7, 1.7, 18, 10)
      const col = new THREE.Mesh(colGeo, new THREE.MeshStandardMaterial({ color: '#f0eee8', roughness: 0.8 }))
      col.position.set(cx - 27 + i * 10.8, 9, cz + 56)
      col.castShadow = true
      extras.push(col)
    }
    // dome
    const domeGeo = new THREE.SphereGeometry(19, 26, 14, 0, Math.PI * 2, 0, Math.PI / 2)
    const dome = new THREE.Mesh(domeGeo, new THREE.MeshStandardMaterial({ color: '#8fa8b4', roughness: 0.4, metalness: 0.35 }))
    dome.position.set(cx, 29.6, cz)
    dome.castShadow = true
    extras.push(dome)
    // steps
    plain.box(cx, 0, cz + 66, 80, 1.2, 14, new THREE.Color('#cfd2d4'), id, 16, 14.4, true)
    plain.box(cx, 0, cz + 74, 88, 1.2, 10, new THREE.Color('#c8cbcd'), id, 16, 14.4, true)
    // flag
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 34, 8), metalMat)
    pole.position.set(cx - 110, 17, cz + 40)
    extras.push(pole)
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 5),
      new THREE.MeshStandardMaterial({ color: '#3fb6a8', side: THREE.DoubleSide, roughness: 0.8 }),
    )
    flag.position.set(cx - 105, 30, cz + 40)
    extras.push(flag)
  }

  return { solidGeo: solid.build(), plainGeo: plain.build(), extras }
}

export function LandmarksLayer({ model }: { model: CityModel }) {
  const built = useMemo(() => buildLandmarks(model), [model])
  void facadeTex
  return (
    <group>
      <mesh geometry={built.solidGeo} material={facadeMat} castShadow receiveShadow />
      <mesh geometry={built.plainGeo} material={roofMat} castShadow receiveShadow />
      {built.extras.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  )
}
