import { useMemo, useRef, useCallback } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { MeshBuilder } from './geo'
import { facadeMat, glassMat, roofMat, updateNightMaterials } from './materials'
import { useCityStore } from '../store/useCityStore'
import type { Building, CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// BuildingRenderer — merges every building into 3 draw calls (facades, glass,
// roofs). Individual selection works via a per-vertex `buildingId` attribute.
// ---------------------------------------------------------------------------

const SOLID_COLORS = ['#e8eaec', '#dde1e4', '#d2d7da', '#eff1f2', '#e3e0da', '#c9ced3', '#dcd8d0', '#dfe2e5']
const BRICK_COLORS = ['#b98a72', '#a97f68', '#c49a80', '#9d7460']
const INDUSTRIAL_COLORS = ['#b7bdc2', '#a9b0b6', '#c2c8cc', '#9aa2a8']
const HOUSE_COLORS = ['#efe7da', '#e6ded2', '#dfe6e8', '#eadfd0', '#e9e4d6', '#d8dfd4', '#e4ddd0']
const GLASS_COLORS = ['#7fa9c9', '#6f9fc4', '#92b9d6', '#6795bd', '#88b3d4', '#7aa7cb']
const GLASS_DARK = ['#5d83a6', '#55799c', '#668dae', '#527698', '#6189ae']
const ROOF_DARK = ['#4d5459', '#565d62', '#454b50', '#5a6166']
const HOUSE_ROOF = ['#8f5a48', '#5d6167', '#7a4f42', '#4e565e', '#6d5347']

function pick(arr: string[], seed: number): THREE.Color {
  return new THREE.Color(arr[Math.floor(seed * arr.length) % arr.length])
}

interface Built {
  facadeGeo: THREE.BufferGeometry
  glassGeo: THREE.BufferGeometry
  roofGeo: THREE.BufferGeometry
  detailGeo: THREE.BufferGeometry
}

const AWNING = ['#b3453c', '#2f6fb8', '#3f8a5f', '#c98a2f', '#8a4fa8', '#c96a4e']
const SIGNBAND = ['#28303a', '#3a2f28', '#2f3a30', '#382838', '#33333a']
const DOOR_C = new THREE.Color('#333a42')
const FRAME_C = new THREE.Color('#d9dde1')
const CANOPY_C = new THREE.Color('#3a4149')
const RAIL_C = new THREE.Color('#565e66')
const STEP_C = new THREE.Color('#c4c8cb')

function buildGeometries(model: CityModel): Built {
  const facade = new MeshBuilder()
  const glass = new MeshBuilder()
  const roof = new MeshBuilder()
  const detail = new MeshBuilder()

  model.buildings.forEach((b, i) => {
    const id = i
    const s = ((i * 2654435761) % 1000) / 1000 // deterministic tint seed
    const tileW = b.style === 'house' ? 7 : 16
    const tileH = b.style === 'house' ? 7.2 : 14.4
    const isGlass = b.style === 'glass' || b.style === 'glassDark'

    let wallColor: THREE.Color
    if (b.style === 'brick') wallColor = pick(BRICK_COLORS, s)
    else if (b.style === 'industrial') wallColor = pick(INDUSTRIAL_COLORS, s)
    else if (b.style === 'house') wallColor = pick(HOUSE_COLORS, s)
    else if (b.style === 'glass') wallColor = pick(GLASS_COLORS, s)
    else if (b.style === 'glassDark') wallColor = pick(GLASS_DARK, s)
    else wallColor = pick(SOLID_COLORS, s)
    // subtle per-building brightness variation
    wallColor.multiplyScalar(0.94 + s * 0.12)

    const target = isGlass ? glass : facade
    const roofColor = b.style === 'house' ? pick(HOUSE_ROOF, s) : pick(ROOF_DARK, s)

    const emitTopCap = (y: number, w: number, d: number, cx: number, cz: number) => {
      roof.box(cx, y, cz, w + 0.6, 0.7, d + 0.6, roofColor, id, tileW, tileH, true)
    }

    // ---- ground floor: face the nearest street ------------------------------
    let bestD = Infinity
    let fdx = 0
    let fdz = 0
    for (const l of model.roadLines) {
      if (l.axis === 'x') {
        const cx2 = Math.max(l.from, Math.min(l.to, b.x))
        const dd = Math.hypot(cx2 - b.x, l.coord - b.z)
        if (dd < bestD) {
          bestD = dd
          fdx = cx2 - b.x
          fdz = l.coord - b.z
        }
      } else {
        const cz2 = Math.max(l.from, Math.min(l.to, b.z))
        const dd = Math.hypot(b.x - l.coord, cz2 - b.z)
        if (dd < bestD) {
          bestD = dd
          fdx = l.coord - b.x
          fdz = cz2 - b.z
        }
      }
    }
    const alongX = Math.abs(fdx) >= Math.abs(fdz)
    const sign = (alongX ? fdx : fdz) >= 0 ? 1 : -1
    const span = alongX ? b.d : b.w
    /** box on the street-facing facade (lateral offset, protrusion, colour, target). */
    const faceBox = (
      lateral: number,
      height: number,
      y: number,
      width: number,
      outCenter: number,
      thickness: number,
      color: THREE.Color,
      target2: MeshBuilder,
      gid: number,
    ) => {
      if (alongX) {
        target2.box(b.x + sign * (b.w / 2 + outCenter), y, b.z + lateral, thickness, height, width, color, gid, 4, 4, true)
      } else {
        target2.box(b.x + lateral, y, b.z + sign * (b.d / 2 + outCenter), width, height, thickness, color, gid, 4, 4, true)
      }
    }

    const cat = b.category
    const isShop = /Shop|Retail|Store|Cafe|Restaurant|Market|Boutique|Mixed/i.test(cat)
    const isHome = /House|Apartment|Residence|Home|Villa|Townhouse|Condo/i.test(cat)
    const isInd = /Warehouse|Factory|Industrial|Depot|Workshop|Plant/i.test(cat)
    const isOffice = !isShop && !isHome && !isInd && b.h >= 30

    // entrance: frame + door leaf on every building
    faceBox(0, 2.75, 0, 2.5, 0.06, 0.15, FRAME_C, detail, id)
    faceBox(0, 2.45, 0, 1.9, 0.12, 0.14, DOOR_C, detail, id)

    if (isShop) {
      faceBox(0, 3.1, 0.3, span * 0.74, 0.07, 0.13, new THREE.Color('#a8cad8'), glass, id)
      faceBox(0, 0.95, 3.6, span * 0.72, 0.12, 0.2, pick(SIGNBAND, s), detail, id)
      faceBox(0, 0.16, 3.2, span * 0.68, 0.6, 1.1, pick(AWNING, s), detail, id)
      faceBox(0, 0.14, 0, span * 0.5, 0.5, 0.9, STEP_C, detail, id)
    } else if (isOffice) {
      faceBox(0, 4.6, 0, span * 0.66, 0.07, 0.13, new THREE.Color('#9fc0d2'), glass, id)
      faceBox(0, 0.32, 5.0, span * 0.6, 0.75, 1.5, CANOPY_C, detail, id)
    } else if (isInd) {
      faceBox(0, 4.9, 0, Math.min(9, span * 0.5), 0.07, 0.14, new THREE.Color('#565f68'), detail, id)
      faceBox(0, 2.3, 0, 1.4, Math.min(9, span * 0.5) + 1.6, 0.14, DOOR_C, detail, id)
    } else if (isHome && b.style !== 'house') {
      faceBox(0, 0.3, 0, 3.2, 0.7, 1.3, STEP_C, detail, id)
      faceBox(0, 0.22, 3.1, 3.0, 0.6, 1.2, CANOPY_C, detail, id)
    } else if (b.style === 'house') {
      faceBox(0, 0.38, 0, 2.8, 0.75, 1.4, STEP_C, detail, id)
      faceBox(0, 0.24, 3.0, 2.6, 0.65, 1.25, CANOPY_C, detail, id)
      for (const lat of [-span * 0.3, span * 0.3]) {
        faceBox(lat, 1.5, 1.4, 1.3, 0.04, 0.1, new THREE.Color('#2b3a44'), detail, id)
      }
    } else if (isHome) {
      faceBox(0, 0.3, 0, 3.0, 0.6, 1.1, STEP_C, detail, id)
    }

    // balconies on residential towers
    if (isHome && b.h >= 14 && b.h <= 90 && span > 8) {
      let nBal = 0
      for (let y = 5.4; y < b.h - 3.5 && nBal < 7; y += 3.3, nBal++) {
        faceBox(0, 0.14, y, 2.9, 1.05, 2.3, STEP_C, detail, id)
        faceBox(0, 0.92, y + 0.14, 2.9, 2.16, 0.1, RAIL_C, detail, id)
        for (const lat of [-1.4, 1.4]) faceBox(lat, 0.92, y + 0.14, 0.1, 2.16, 0.1, RAIL_C, detail, id)
      }
    }
    if (isOffice && b.h > 45) {
      for (const lat of [-span * 0.36, span * 0.36]) {
        faceBox(lat, 4.8, 0, 0.35, 0.1, 0.18, CANOPY_C, detail, id)
      }
    }

    switch (b.roof) {
      case 'setback': {
        const h1 = b.h * 0.72
        const w2 = b.w * 0.62
        const d2 = b.d * 0.62
        target.box(b.x, 0, b.z, b.w, h1, b.d, wallColor, id, tileW, tileH, false)
        target.box(b.x, h1, b.z, w2, b.h - h1, d2, wallColor, id, tileW, tileH, false)
        emitTopCap(b.h, w2, d2, b.x, b.z)
        break
      }
      case 'crown': {
        target.box(b.x, 0, b.z, b.w, b.h, b.d, wallColor, id, tileW, tileH, false)
        emitTopCap(b.h, b.w, b.d, b.x, b.z)
        const cw = b.w * 0.42
        const cd = b.d * 0.42
        roof.box(b.x, b.h + 0.7, b.z, cw, Math.min(14, b.h * 0.12) + 4, cd, roofColor, id, tileW, tileH, true)
        // antenna
        if (b.h > 120) roof.box(b.x, b.h + 0.7 + Math.min(14, b.h * 0.12) + 4, b.z, 0.7, 18, 0.7, roofColor, id, 4, 4, true)
        break
      }
      case 'pyramid': {
        target.box(b.x, 0, b.z, b.w, b.h, b.d, wallColor, id, tileW, tileH, false)
        roof.pyramid(b.x, b.h, b.z, b.w + 1.2, b.d + 1.2, Math.min(b.w, b.d) * 0.52 + 1.5, roofColor, id)
        break
      }
      case 'sloped': {
        target.box(b.x, 0, b.z, b.w, b.h, b.d, wallColor, id, tileW, tileH, false)
        roof.gable(b.x, b.h, b.z, b.w + 1, b.d + 1, Math.min(b.w, b.d) * 0.4 + 1.2, roofColor, id)
        break
      }
      default: {
        target.box(b.x, 0, b.z, b.w, b.h, b.d, wallColor, id, tileW, tileH, false)
        emitTopCap(b.h, b.w, b.d, b.x, b.z)
        // rooftop mechanical units for low/mid buildings
        if (b.h < 60 && b.style !== 'house' && s > 0.62) {
          const nUnits = s > 0.85 ? 3 : 1
          for (let u = 0; u < nUnits; u++) {
            const ux = b.x + (u - nUnits / 2) * (b.w * 0.24)
            const uz = b.z + ((s * 97 + u * 13) % 10) / 10 * b.d * 0.5 - b.d * 0.25
            roof.box(ux, b.h + 0.7, uz, 2.6 + (u % 2), 1.8 + (u % 3) * 0.6, 2.4, roofColor, id, 4, 4, true)
          }
        }
        break
      }
    }
  })

  return {
    facadeGeo: facade.build(),
    glassGeo: glass.build(),
    roofGeo: roof.build(),
    detailGeo: detail.build(),
  }
}

/** Teal outline + soft glow around the selected building. */
function BuildingHighlight({ model }: { model: CityModel }) {
  const selectedId = useCityStore((s) => s.selectedBuildingId)
  const b = useMemo(() => {
    if (!selectedId) return null
    return model.buildings.find((x) => x.id === selectedId) ?? null
  }, [selectedId, model])

  const edges = useMemo(() => {
    if (!b) return null
    const g = new THREE.BoxGeometry(b.w + 1.6, b.h + 1.6, b.d + 1.6)
    const e = new THREE.EdgesGeometry(g)
    g.dispose()
    return e
  }, [b])

  if (!b || !edges) return null
  return (
    <group position={[b.x, 0, b.z]}>
      <mesh position={[0, b.h / 2, 0]}>
        <boxGeometry args={[b.w + 1.6, b.h + 1.6, b.d + 1.6]} />
        <meshBasicMaterial color="#3fb6a8" transparent opacity={0.14} depthWrite={false} />
      </mesh>
      <lineSegments geometry={edges} position={[0, 0, 0]}>
        <lineBasicMaterial color="#5fe0d2" transparent opacity={0.95} />
      </lineSegments>
      {/* ground marker */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.5, 0]}>
        <ringGeometry args={[Math.max(b.w, b.d) * 0.75, Math.max(b.w, b.d) * 0.75 + 1.6, 40]} />
        <meshBasicMaterial color="#3fb6a8" transparent opacity={0.7} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

export function BuildingRenderer({ model }: { model: CityModel }) {
  const { facadeGeo, glassGeo, roofGeo, detailGeo } = useMemo(() => buildGeometries(model), [model])
  const detailMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.82, metalness: 0.05 }),
    [],
  )
  const selectBuilding = useCityStore((s) => s.selectBuilding)
  const hoverRef = useRef<string | null>(null)

  const resolveId = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      const obj = e.object as THREE.Mesh
      const geo = obj.geometry
      const attr = geo.getAttribute('buildingId') as THREE.BufferAttribute | undefined
      if (!attr || !e.face) return null
      const idx = attr.getX(e.face.a)
      if (idx < 0) return null
      const b = model.buildings[Math.floor(idx)]
      return b ? b.id : null
    },
    [model],
  )

  const onClick = useCallback(
    (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation()
      const id = resolveId(e)
      selectBuilding(id)
    },
    [resolveId, selectBuilding],
  )

  const onMove = useCallback(
    (e: ThreeEvent<PointerEvent>) => {
      const id = resolveId(e)
      if (id !== hoverRef.current) {
        hoverRef.current = id
        document.body.style.cursor = id ? 'pointer' : 'auto'
      }
    },
    [resolveId],
  )

  useFrame(() => {
    updateNightMaterials()
  })

  return (
    <group>
      <mesh geometry={facadeGeo} material={facadeMat} castShadow receiveShadow onClick={onClick} onPointerMove={onMove} />
      <mesh geometry={glassGeo} material={glassMat} castShadow receiveShadow onClick={onClick} onPointerMove={onMove} />
      <mesh geometry={roofGeo} material={roofMat} castShadow receiveShadow onClick={onClick} onPointerMove={onMove} />
      <mesh geometry={detailGeo} material={detailMat} castShadow receiveShadow onClick={onClick} onPointerMove={onMove} />
      <BuildingHighlight model={model} />
    </group>
  )
}
