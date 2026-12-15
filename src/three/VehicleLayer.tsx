import { useMemo } from 'react'
import * as THREE from 'three'
import type { CityModel, Vehicle } from '../data/types'

// ---------------------------------------------------------------------------
// VehicleLayer — static vehicles along the road network and boats in the
// waterways. The simulation engine will animate these in a later phase.
// ---------------------------------------------------------------------------

interface KindParams {
  len: number
  w: number
  h: number
  cabLen: number
  cabH: number
  cabInset: number
}

const KINDS: Record<Vehicle['kind'], KindParams> = {
  car: { len: 4.4, w: 1.85, h: 1.15, cabLen: 2.3, cabH: 0.72, cabInset: -0.2 },
  van: { len: 4.9, w: 1.95, h: 1.75, cabLen: 3.6, cabH: 0.55, cabInset: -0.4 },
  bus: { len: 9.6, w: 2.4, h: 2.5, cabLen: 8.4, cabH: 0.5, cabInset: 0 },
  truck: { len: 7.2, w: 2.4, h: 2.6, cabLen: 2.1, cabH: 0.8, cabInset: 2.4 },
}

export function VehicleLayer({ model }: { model: CityModel }) {
  const { bodyMesh, cabMesh, boatHullMesh, boatCabMesh } = useMemo(() => {
    const byKind = new Map<Vehicle['kind'], THREE.Matrix4[]>()
    const cabByKind = new Map<Vehicle['kind'], THREE.Matrix4[]>()
    const colors = new Map<Vehicle['kind'], THREE.Color[]>()
    for (const k of Object.keys(KINDS) as Vehicle['kind'][]) {
      byKind.set(k, [])
      cabByKind.set(k, [])
      colors.set(k, [])
    }

    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const sc = new THREE.Vector3()
    const m = new THREE.Matrix4()
    const col = new THREE.Color()
    const local = new THREE.Vector3()

    for (const v of model.vehicles) {
      const k = KINDS[v.kind]
      const params = KINDS[v.kind]
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), v.rot)
      p.set(v.x, v.y + k.h / 2, v.z)
      sc.set(params.len, params.h, params.w)
      m.compose(p, q, sc)
      byKind.get(v.kind)!.push(m.clone())
      colors.get(v.kind)!.push(col.set(v.color).clone())

      // cabin
      local.set(params.cabInset, params.h + params.cabH / 2 - 0.08, 0)
      local.applyQuaternion(q)
      p.set(v.x + local.x, v.y + local.y, v.z + local.z)
      sc.set(params.cabLen, params.cabH, params.w * 0.88)
      m.compose(p, q, sc)
      cabByKind.get(v.kind)!.push(m.clone())
    }

    const makeInst = (geo: THREE.BufferGeometry, mats: THREE.Matrix4[], cols: THREE.Color[] | null, material: THREE.Material) => {
      const inst = new THREE.InstancedMesh(geo, material, mats.length)
      mats.forEach((mm, i) => inst.setMatrixAt(i, mm))
      if (cols) {
        cols.forEach((cc, i) => inst.setColorAt(i, cc))
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true
      }
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = true
      inst.receiveShadow = false
      inst.frustumCulled = false
      return inst
    }

    // base geometry sized 1×1×1, scaled per instance
    const boxGeo = new THREE.BoxGeometry(1, 1, 1)
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.35 })
    const cabMat = new THREE.MeshStandardMaterial({ color: '#26313a', roughness: 0.2, metalness: 0.5 })

    // merge all kinds into single meshes by composing per-kind matrices with scale
    const allBody: THREE.Matrix4[] = []
    const allCab: THREE.Matrix4[] = []
    const allCols: THREE.Color[] = []
    for (const k of Object.keys(KINDS) as Vehicle['kind'][]) {
      allBody.push(...byKind.get(k)!)
      allCab.push(...cabByKind.get(k)!)
      allCols.push(...colors.get(k)!)
    }
    const bodyMesh = makeInst(boxGeo, allBody, allCols, bodyMat)
    const cabMesh = makeInst(boxGeo, allCab, null, cabMat)

    // boats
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
      local.set(0, 1.5, 0)
      local.applyQuaternion(q)
      p.set(b.x + local.x, -0.5 + local.y * 0.4, b.z + local.z)
      sc.set(len * 0.4, b.kind === 'sail' ? 0.6 : 1.5, w * 0.7)
      m.compose(p, q, sc)
      boatCabs.push(m.clone())
    }
    const boatHullMesh = makeInst(
      new THREE.BoxGeometry(1, 1, 1),
      boatHulls,
      model.boats.map((b) => new THREE.Color(b.kind === 'barge' ? '#5a6167' : b.kind === 'ferry' ? '#e8eaec' : '#f2f3f4')),
      new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 }),
    )
    const boatCabMesh = makeInst(
      new THREE.BoxGeometry(1, 1, 1),
      boatCabs,
      null,
      new THREE.MeshStandardMaterial({ color: '#37424c', roughness: 0.35, metalness: 0.3 }),
    )

    return { bodyMesh, cabMesh, boatHullMesh, boatCabMesh }
  }, [model])

  return (
    <group>
      <primitive object={bodyMesh} />
      <primitive object={cabMesh} />
      <primitive object={boatHullMesh} />
      <primitive object={boatCabMesh} />
    </group>
  )
}
