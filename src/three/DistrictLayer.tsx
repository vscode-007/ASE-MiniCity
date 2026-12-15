import { useMemo } from 'react'
import { Html, Line } from '@react-three/drei'
import * as THREE from 'three'
import { useCityStore } from '../store/useCityStore'
import type { CityModel, District } from '../data/types'

// ---------------------------------------------------------------------------
// DistrictLayer — floating labels, boundary lines and selection highlight.
// Labels are DOM elements anchored in 3D, so they track the camera exactly.
// ---------------------------------------------------------------------------

function rectLine(d: District, y: number): [number, number, number][] {
  const { x0, z0, x1, z1 } = d.rect
  return [
    [x0, y, z0],
    [x1, y, z0],
    [x1, y, z1],
    [x0, y, z1],
    [x0, y, z0],
  ]
}

function DistrictLabel({ d }: { d: District }) {
  const selected = useCityStore((s) => s.selectedDistrictId === d.id)
  return (
    <Html
      position={[d.centroid[0], 165, d.centroid[1]]}
      center
      occlude={false}
      style={{ pointerEvents: 'none' }}
      zIndexRange={[10, 0]}
    >
      <div
        className={`select-none whitespace-nowrap rounded-full border px-2.5 py-[3px] text-[10px] font-semibold tracking-[0.16em] uppercase shadow-[0_4px_14px_rgba(0,0,0,0.55)] transition-colors ${
          selected
            ? 'border-teal-accent/80 bg-[#0d1013]/95 text-teal-accent'
            : 'border-white/15 bg-[#0d1013]/85 text-white/85'
        }`}
      >
        {d.name}
      </div>
    </Html>
  )
}

export function DistrictLayer({ model }: { model: CityModel }) {
  const showLabels = useCityStore((s) => s.showLabels)
  const showBoundaries = useCityStore((s) => s.showBoundaries)
  const selectedId = useCityStore((s) => s.selectedDistrictId)

  const selected = useMemo(() => model.districts.find((d) => d.id === selectedId) ?? null, [model, selectedId])

  const highlightGeo = useMemo(() => {
    if (!selected) return null
    const { x0, z0, x1, z1 } = selected.rect
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0)
    g.rotateX(-Math.PI / 2)
    g.translate((x0 + x1) / 2, 4.5, (z0 + z1) / 2)
    return g
  }, [selected])

  return (
    <group>
      {/* district boundaries */}
      {showBoundaries &&
        model.districts.map((d) => (
          <Line
            key={`b-${d.id}`}
            points={rectLine(d, 7)}
            color={d.id === selectedId ? '#5fe0d2' : '#3fb6a8'}
            lineWidth={d.id === selectedId ? 2.4 : 1.4}
            transparent
            opacity={d.id === selectedId ? 0.95 : 0.55}
          />
        ))}

      {/* selected district fill + bright edge */}
      {selected && highlightGeo && (
        <group>
          <mesh geometry={highlightGeo}>
            <meshBasicMaterial color="#3fb6a8" transparent opacity={0.11} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <Line points={rectLine(selected, 8)} color="#5fe0d2" lineWidth={2.6} transparent opacity={0.98} />
          {/* corner markers */}
          {[
            [selected.rect.x0, selected.rect.z0],
            [selected.rect.x1, selected.rect.z0],
            [selected.rect.x1, selected.rect.z1],
            [selected.rect.x0, selected.rect.z1],
          ].map(([x, z], i) => (
            <mesh key={i} position={[x, 8, z]}>
              <sphereGeometry args={[4, 10, 8]} />
              <meshBasicMaterial color="#5fe0d2" />
            </mesh>
          ))}
        </group>
      )}

      {/* floating labels */}
      {showLabels && model.districts.map((d) => <DistrictLabel key={d.id} d={d} />)}
    </group>
  )
}
