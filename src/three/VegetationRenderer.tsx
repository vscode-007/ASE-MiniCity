import { useMemo } from 'react'
import * as THREE from 'three'
import { terrainHeight } from '../data/hydro'
import type { CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// VegetationRenderer — instanced trees along avenues, in parks, along the
// riverbanks and scattered across the surrounding countryside.
// ---------------------------------------------------------------------------

const GREENS = ['#58a04d', '#63ad57', '#6db65e', '#4f9046', '#7ab964', '#5da354', '#69ad58']

export function VegetationRenderer({ model }: { model: CityModel }) {
  const { trunkMesh, roundMesh, coneMesh } = useMemo(() => {
    const trunks: THREE.Matrix4[] = []
    const rounds: THREE.Matrix4[] = []
    const cones: THREE.Matrix4[] = []
    const roundColors: THREE.Color[] = []
    const coneColors: THREE.Color[] = []
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const sc = new THREE.Vector3()
    const col = new THREE.Color()

    // roundabout feature trees
    const extra: CityModel['trees'] = []
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2
      const r = 6 + (i % 3) * 6
      extra.push({ x: model.roundabout.x + Math.cos(a) * r, z: model.roundabout.z + Math.sin(a) * r, s: 1.5, kind: 'round' })
    }

    for (const t of [...model.trees, ...extra]) {
      const y = terrainHeight(t.x, t.z)
      const s = t.s
      p.set(t.x, y + 0.8 * s, t.z)
      sc.set(s, s, s)
      q.identity()
      m.compose(p, q, sc)
      trunks.push(m.clone())
      const idx = Math.floor(Math.abs(Math.sin(t.x * 12.9898 + t.z * 78.233)) * GREENS.length) % GREENS.length
      col.set(GREENS[idx])
      if (t.kind === 'round') {
        p.set(t.x, y + 2.95 * s, t.z)
        m.compose(p, q, sc)
        rounds.push(m.clone())
        roundColors.push(col.clone())
      } else {
        p.set(t.x, y + 3.3 * s, t.z)
        m.compose(p, q, sc)
        cones.push(m.clone())
        coneColors.push(col.clone())
      }
    }

    const makeInst = (geo: THREE.BufferGeometry, mats: THREE.Matrix4[], cols: THREE.Color[] | null, mat: THREE.Material, shadows: boolean) => {
      const inst = new THREE.InstancedMesh(geo, mat, mats.length)
      mats.forEach((mm, i) => inst.setMatrixAt(i, mm))
      if (cols) {
        cols.forEach((cc, i) => inst.setColorAt(i, cc))
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true
      }
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = shadows
      inst.receiveShadow = false
      inst.frustumCulled = false
      return inst
    }

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 1.7, 6)
    const roundGeo = new THREE.IcosahedronGeometry(1.55, 1)
    const coneGeo = new THREE.ConeGeometry(1.35, 3.5, 7)

    const trunkMesh = makeInst(
      trunkGeo,
      trunks,
      null,
      new THREE.MeshStandardMaterial({ color: '#5b4a3a', roughness: 0.95 }),
      true,
    )
    const roundMesh = makeInst(
      roundGeo,
      rounds,
      roundColors,
      new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }),
      true,
    )
    const coneMesh = makeInst(
      coneGeo,
      cones,
      coneColors,
      new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }),
      true,
    )
    return { trunkMesh, roundMesh, coneMesh }
  }, [model])

  return (
    <group>
      <primitive object={trunkMesh} />
      <primitive object={roundMesh} />
      <primitive object={coneMesh} />
    </group>
  )
}
