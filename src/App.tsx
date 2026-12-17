import { useEffect, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { useCityStore, OVERVIEW_POS, OVERVIEW_TARGET } from './store/useCityStore'
import { CITY } from './data/city'
import { EnvironmentController } from './three/EnvironmentController'
import { TerrainRenderer } from './three/TerrainRenderer'
import { WaterwayRenderer } from './three/WaterwayRenderer'
import { RoadNetworkRenderer } from './three/RoadNetworkRenderer'
import { BuildingRenderer } from './three/BuildingRenderer'
import { VegetationRenderer } from './three/VegetationRenderer'
import { VehicleLayer } from './three/VehicleLayer'
import { InhabitantsLayer } from './three/InhabitantsLayer'
import { StreetlightLayer } from './three/StreetlightLayer'
import { TrafficSignals } from './three/TrafficSignals'
import { StreetFurniture } from './three/StreetFurniture'
import { LandmarksLayer } from './three/LandmarksLayer'
import { DistrictLayer } from './three/DistrictLayer'
import { CameraController } from './three/CameraController'
import { TopBar } from './ui/TopBar'
import { startSimClient } from './sim/simClient'
import { CityExplorer } from './ui/CityExplorer'
import { BottomDock } from './ui/BottomDock'
import { SideColumn } from './ui/SideColumn'

export default function App() {
  const [booted, setBooted] = useState(false)
  const debugFreeze = useCityStore((s) => s.debugFreeze)

  // hide the boot overlay after the first rendered frame
  useEffect(() => {
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setTimeout(() => setBooted(true), 350))
    })
    return () => {
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
    }
  }, [])

  // keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const s = useCityStore.getState()
        s.selectBuilding(null)
        s.setSearchQuery('')
        s.setSidePanel('none')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // dev-only hook for automated verification / smoke tests
  useEffect(() => {
    if (import.meta.env.DEV) {
      ;(window as unknown as Record<string, unknown>).__mc = { store: useCityStore, city: CITY }
    }
  }, [])

  // connect to the autonomous simulation server (Phase 2) — the renderer
  // only reads world state; the simulation itself never depends on this app
  useEffect(() => {
    startSimClient()
  }, [])

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0a0c0e]">
      <Canvas
        shadows
        frameloop={debugFreeze ? 'never' : 'always'}
        dpr={[1, 1.75]}
        onCreated={({ scene, camera }) => {
          if (import.meta.env.DEV) {
            const w = window as unknown as { __mc?: Record<string, unknown> }
            if (w.__mc) {
              w.__mc.scene = scene
              // dev helper: identify what is rendered at a screen pixel
              const ray = new THREE.Raycaster()
              w.__mc.pick = (sx: number, sy: number) => {
                ray.setFromCamera(
                  new THREE.Vector2((sx / window.innerWidth) * 2 - 1, -(sy / window.innerHeight) * 2 + 1),
                  camera,
                )
                const hits = ray.intersectObjects(scene.children, true)
                return hits.slice(0, 6).map((h) => {
                  const obj = h.object as THREE.Mesh
                  const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material
                  const sm = mat as THREE.MeshStandardMaterial | undefined
                  obj.geometry.computeBoundingBox()
                  const bb = obj.geometry.boundingBox
                  const im = obj as THREE.InstancedMesh
                  return {
                    name: obj.name || obj.type,
                    parent: obj.parent?.name || obj.parent?.type || '',
                    point: [+h.point.x.toFixed(1), +h.point.y.toFixed(1), +h.point.z.toFixed(1)],
                    baseColor: sm?.color ? `#${sm.color.getHexString()}` : null,
                    vertexColors: !!sm?.vertexColors,
                    instanced: im.isInstancedMesh ? im.count : 0,
                    bbox: bb
                      ? [
                          [+bb.min.x.toFixed(1), +bb.min.z.toFixed(1)],
                          [+bb.max.x.toFixed(1), +bb.max.z.toFixed(1)],
                        ]
                      : null,
                    visible: obj.visible,
                  }
                })
              }
            }
          }
        }}
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ fov: 42, near: 2, far: 16000, position: OVERVIEW_POS }}
        onPointerMissed={() => useCityStore.getState().selectBuilding(null)}
      >
        <EnvironmentController />
        <TerrainRenderer model={CITY} />
        <WaterwayRenderer model={CITY} />
        <RoadNetworkRenderer model={CITY} />
        <LandmarksLayer model={CITY} />
        <BuildingRenderer model={CITY} />
        <VegetationRenderer model={CITY} />
        <VehicleLayer model={CITY} />
        <StreetlightLayer model={CITY} />
        <TrafficSignals model={CITY} />
        <StreetFurniture model={CITY} />
        <InhabitantsLayer model={CITY} />
        <DistrictLayer model={CITY} />
        <CameraController />
      </Canvas>

      {/* interface */}
      <TopBar />
      <CityExplorer />
      <SideColumn />
      <BottomDock />

      {/* boot overlay */}
      <div
        className={`pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0a0c0e] transition-opacity duration-700 ${
          booted ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-teal-accent/50 bg-teal-accent/10">
          <svg width="26" height="26" viewBox="0 0 14 14" fill="none" aria-hidden>
            <rect x="1" y="7" width="2.4" height="6" fill="#3fb6a8" />
            <rect x="4.2" y="4" width="2.4" height="9" fill="#3fb6a8" opacity="0.85" />
            <rect x="7.4" y="1.5" width="2.4" height="11.5" fill="#3fb6a8" />
            <rect x="10.6" y="5.5" width="2.4" height="7.5" fill="#3fb6a8" opacity="0.7" />
          </svg>
        </span>
        <div className="mt-4 text-[15px] font-semibold tracking-[0.4em] text-white/90">MERIDIAN</div>
        <div className="mt-1.5 text-[9px] tracking-[0.36em] text-white/40">METROPOLITAN DIGITAL TWIN</div>
        <div className="mt-6 h-[2px] w-44 overflow-hidden rounded bg-white/10">
          <div className="h-full w-1/2 animate-pulse rounded bg-teal-accent" />
        </div>
        <div className="mt-3 text-[9px] tracking-[0.24em] text-white/30 uppercase">Initialising metropolis</div>
      </div>
    </div>
  )
}
