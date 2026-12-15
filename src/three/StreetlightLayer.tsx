import { useMemo } from 'react'
import * as THREE from 'three'
import { lampMat } from './materials'
import type { CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// StreetlightLayer — instanced poles and lamp heads along avenues and the
// riverside boulevards. Heads glow at night via the shared lamp material.
// ---------------------------------------------------------------------------

export function StreetlightLayer({ model }: { model: CityModel }) {
  const { poleMesh, headMesh } = useMemo(() => {
    const poleMats: THREE.Matrix4[] = []
    const headMats: THREE.Matrix4[] = []
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const sc = new THREE.Vector3(1, 1, 1)
    const local = new THREE.Vector3()

    for (const l of model.streetlights) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), l.rot)
      p.set(l.x, 3.3, l.z)
      m.compose(p, q, sc)
      poleMats.push(m.clone())
      // lamp head reaches toward the road
      local.set(0.2, 6.5, 1.15)
      local.applyQuaternion(q)
      p.set(l.x + local.x, local.y, l.z + local.z)
      m.compose(p, q, sc)
      headMats.push(m.clone())
    }

    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 6.6, 6)
    const poleInst = new THREE.InstancedMesh(
      poleGeo,
      new THREE.MeshStandardMaterial({ color: '#3a4147', roughness: 0.6, metalness: 0.4 }),
      poleMats.length,
    )
    poleMats.forEach((mm, i) => poleInst.setMatrixAt(i, mm))
    poleInst.instanceMatrix.needsUpdate = true
    poleInst.castShadow = true
    poleInst.frustumCulled = false

    const headGeo = new THREE.BoxGeometry(1.5, 0.28, 0.5)
    const headInst = new THREE.InstancedMesh(headGeo, lampMat, headMats.length)
    headMats.forEach((mm, i) => headInst.setMatrixAt(i, mm))
    headInst.instanceMatrix.needsUpdate = true
    headInst.frustumCulled = false

    return { poleMesh: poleInst, headMesh: headInst }
  }, [model])

  return (
    <group>
      <primitive object={poleMesh} />
      <primitive object={headMesh} />
    </group>
  )
}
