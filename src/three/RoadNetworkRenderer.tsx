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
  asphalt: new THREE.Color('#1d2126'),
  highway: new THREE.Color('#2a2f34'),
  sidewalk: new THREE.Color('#969da2'),
  median: new THREE.Color('#6f9a55'),
  marking: new THREE.Color('#f4f4f2'),
  yellow: new THREE.Color('#e6c34a'),
  concrete: new THREE.Color('#878e94'),
  barrier: new THREE.Color('#b6bcc0'),
  pier: new THREE.Color('#767d83'),
}

// ---- procedural surfaces ---------------------------------------------------
let _asphaltTex: THREE.CanvasTexture | null = null
function asphaltTexture(): THREE.CanvasTexture {
  if (_asphaltTex) return _asphaltTex
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#e6e6e6'
  g.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 5200; i++) {
    const v = 165 + Math.floor(Math.random() * 75)
    g.fillStyle = `rgb(${v},${v},${v})`
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.6, 1.6)
  }
  for (let i = 0; i < 26; i++) {
    const v = 205 + Math.floor(Math.random() * 30)
    g.fillStyle = `rgba(${v},${v},${v},0.35)`
    g.beginPath()
    g.arc(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 22, 0, Math.PI * 2)
    g.fill()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  _asphaltTex = tex
  return tex
}

