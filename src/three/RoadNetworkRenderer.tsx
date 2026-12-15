import { useMemo } from 'react'
import * as THREE from 'three'
import { MeshBuilder, ribbonGeometry, ribbonWalls } from './geo'
import { isWater, waterDistance } from '../data/hydro'
import type { CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// RoadNetworkRenderer — asphalt, sidewalks, medians, markings, bridges,
// the elevated freeway with cloverleaf ramps, riverside boulevards and the
// commons roundabout. All merged into a handful of draw calls.
// ---------------------------------------------------------------------------

const C = {
  asphalt: new THREE.Color('#2e3439'),
  highway: new THREE.Color('#353b40'),
  sidewalk: new THREE.Color('#8f969b'),
  median: new THREE.Color('#6f9a55'),
  marking: new THREE.Color('#ececeb'),
  yellow: new THREE.Color('#d8b84a'),
  concrete: new THREE.Color('#878e94'),
  barrier: new THREE.Color('#b6bcc0'),
  pier: new THREE.Color('#767d83'),
}

interface RoadGeometry {
  asphalt: THREE.BufferGeometry
  walk: THREE.BufferGeometry
  mark: THREE.BufferGeometry
  bridge: THREE.BufferGeometry
  highway: THREE.BufferGeometry
}

function buildRoads(model: CityModel): RoadGeometry {
  const asphalt = new MeshBuilder()
  const walk = new MeshBuilder()
  const mark = new MeshBuilder()
  const bridge = new MeshBuilder()
  const highway = new MeshBuilder()

  // ---- ground road runs ----------------------------------------------------
  for (const r of model.roads) {
    if (r.kind === 'street' || r.kind === 'avenue') {
      asphalt.planeXZ(r.x, r.z, r.w, r.d, r.y, C.asphalt)
    } else if (r.kind === 'plaza') {
      walk.box(r.x, r.y - 0.17, r.z, r.w, 0.34, r.d, C.sidewalk, -1, 16, 14.4, true)
    } else if (r.kind === 'median') {
      walk.box(r.x, r.y - 0.17, r.z, r.w, 0.34, r.d, C.median, -1, 16, 14.4, true)
    }
  }

  // ---- markings ------------------------------------------------------------
  for (const l of model.roadLines) {
    const half = l.major ? 16 : 7
    // centre dashes
    const step = 14
    let i = 0
    for (let t = l.from + 6; t < l.to - 6; t += step, i++) {
      if (i % 2 === 1) continue
      const x = l.axis === 'x' ? t : l.coord
      const z = l.axis === 'x' ? l.coord : t
      if (isWater(x, z, 4)) continue
      if (l.axis === 'x') mark.planeXZ(x, z, 7, 0.45, 0.19, C.marking)
      else mark.planeXZ(x, z, 0.45, 7, 0.19, C.marking)
    }
    // continuous edge lines on avenues
    if (l.major) {
      for (const side of [-1, 1]) {
        const off = (half - 1.4) * side
        const len = l.to - l.from
        const mid = (l.from + l.to) / 2
        if (l.axis === 'x') mark.planeXZ(mid, l.coord + off, len, 0.35, 0.19, C.marking)
        else mark.planeXZ(l.coord + off, mid, 0.35, len, 0.19, C.marking)
      }
    }
  }

  // ---- crosswalks at major intersections -----------------------------------
  const majorsZ = model.streets.filter((s) => s.axis === 'x')
  const majorsX = model.streets.filter((s) => s.axis === 'z')
  for (const ns of majorsX) {
    for (const ew of majorsZ) {
      const mx = ns.coord
      const mz = ew.coord
      if (waterDistance(mx, mz) < 30) continue
      if (Math.hypot(mx - model.roundabout.x, mz - model.roundabout.z) < 70) continue
      // crossing the E-W road (zebra bars north & south of the junction)
      for (const dir of [-1, 1]) {
        const bx = mx + dir * 22
        for (let k = 0; k < 5; k++) {
          mark.planeXZ(bx + k * 2.4 * dir, mz, 1.3, 26, 0.2, C.marking)
        }
      }
      // crossing the N-S road (zebra bars east & west)
      for (const dir of [-1, 1]) {
        const bz = mz + dir * 22
        for (let k = 0; k < 5; k++) {
          mark.planeXZ(mx, bz + k * 2.4 * dir, 26, 1.3, 0.2, C.marking)
        }
      }
    }
  }

  // ---- riverside boulevards + quay -----------------------------------------
  const bankRibbons: THREE.BufferGeometry[] = []
  const bankWalks: THREE.BufferGeometry[] = []
  const bankMarks = new MeshBuilder()
  for (const br of [...model.bankRoads, model.quayRoad]) {
    bankRibbons.push(ribbonGeometry(br.pts, br.width, 0.16, C.asphalt))
    // kerb sidewalks
    const offL: [number, number][] = []
    const offR: [number, number][] = []
    for (let i = 0; i < br.pts.length; i++) {
      const p = br.pts[i]
      const prev = br.pts[Math.max(0, i - 1)]
      const next = br.pts[Math.min(br.pts.length - 1, i + 1)]
      let dx = next[0] - prev[0]
      let dz = next[1] - prev[1]
      const len = Math.hypot(dx, dz) || 1
      dx /= len
      dz /= len
      const nx = -dz
      const nz = dx
      const o = br.width / 2 + 2
      offL.push([p[0] + nx * o, p[1] + nz * o])
      offR.push([p[0] - nx * o, p[1] - nz * o])
    }
    bankWalks.push(ribbonGeometry(offL, 4, 0.33, C.sidewalk))
    bankWalks.push(ribbonGeometry(offR, 4, 0.33, C.sidewalk))
    // centre dashes
    for (let i = 0; i < br.pts.length - 1; i += 2) {
      const p = br.pts[i]
      const q = br.pts[i + 1]
      const ang = Math.atan2(q[1] - p[1], q[0] - p[0])
      bankMarks.planeXZ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 6.5, 0.4, 0.2, C.marking, -1, ang)
    }
  }

  // ---- bridges -------------------------------------------------------------
  for (const b of model.bridges) {
    const deckTop = 1.7
    // concrete structure
    bridge.box(b.x, -6, b.z, b.len, deckTop + 6, b.width, C.concrete, -1, 16, 14.4, true)
    // asphalt wearing course
    asphalt.planeXZ(b.x, b.z, b.len - 2, b.width - 7, deckTop + 0.04, C.asphalt)
    // barriers
    for (const side of [-1, 1]) {
      bridge.box(b.x, deckTop, b.z + side * (b.width / 2 - 0.4), b.len, 1.0, 0.8, C.barrier, -1, 4, 4, true)
    }
    // piers
    const n = Math.max(2, Math.floor(b.len / 30))
    for (let i = 0; i <= n; i++) {
      const px = b.x - b.len / 2 + (i / n) * b.len
      bridge.box(px, -7, b.z, 4, 8.7, 3.2, C.pier, -1, 4, 4, true)
    }
    // deck centre line
    mark.planeXZ(b.x, b.z, b.len - 6, 0.45, deckTop + 0.07, C.marking)
  }

  // ---- elevated freeway ----------------------------------------------------
  const hwNS = model.highways[0]
  const hwEW = model.highways[1]
  // decks
  highway.box(hwNS.path[0][0], 7.6, 0, 26, 1.4, hwNS.path[1][1] - hwNS.path[0][1], C.concrete, -1, 16, 14.4, true)
  highway.box(0, 7.6, hwEW.path[0][1], hwEW.path[1][0] - hwEW.path[0][0], 1.4, 26, C.concrete, -1, 16, 14.4, true)
  // wearing surface
  asphalt.planeXZ(hwNS.path[0][0], 0, 24, hwNS.path[1][1] - hwNS.path[0][1], 9.02, C.highway)
  asphalt.planeXZ(0, hwEW.path[0][1], hwEW.path[1][0] - hwEW.path[0][0], 24, 9.02, C.highway)
  // barriers
  for (const s of [-1, 1]) {
    highway.box(hwNS.path[0][0] + s * 12.6, 9.0, 0, 0.7, 1.1, hwNS.path[1][1] - hwNS.path[0][1], C.barrier, -1, 4, 4, true)
    highway.box(0, 9.0, hwEW.path[0][1] + s * 12.6, hwEW.path[1][0] - hwEW.path[0][0], 0.7, 1.1, C.barrier, -1, 4, 4, true)
    // deck edge lines
    mark.planeXZ(hwNS.path[0][0] + s * 10.6, 0, 0.4, hwNS.path[1][1] - hwNS.path[0][1], 9.06, C.marking)
    mark.planeXZ(0, hwEW.path[0][1] + s * 10.6, hwEW.path[1][0] - hwEW.path[0][0], 0.4, 9.06, C.marking)
    // double yellow centre
    mark.planeXZ(hwNS.path[0][0] + s * 0.55, 0, 0.32, hwNS.path[1][1] - hwNS.path[0][1], 9.06, C.yellow)
    mark.planeXZ(0, hwEW.path[0][1] + s * 0.55, hwEW.path[1][0] - hwEW.path[0][0], 0.32, 9.06, C.yellow)
  }
  // piers
  for (let z = hwNS.path[0][1] + 40; z < hwNS.path[1][1]; z += 75) {
    highway.box(hwNS.path[0][0], -6, z, 4.5, 13.6, 4.5, C.pier, -1, 4, 4, true)
  }
  for (let x = hwEW.path[0][1] + 40; x < hwEW.path[1][0]; x += 75) {
    highway.box(x, -6, hwEW.path[0][1], 4.5, 13.6, 4.5, C.pier, -1, 4, 4, true)
  }

  return {
    asphalt: asphalt.build(),
    walk: walk.build(),
    mark: mark.build(),
    bridge: bridge.build(),
    highway: highway.build(),
    // extras built below via side arrays (returned through closure below)
    ...({ bankRibbons, bankWalks, bankMarkGeo: bankMarks.build() } as object),
  } as RoadGeometry & { bankRibbons: THREE.BufferGeometry[]; bankWalks: THREE.BufferGeometry[]; bankMarkGeo: THREE.BufferGeometry }
}

