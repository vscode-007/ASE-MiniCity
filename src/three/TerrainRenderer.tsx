import { useMemo } from 'react'
import * as THREE from 'three'
import { terrainHeight, fbm, waterDistance } from '../data/hydro'
import type { CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// TerrainRenderer — one graded-resolution ground mesh (fine inside the city,
// coarse countryside), vertex-coloured grass/forest, plus park surfaces.
// ---------------------------------------------------------------------------

function range(from: number, to: number, step: number): number[] {
  const out: number[] = []
  if (step > 0) for (let v = from; v <= to + 1e-6; v += step) out.push(Math.round(v * 100) / 100)
  else for (let v = from; v >= to - 1e-6; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

function buildTerrainGeometry(): THREE.BufferGeometry {
  const xs: number[] = []
  xs.push(...range(-7000, -1960, 100))
  xs.push(...range(-1848, 1848, 14))
  xs.push(...range(1960, 7000, 100))
  const n = xs.length

  const pos = new Float32Array(n * n * 3)
  const col = new Float32Array(n * n * 3)
  const nor = new Float32Array(n * n * 3)
  const uv = new Float32Array(n * n * 2)
  const idx = new Uint32Array((n - 1) * (n - 1) * 6)

  const cGrassA = new THREE.Color('#6d9a51')
  const cGrassB = new THREE.Color('#7fae5d')
  const cDry = new THREE.Color('#96a96b')
  const cForest = new THREE.Color('#4d7f42')
  const cDeepForest = new THREE.Color('#3f6f3a')
  const tmp = new THREE.Color()

  let p = 0
  for (let j = 0; j < n; j++) {
    const z = xs[j]
    for (let i = 0; i < n; i++) {
      const x = xs[i]
      const h = terrainHeight(x, z)
      pos[p * 3] = x
      pos[p * 3 + 1] = h
      pos[p * 3 + 2] = z
      uv[p * 2] = x / 64
      uv[p * 2 + 1] = z / 64

      // colour
      const n1 = fbm(x * 0.0022 + 11, z * 0.0022 + 5)
      const n2 = fbm(x * 0.0007 + 31, z * 0.0007 + 71)
      tmp.copy(cGrassA).lerp(cGrassB, n1)
      if (n2 > 0.58) tmp.lerp(cDry, Math.min(1, (n2 - 0.58) * 2.4))
      const edge = Math.max(Math.abs(x), Math.abs(z))
      if (edge > 1500) {
        const t = Math.min(1, (edge - 1500) / 900)
        const forest = fbm(x * 0.0013 + 61, z * 0.0013 + 13)
        if (forest > 0.5) tmp.lerp(forest > 0.66 ? cDeepForest : cForest, t * Math.min(1, (forest - 0.5) * 3.2))
      }
      // darken right at the waterline (wet banks)
      const wd = waterDistance(x, z)
      if (wd < 8 && wd > -4) tmp.multiplyScalar(0.9)

      col[p * 3] = tmp.r
      col[p * 3 + 1] = tmp.g
      col[p * 3 + 2] = tmp.b
      p++
    }
  }

  let k = 0
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i
      const b = a + 1
      const c = a + n
      const d = c + 1
      idx[k++] = a
      idx[k++] = c
      idx[k++] = d
      idx[k++] = a
      idx[k++] = d
      idx[k++] = b
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

function buildParksGeometry(model: CityModel): THREE.BufferGeometry {
  const pos: number[] = []
  const col: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const pathPos: number[] = []
  const pathCol: number[] = []
  const pathUv: number[] = []
  const pathIdx: number[] = []

  const green = new THREE.Color('#78ac5b')
  const green2 = new THREE.Color('#85b866')
  const lawn = new THREE.Color('#8fbc6a')
  const pathC = new THREE.Color('#b9b3a2')

  const quad = (
    arr: { pos: number[]; col: number[]; uv: number[]; idx: number[] },
    x0: number, z0: number, x1: number, z1: number, y: number, c: THREE.Color,
  ) => {
    const b = arr.pos.length / 3
    arr.pos.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1)
    for (let i = 0; i < 4; i++) arr.col.push(c.r, c.g, c.b)
    arr.uv.push(0, 0, (x1 - x0) / 8, 0, (x1 - x0) / 8, (z1 - z0) / 8, 0, (z1 - z0) / 8)
    // front face +Y (visible from above)
    arr.idx.push(b, b + 2, b + 1, b, b + 3, b + 2)
  }

  // Roads sit at y 0.15 — parks must stay below them, and park paths must not
  // bridge across carriageways, so paths are clipped around road corridors.
  const cutSegments = (a: number, b: number, cuts: [number, number][]): [number, number][] => {
    let segs: [number, number][] = [[a, b]]
    for (const [c0, c1] of cuts) {
      const next: [number, number][] = []
      for (const [s0, s1] of segs) {
        if (c1 <= s0 || c0 >= s1) {
          next.push([s0, s1])
          continue
        }
        if (c0 > s0) next.push([s0, c0])
        if (c1 < s1) next.push([c1, s1])
      }
      segs = next
    }
    return segs.filter(([s0, s1]) => s1 - s0 > 3)
  }

  // A park path must never render over a carriageway: cut it where it crosses
  // a perpendicular road AND where it runs parallel inside a road corridor
  // (a park centre line can fall inside a road — e.g. x=-10 in the x=0 avenue).
  const PATH_HALF = 2.4
  const roadCutsForHPath = (z: number): [number, number][] => {
    const cuts: [number, number][] = []
    for (const l of model.roadLines) {
      const hw = (l.major ? 16 : 7) + 6
      if (l.axis === 'z') {
        // path crosses this north–south road
        if (z < l.from || z > l.to) continue
        cuts.push([l.coord - hw, l.coord + hw])
      } else if (Math.abs(z - l.coord) < (l.major ? 16 : 7) + PATH_HALF) {
        // path lies inside this east–west carriageway — remove it along the road
        cuts.push([l.from, l.to])
      }
    }
    return cuts
  }
  const roadCutsForVPath = (x: number): [number, number][] => {
    const cuts: [number, number][] = []
    for (const l of model.roadLines) {
      const hw = (l.major ? 16 : 7) + 6
      if (l.axis === 'x') {
        // path crosses this east–west road
        if (x < l.from || x > l.to) continue
        cuts.push([l.coord - hw, l.coord + hw])
      } else if (Math.abs(x - l.coord) < (l.major ? 16 : 7) + PATH_HALF) {
        // path lies inside this north–south carriageway — remove it along the road
        cuts.push([l.from, l.to])
      }
    }
    return cuts
  }

  model.parks.forEach((park, i) => {
    const { x0, z0, x1, z1 } = park.rect
    const c = park.kind === 'plaza' ? pathC : park.kind === 'green' ? lawn : i % 2 ? green : green2
    // below road decks so carriageways always stay visible
    quad({ pos, col, uv, idx }, x0, z0, x1, z1, 0.06, c)
    // crossing paths (clipped around roads)
    if (park.kind !== 'plaza' && x1 - x0 > 90 && z1 - z0 > 90) {
      const cx = (x0 + x1) / 2
      const cz = (z0 + z1) / 2
      for (const [s0, s1] of cutSegments(x0 + 4, x1 - 4, roadCutsForHPath(cz))) {
        quad({ pos: pathPos, col: pathCol, uv: pathUv, idx: pathIdx }, s0, cz - 2.4, s1, cz + 2.4, 0.3, pathC)
      }
      for (const [s0, s1] of cutSegments(z0 + 4, z1 - 4, roadCutsForVPath(cx))) {
        quad({ pos: pathPos, col: pathCol, uv: pathUv, idx: pathIdx }, cx - 2.4, s0, cx + 2.4, s1, 0.3, pathC)
      }
    }
    if (park.kind === 'plaza') {
      const cx = (x0 + x1) / 2
      const cz = (z0 + z1) / 2
      const r = Math.min(x1 - x0, z1 - z0) * 0.28
      quad({ pos: pathPos, col: pathCol, uv: pathUv, idx: pathIdx }, cx - r, cz - r, cx + r, cz + r, 0.08, new THREE.Color('#8d8a80'))
    }
  })

  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()

  const g2 = new THREE.BufferGeometry()
  g2.setAttribute('position', new THREE.Float32BufferAttribute(pathPos, 3))
  g2.setAttribute('color', new THREE.Float32BufferAttribute(pathCol, 3))
  g2.setAttribute('uv', new THREE.Float32BufferAttribute(pathUv, 2))
  g2.setIndex(pathIdx)
  g2.computeVertexNormals()

  // merge both into one geometry by concatenating (simple manual merge)
  const merged = mergeTwo(g, g2)
  return merged
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  const ap = a.getAttribute('position') as THREE.BufferAttribute
  const bp = b.getAttribute('position') as THREE.BufferAttribute
  const ac = a.getAttribute('color') as THREE.BufferAttribute
  const bc = b.getAttribute('color') as THREE.BufferAttribute
  const auv = a.getAttribute('uv') as THREE.BufferAttribute
  const buv = b.getAttribute('uv') as THREE.BufferAttribute
  const an = a.getAttribute('normal') as THREE.BufferAttribute
  const bn = b.getAttribute('normal') as THREE.BufferAttribute

  const pos = new Float32Array((ap.count + bp.count) * 3)
  pos.set((ap.array as Float32Array), 0)
  pos.set((bp.array as Float32Array), ap.count * 3)
  const colors = new Float32Array((ac.count + bc.count) * 3)
  colors.set(ac.array as Float32Array, 0)
  colors.set(bc.array as Float32Array, ac.count * 3)
  const uvs = new Float32Array((auv.count + buv.count) * 2)
  uvs.set(auv.array as Float32Array, 0)
  uvs.set(buv.array as Float32Array, auv.count * 2)
  const normals = new Float32Array((an.count + bn.count) * 3)
  normals.set(an.array as Float32Array, 0)
  normals.set(bn.array as Float32Array, an.count * 3)

  const ai = a.getIndex()!
  const bi = b.getIndex()!
  const indices = new Uint32Array(ai.count + bi.count)
  indices.set(ai.array as Uint32Array, 0)
  const off = ap.count
  for (let i = 0; i < bi.count; i++) indices[ai.count + i] = (bi.array as Uint32Array)[i] + off

  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  g.setIndex(new THREE.BufferAttribute(indices, 1))
  g.computeBoundingSphere()
  return g
}

export function TerrainRenderer({ model }: { model: CityModel }) {
  const terrainGeo = useMemo(() => buildTerrainGeometry(), [])
  const parksGeo = useMemo(() => buildParksGeometry(model), [model])

  return (
    <group>
      <mesh geometry={terrainGeo} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.95} metalness={0} />
      </mesh>
      <mesh geometry={parksGeo} receiveShadow>
        <meshStandardMaterial vertexColors roughness={0.9} metalness={0} />
      </mesh>
    </group>
  )
}
