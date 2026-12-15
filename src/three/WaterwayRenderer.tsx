import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ribbonGeometry } from './geo'
import { BASIN } from '../data/hydro'
import type { CityModel } from '../data/types'

// ---------------------------------------------------------------------------
// WaterwayRenderer — river + channel ribbons and the harbour basin with a
// lightweight animated water shader (ripples, fresnel, sun sparkle).
// ---------------------------------------------------------------------------

const waterVert = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    vec3 p = position;
    float w1 = sin(p.x * 0.055 + uTime * 1.15) * 0.16;
    float w2 = sin(p.z * 0.072 - uTime * 0.9) * 0.12;
    float w3 = sin((p.x + p.z) * 0.03 + uTime * 0.6) * 0.1;
    p.y += w1 + w2 + w3;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const waterFrag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uSky;
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    // analytic ripple normal
    float dx = cos(vWorld.x * 0.055 + uTime * 1.15) * 0.055 * 0.16
             + cos((vWorld.x + vWorld.z) * 0.03 + uTime * 0.6) * 0.03 * 0.1;
    float dz = cos(vWorld.z * 0.072 - uTime * 0.9) * 0.072 * 0.12
             + cos((vWorld.x + vWorld.z) * 0.03 + uTime * 0.6) * 0.03 * 0.1;
    vec3 N = normalize(vec3(-dx, 1.0, -dz));
    vec3 V = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 2.6);
    vec3 base = mix(uDeep, uShallow, fres * 0.85);
    base = mix(base, uSky, fres * 0.55);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 160.0) * 1.6;
    float glint = pow(max(dot(N, H), 0.0), 40.0) * 0.22;
    vec3 col = base + uSunColor * (spec + glint);
    gl_FragColor = vec4(col, 0.97);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function WaterwayRenderer({ model }: { model: CityModel }) {
  const matRef = useRef<THREE.ShaderMaterial>(null)

  const { riverGeo, channelGeo, basinGeo } = useMemo(() => {
    const river = model.water[0]
    const channel = model.water[1]
    const riverGeo = ribbonGeometry(river.pts, river.width, -1.62)
    const channelGeo = ribbonGeometry(channel.pts, channel.width, -1.62)
    const basinGeo = new THREE.CircleGeometry(1, 72)
    return { riverGeo, channelGeo, basinGeo }
  }, [model])

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(1400, 1900, 900) },
      uSunColor: { value: new THREE.Color('#fff6e8') },
      uDeep: { value: new THREE.Color('#17677f') },
      uShallow: { value: new THREE.Color('#3aa4b7') },
      uSky: { value: new THREE.Color('#cfe2ee') },
    }),
    [],
  )

  useFrame((state) => {
    if (!matRef.current) return
    matRef.current.uniforms.uTime.value = state.clock.elapsedTime
    // track sun each frame so sparkle follows the time of day
    const scene = state.scene
    scene.traverse((o) => {
      if ((o as THREE.DirectionalLight).isDirectionalLight) {
        const l = o as THREE.DirectionalLight
        ;(matRef.current!.uniforms.uSunDir.value as THREE.Vector3).copy(l.position).normalize()
        ;(matRef.current!.uniforms.uSunColor.value as THREE.Color).copy(l.color)
      }
    })
    const fogCol = (scene.fog as THREE.Fog)?.color
    if (fogCol) (matRef.current.uniforms.uSky.value as THREE.Color).copy(fogCol)
  })

  return (
    <group>
      <mesh geometry={riverGeo}>
        <shaderMaterial ref={matRef} uniforms={uniforms} vertexShader={waterVert} fragmentShader={waterFrag} transparent side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={channelGeo}>
        <shaderMaterial uniforms={uniforms} vertexShader={waterVert} fragmentShader={waterFrag} transparent side={THREE.DoubleSide} />
      </mesh>
      {/* open sea beyond the coastline */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.8, 0]}>
        <circleGeometry args={[9500, 72]} />
        <shaderMaterial uniforms={uniforms} vertexShader={waterVert} fragmentShader={waterFrag} transparent side={THREE.DoubleSide} />
      </mesh>
      {/* harbour basin */}
      <mesh
        geometry={basinGeo}
        position={[BASIN.x, -1.62, BASIN.z]}
        rotation={[-Math.PI / 2, 0, -BASIN.rot]}
        scale={[BASIN.rx + 6, BASIN.rz + 6, 1]}
      >
        <shaderMaterial uniforms={uniforms} vertexShader={waterVert} fragmentShader={waterFrag} transparent side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}