export function RoadNetworkRenderer({ model }: { model: CityModel }) {
  const built = useMemo(() => buildRoads(model), [model]) as RoadGeometry & {
    bankRibbons: THREE.BufferGeometry[]
    bankWalks: THREE.BufferGeometry[]
    bankMarkGeo: THREE.BufferGeometry
  }

  // elevated cloverleaf ramps
  const rampGeo = useMemo(() => {
    const tops: THREE.BufferGeometry[] = []
    const walls: THREE.BufferGeometry[] = []
    const rails: THREE.BufferGeometry[] = []
    const pierGeo = new MeshBuilder()
    for (const ramp of model.ramps) {
      tops.push(ribbonGeometry(ramp.pts, ramp.width, 9.0, C.highway))
      walls.push(ribbonWalls(ramp.pts, ramp.width, 9.0, 7.7, C.concrete))
      // edge rails
      const left: [number, number][] = []
      const right: [number, number][] = []
      for (let i = 0; i < ramp.pts.length; i++) {
        const p = ramp.pts[i]
        const prev = ramp.pts[Math.max(0, i - 1)]
        const next = ramp.pts[Math.min(ramp.pts.length - 1, i + 1)]
        let dx = next[0] - prev[0]
        let dz = next[1] - prev[1]
        const len = Math.hypot(dx, dz) || 1
        dx /= len
        dz /= len
        const nx = -dz
        const nz = dx
        const o = ramp.width / 2 - 0.35
        left.push([p[0] + nx * o, p[1] + nz * o])
        right.push([p[0] - nx * o, p[1] - nz * o])
      }
      rails.push(ribbonGeometry(left, 0.7, 9.75, C.barrier))
      rails.push(ribbonGeometry(right, 0.7, 9.75, C.barrier))
      // piers
      for (let i = 4; i < ramp.pts.length - 2; i += 9) {
        const p = ramp.pts[i]
        pierGeo.box(p[0], -4, p[1], 3.4, 11.7, 3.4, C.pier, -1, 4, 4, true)
      }
    }
    return { tops, walls, rails, piers: pierGeo.build() }
  }, [model])

  const asphaltMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.95, metalness: 0.02 }), [])
  const plainMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.85, metalness: 0.03 }), [])
  const markMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.7 }), [])

  const roundabout = model.roundabout

  return (
    <group>
      <mesh geometry={built.asphalt} material={asphaltMat} receiveShadow />
      <mesh geometry={built.walk} material={plainMat} castShadow receiveShadow />
      <mesh geometry={built.mark} material={markMat} receiveShadow />
      <mesh geometry={built.bridge} material={plainMat} castShadow receiveShadow />
      <mesh geometry={built.highway} material={plainMat} castShadow receiveShadow />

      {/* riverside boulevards + quay */}
      {built.bankRibbons.map((g, i) => (
        <mesh key={`bank-${i}`} geometry={g} material={asphaltMat} receiveShadow />
      ))}
      {built.bankWalks.map((g, i) => (
        <mesh key={`bankw-${i}`} geometry={g} material={plainMat} receiveShadow />
      ))}
      <mesh geometry={built.bankMarkGeo} material={plainMat} receiveShadow />

      {/* freeway ramps */}
      {rampGeo.tops.map((g, i) => (
        <mesh key={`rt-${i}`} geometry={g} material={asphaltMat} receiveShadow />
      ))}
      {rampGeo.walls.map((g, i) => (
        <mesh key={`rw-${i}`} geometry={g} material={plainMat} castShadow receiveShadow />
      ))}
      {rampGeo.rails.map((g, i) => (
        <mesh key={`rr-${i}`} geometry={g} material={plainMat} castShadow />
      ))}
      <mesh geometry={rampGeo.piers} material={plainMat} castShadow receiveShadow />

      {/* commons roundabout */}
      <group position={[roundabout.x, 0, roundabout.z]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.18, 0]}>
          <ringGeometry args={[27, 47, 56]} />
          <meshStandardMaterial color="#343a3f" roughness={0.95} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.3, 0]}>
          <ringGeometry args={[25.5, 27.5, 56]} />
          <meshStandardMaterial color="#9ba2a7" roughness={0.9} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.34, 0]}>
          <circleGeometry args={[25.5, 56]} />
          <meshStandardMaterial color="#78ac5b" roughness={0.95} />
        </mesh>
      </group>
    </group>
  )
}