let _pavingTex: THREE.CanvasTexture | null = null
function pavingTexture(): THREE.CanvasTexture {
  if (_pavingTex) return _pavingTex
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = '#e8e8e8'
  g.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 900; i++) {
    const v = 200 + Math.floor(Math.random() * 45)
    g.fillStyle = `rgba(${v},${v},${v},0.5)`
    g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2)
  }
  g.strokeStyle = '#b9b9b9'
  g.lineWidth = 2
  g.strokeRect(0, 0, 128, 128)
  g.beginPath()
  g.moveTo(64, 0); g.lineTo(64, 128)
  g.moveTo(0, 64); g.lineTo(128, 64)
  g.stroke()
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 4
  _pavingTex = tex
  return tex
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
    // continuous edge lines (all road categories)
    const len = l.to - l.from
    const mid = (l.from + l.to) / 2
    for (const side of [-1, 1]) {
      const off = (half - 1.1) * side
      if (l.axis === 'x') mark.planeXZ(mid, l.coord + off, len, 0.32, 0.19, C.marking)
      else mark.planeXZ(l.coord + off, mid, 0.32, len, 0.19, C.marking)
    }
    if (l.major) {
      // lane separators beyond the green median
      for (const off of [-11.6, -6.6, 6.6, 11.6]) {
        for (let t = l.from + 8; t < l.to - 8; t += 16) {
          const x = l.axis === 'x' ? t : l.coord + off
          const z = l.axis === 'x' ? l.coord + off : t
          if (isWater(x, z, 4)) continue
          if (l.axis === 'x') mark.planeXZ(x, z, 8, 0.3, 0.19, C.marking)
          else mark.planeXZ(x, z, 0.3, 8, 0.19, C.marking)
        }
      }
    }
  }

  // ---- stop lines + lane arrows at major junctions -------------------------
  for (const it of model.intersections) {
    for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      const tdx = -dx
      const tdz = -dz
      const yaw = Math.atan2(-tdz, tdx)
      const stopX = it.x + dx * 27
      const stopZ = it.z + dz * 27
      const rx = -tdz
      const rz = tdx
      if (Math.abs(dx) === 1) {
        mark.planeXZ(stopX, stopZ + rz * 7.5, 1.0, 15, 0.2, C.marking)
      } else {
        mark.planeXZ(stopX + rx * 7.5, stopZ, 15, 1.0, 0.2, C.marking)
      }
      const ax = it.x + dx * 42
      const az = it.z + dz * 42
      mark.arrowXZ(ax + rx * 4.5, az + rz * 4.5, yaw, 6.4, C.marking, 0.2)
      mark.arrowXZ(ax + rx * 10.5, az + rz * 10.5, yaw, 6.4, C.marking, 0.2)
    }
  }

  // ---- zebra crossings beside minor streets --------------------------------
  const majorsL = model.roadLines.filter((l) => l.major)
  const minorsL = model.roadLines.filter((l) => !l.major)
  for (const maj of majorsL) {
    for (const min of minorsL) {
      if (maj.axis === min.axis) continue
      const ew = maj.axis === 'x' ? maj : min
      const ns = maj.axis === 'x' ? min : maj
      if (ns.coord < ew.from + 40 || ns.coord > ew.to - 40) continue
      if (ew.coord < ns.from || ew.coord > ns.to) continue
      const jx = ns.coord
      const jz = ew.coord
      if (waterDistance(jx, jz) < 60) continue
      if (majorsL.some((L) => L.axis === 'z' && Math.abs(L.coord - jx) < 1)) continue
      for (const side of [-1, 1] as const) {
        const bz = jz + side * 21
        for (let k = 0; k < 6; k++) {
          mark.planeXZ(jx, bz + k * 2.3 * side, 13.5, 1.2, 0.2, C.marking)
        }
      }
    }
  }

  // ---- parking bays: visible individual markings --------------------------
  for (const st of model.parkingStalls) {
    const hl = st.len / 2
    const hw = st.width / 2
    if (st.rot === 0) {
      mark.planeXZ(st.x, st.z - hw, st.len, 0.22, 0.19, C.marking)
      mark.planeXZ(st.x, st.z + hw, st.len, 0.22, 0.19, C.marking)
      mark.planeXZ(st.x - hl, st.z, 0.22, st.width, 0.19, C.marking)
      mark.planeXZ(st.x + hl, st.z, 0.22, st.width, 0.19, C.marking)
    } else {
      mark.planeXZ(st.x - hw, st.z, 0.22, st.len, 0.19, C.marking)
      mark.planeXZ(st.x + hw, st.z, 0.22, st.len, 0.19, C.marking)
      mark.planeXZ(st.x, st.z - hl, st.width, 0.22, 0.19, C.marking)
      mark.planeXZ(st.x, st.z + hl, st.width, 0.22, 0.19, C.marking)
    }
  }

  // ---- crosswalks drawn from the structured Crossing data ------------------
  for (const c of model.crossings) {
    if (c.axis === 'x') {
      // crossing the E-W road: bars span the carriageway, stacked along x
      for (let x = c.x0 + 0.65; x < c.x1; x += 2.4) {
        mark.planeXZ(x, (c.z0 + c.z1) / 2, 1.3, c.z1 - c.z0, 0.2, C.marking)
      }
    } else {
      // crossing the N-S road: bars span the carriageway, stacked along z
      for (let z = c.z0 + 0.65; z < c.z1; z += 2.4) {
        mark.planeXZ((c.x0 + c.x1) / 2, z, c.x1 - c.x0, 1.3, 0.2, C.marking)
      }
    }
  }

  // ---- intersection control zones: waiting pads + curb ramps --------------
  for (const it of model.intersections) {
    for (const sx of [-1, 1] as const) {
      for (const sz of [-1, 1] as const) {
        // pedestrian waiting area on each corner
        const px = it.x + sx * 18.5
        const pz = it.z + sz * 18.5
        mark.planeXZ(px, pz - 1.5, 3, 0.2, 0.32, C.marking)
        mark.planeXZ(px, pz + 1.5, 3, 0.2, 0.32, C.marking)
        mark.planeXZ(px - 1.5, pz, 0.2, 3, 0.32, C.marking)
        mark.planeXZ(px + 1.5, pz, 0.2, 3, 0.32, C.marking)
      }
    }
    // curb ramps where each crossing meets the kerb
    for (const c of model.crossings) {
      if (c.intersection !== it.signalIdx) continue
      const cx = (c.x0 + c.x1) / 2
      const cz = (c.z0 + c.z1) / 2
      if (c.axis === 'x') {
        for (const side of [-1, 1] as const) {
          const zK = it.z + side * 16
          const zWalk = zK + side * 1.6
          const zRoad = zK - side * 0.6
          if (side > 0) {
            mark.quad(cx - 1.3, 0.31, zWalk, cx + 1.3, 0.31, zWalk, cx + 1.3, 0.16, zRoad, cx - 1.3, 0.16, zRoad, 0, 0.998, -0.064 * side, 2.6, 1.8, C.sidewalk)
          } else {
            mark.quad(cx + 1.3, 0.31, zWalk, cx - 1.3, 0.31, zWalk, cx - 1.3, 0.16, zRoad, cx + 1.3, 0.16, zRoad, 0, 0.998, -0.064 * side, 2.6, 1.8, C.sidewalk)
          }
        }
      } else {
        for (const side of [-1, 1] as const) {
          const xK = it.x + side * 16
          const xWalk = xK + side * 1.6
          const xRoad = xK - side * 0.6
          if (side > 0) {
            mark.quad(xWalk, 0.31, cz + 1.3, xWalk, 0.31, cz - 1.3, xRoad, 0.16, cz - 1.3, xRoad, 0.16, cz + 1.3, -0.068 * side, 0.998, 0, 2.6, 1.8, C.sidewalk)
          } else {
            mark.quad(xWalk, 0.31, cz - 1.3, xWalk, 0.31, cz + 1.3, xRoad, 0.16, cz + 1.3, xRoad, 0.16, cz - 1.3, -0.068 * side, 0.998, 0, 2.6, 1.8, C.sidewalk)
          }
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

  const asphaltMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: asphaltTexture(),
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
      }),
    [],
  )
  const walkMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        map: pavingTexture(),
        vertexColors: true,
        roughness: 0.9,
        metalness: 0.02,
      }),
    [],
  )
  const plainMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.85, metalness: 0.03 }), [])
  const markMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.7 }), [])

  const roundabout = model.roundabout

  return (
    <group>
      <mesh geometry={built.asphalt} material={asphaltMat} receiveShadow />
      <mesh geometry={built.walk} material={walkMat} castShadow receiveShadow />
      <mesh geometry={built.mark} material={markMat} receiveShadow />
      <mesh geometry={built.bridge} material={plainMat} castShadow receiveShadow />
      <mesh geometry={built.highway} material={plainMat} castShadow receiveShadow />

      {/* riverside boulevards + quay */}
      {built.bankRibbons.map((g, i) => (
        <mesh key={`bank-${i}`} geometry={g} material={asphaltMat} receiveShadow />
      ))}
      {built.bankWalks.map((g, i) => (
        <mesh key={`bankw-${i}`} geometry={g} material={walkMat} receiveShadow />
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
