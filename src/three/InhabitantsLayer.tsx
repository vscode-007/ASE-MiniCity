import { useMemo } from 'react'
import * as THREE from 'three'
import { useCityStore } from '../store/useCityStore'
import type { CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// InhabitantsLayer — visual layer for the future resident simulation.
// Phase 1 renders static demonstration figures only; the simulation engine
// will drive their positions in a later phase.
// ---------------------------------------------------------------------------

const CLOTHES = ['#3d4852', '#5a6672', '#7c6a5a', '#44525e', '#6d5f6b', '#4f5d52', '#8a8f94']

export function InhabitantsLayer({ model }: { model: CityModel }) {
  const show = useCityStore((s) => s.showInhabitants)

  const { mesh, headMesh } = useMemo(() => {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const sc = new THREE.Vector3(1, 1, 1)
    const col = new THREE.Color()
    const mats: THREE.Matrix4[] = []
    const headMats: THREE.Matrix4[] = []
    const cols: THREE.Color[] = []

    for (const person of model.people) {
      p.set(person.x, 0.78, person.z)
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), person.rot)
      m.compose(p, q, sc)
      mats.push(m.clone())
      headMats.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(person.x, 1.72, person.z),
          q,
          new THREE.Vector3(1, 1, 1),
        ),
      )
      const idx = Math.floor(Math.abs(Math.sin(person.x * 3.7 + person.z * 9.1)) * CLOTHES.length) % CLOTHES.length
      cols.push(col.set(CLOTHES[idx]).clone())
    }

    const bodyGeo = new THREE.CapsuleGeometry(0.3, 0.95, 3, 8)
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.85 })
    const inst = new THREE.InstancedMesh(bodyGeo, bodyMat, mats.length)
    mats.forEach((mm, i) => inst.setMatrixAt(i, mm))
    cols.forEach((cc, i) => inst.setColorAt(i, cc))
    inst.instanceMatrix.needsUpdate = true
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true
    inst.castShadow = true
    inst.frustumCulled = false

    const headGeo = new THREE.SphereGeometry(0.22, 8, 6)
    const headInst = new THREE.InstancedMesh(
      headGeo,
      new THREE.MeshStandardMaterial({ color: '#c9a583', roughness: 0.8 }),
      headMats.length,
    )
    headMats.forEach((mm, i) => headInst.setMatrixAt(i, mm))
    headInst.instanceMatrix.needsUpdate = true
    headInst.frustumCulled = false

    return { mesh: inst, headMesh: headInst }
  }, [model])

  if (!show) return null
  return (
    <group>
      <primitive object={mesh} />
      <primitive object={headMesh} />
    </group>
  )
}
