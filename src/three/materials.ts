import * as THREE from 'three'
import { makeFacadeTexture, makeWindowMaskTexture } from './geo'
import { envState } from './env'

// ---------------------------------------------------------------------------
// Shared city materials — created once, updated per-frame by
// EnvironmentController (night window glow) and reused by BuildingRenderer,
// LandmarksLayer and any future modules.
// ---------------------------------------------------------------------------

export const facadeTex = /* lazy singleton */ (() => {
  let tex: THREE.CanvasTexture | null = null
  return () => (tex ??= makeFacadeTexture())
})()

export const windowMaskTex = (() => {
  let tex: THREE.CanvasTexture | null = null
  return () => (tex ??= makeWindowMaskTexture())
})()

export const facadeMat = new THREE.MeshStandardMaterial({
  map: facadeTex(),
  emissiveMap: windowMaskTex(),
  emissive: new THREE.Color('#ffffff'),
  emissiveIntensity: 0,
  vertexColors: true,
  roughness: 0.86,
  metalness: 0.02,
})

export const glassMat = new THREE.MeshStandardMaterial({
  emissiveMap: windowMaskTex(),
  emissive: new THREE.Color('#ffffff'),
  emissiveIntensity: 0,
  vertexColors: true,
  roughness: 0.16,
  metalness: 0.55,
  envMapIntensity: 1.2,
})

export const roofMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.92,
  metalness: 0.04,
})

export const lampMat = new THREE.MeshStandardMaterial({
  color: '#23282d',
  emissive: new THREE.Color('#ffd9a0'),
  emissiveIntensity: 0,
  roughness: 0.5,
})

export const metalMat = new THREE.MeshStandardMaterial({
  color: '#7d858c',
  roughness: 0.55,
  metalness: 0.5,
})

/** Called every frame — keeps night illumination in sync with envState. */
export function updateNightMaterials() {
  const n = envState.night
  facadeMat.emissiveIntensity = n * 0.85
  glassMat.emissiveIntensity = n * 1.35
  lampMat.emissiveIntensity = n * 2.6
}
