import { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useCityStore } from '../store/useCityStore'
import { PRESETS, envState } from './env'

/** Smoothly animated sun, ambient, sky, fog and exposure for time-of-day. */
export function EnvironmentController() {
  const timeOfDay = useCityStore((s) => s.timeOfDay)
  const shadowsEnabled = useCityStore((s) => s.shadowsEnabled)

  const sunRef = useRef<THREE.DirectionalLight>(null)
  const ambRef = useRef<THREE.AmbientLight>(null)
  const hemiRef = useRef<THREE.HemisphereLight>(null)
  const skyRef = useRef<THREE.Mesh>(null)

  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)

  // current animated values
  const cur = useRef({
    sunDir: new THREE.Vector3(1400, 1900, 900),
    sunColor: new THREE.Color('#fff6e8'),
    sunInt: 2.9,
    ambColor: new THREE.Color('#bcd0de'),
    ambInt: 0.85,
    skyTop: new THREE.Color('#6fa8d8'),
    skyHorizon: new THREE.Color('#dfe9ef'),
    fogColor: new THREE.Color('#cfdde7'),
    fogNear: 3400,
    fogFar: 9500,
    exposure: 1.0,
    night: 0,
  })

  const target = useRef({
    sunDir: new THREE.Vector3(),
    sunColor: new THREE.Color(),
    sunInt: 0,
    ambColor: new THREE.Color(),
    ambInt: 0,
    skyTop: new THREE.Color(),
    skyHorizon: new THREE.Color(),
    fogColor: new THREE.Color(),
    fogNear: 0,
    fogFar: 0,
    exposure: 1,
    night: 0,
  })

  // apply preset target when time changes
  const applyPreset = (t: 'day' | 'evening' | 'night') => {
    const p = PRESETS[t]
    target.current.sunDir.set(...p.sunDir)
    target.current.sunColor.set(p.sunColor)
    target.current.sunInt = p.sunIntensity
    target.current.ambColor.set(p.ambientColor)
    target.current.ambInt = p.ambientIntensity
    target.current.skyTop.set(p.skyTop)
    target.current.skyHorizon.set(p.skyHorizon)
    target.current.fogColor.set(p.fogColor)
    target.current.fogNear = p.fogNear
    target.current.fogFar = p.fogFar
    target.current.exposure = p.exposure
    target.current.night = t === 'night' ? 1 : t === 'evening' ? 0.45 : 0
  }
  applyPreset('day')

  // initialise scene fog once
  if (!scene.fog) scene.fog = new THREE.Fog('#cfdde7', 3400, 9500)

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const k = 1 - Math.exp(-2.2 * dt)
    const c = cur.current
    const t = target.current
    applyPreset(timeOfDay)

    c.sunDir.lerp(t.sunDir, k)
    c.sunColor.lerp(t.sunColor, k)
    c.ambColor.lerp(t.ambColor, k)
    c.skyTop.lerp(t.skyTop, k)
    c.skyHorizon.lerp(t.skyHorizon, k)
    c.fogColor.lerp(t.fogColor, k)
    c.sunInt += (t.sunInt - c.sunInt) * k
    c.ambInt += (t.ambInt - c.ambInt) * k
    c.fogNear += (t.fogNear - c.fogNear) * k
    c.fogFar += (t.fogFar - c.fogFar) * k
    c.exposure += (t.exposure - c.exposure) * k
    c.night += (t.night - c.night) * k

    envState.night = c.night

    const sun = sunRef.current
    const amb = ambRef.current
    const hemi = hemiRef.current
    if (sun) {
      sun.position.copy(c.sunDir)
      sun.color.copy(c.sunColor)
      sun.intensity = c.sunInt
      sun.castShadow = shadowsEnabled
    }
    if (amb) {
      amb.color.copy(c.ambColor)
      amb.intensity = c.ambInt
    }
    if (hemi) {
      hemi.color.copy(c.skyHorizon)
      hemi.groundColor.copy(c.fogColor)
      hemi.intensity = 0.35 + c.night * 0.1
    }
    const fog = scene.fog as THREE.Fog
    if (fog) {
      fog.color.copy(c.fogColor)
      fog.near = c.fogNear
      fog.far = c.fogFar
    }
    scene.background = c.fogColor
    gl.toneMappingExposure = c.exposure

    // sky dome uniforms
    const sky = skyRef.current
    if (sky) {
      const mat = sky.material as THREE.ShaderMaterial
      mat.uniforms.uTop.value.copy(c.skyTop)
      mat.uniforms.uHorizon.value.copy(c.skyHorizon)
      mat.uniforms.uSunDir.value.copy(c.sunDir).normalize()
      mat.uniforms.uSunColor.value.copy(c.sunColor)
      mat.uniforms.uNight.value = c.night
    }
  })

  const skyUniforms = {
    uTop: { value: new THREE.Color('#6fa8d8') },
    uHorizon: { value: new THREE.Color('#dfe9ef') },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color('#fff6e8') },
    uNight: { value: 0 },
  }

  return (
    <>
      <directionalLight
        ref={sunRef}
        position={[1400, 1900, 900]}
        intensity={2.9}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-1900}
        shadow-camera-right={1900}
        shadow-camera-top={1900}
        shadow-camera-bottom={-1900}
        shadow-camera-near={200}
        shadow-camera-far={6000}
        shadow-bias={-0.0004}
      />
      <ambientLight ref={ambRef} intensity={0.85} color="#bcd0de" />
      <hemisphereLight ref={hemiRef} intensity={0.35} color="#dfe9ef" groundColor="#8a9a86" />

      {/* gradient sky dome */}
      <mesh ref={skyRef} frustumCulled={false} renderOrder={-1000}>
        <sphereGeometry args={[11000, 24, 16]} />
        <shaderMaterial
          side={THREE.BackSide}
          depthWrite={false}
          fog={false}
          uniforms={skyUniforms}
          vertexShader={`
            varying vec3 vDir;
            void main() {
              vDir = normalize(position);
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `}
          fragmentShader={`
            uniform vec3 uTop;
            uniform vec3 uHorizon;
            uniform vec3 uSunDir;
            uniform vec3 uSunColor;
            uniform float uNight;
            varying vec3 vDir;
            void main() {
              float h = clamp(vDir.y * 1.6, 0.0, 1.0);
              vec3 col = mix(uHorizon, uTop, pow(h, 0.75));
              float sun = pow(max(dot(normalize(vDir), normalize(uSunDir)), 0.0), 260.0);
              float halo = pow(max(dot(normalize(vDir), normalize(uSunDir)), 0.0), 8.0);
              col += uSunColor * (sun * 1.4 + halo * 0.16) * (1.0 - uNight * 0.75);
              // stars at night
              if (uNight > 0.02 && vDir.y > 0.05) {
                vec3 p = floor(vDir * 260.0);
                float n = fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
                float star = step(0.9975, n) * uNight;
                col += vec3(star) * (0.6 + 0.4 * sin(n * 40.0));
              }
              gl_FragColor = vec4(col, 1.0);
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }
          `}
        />
      </mesh>
    </>
  )
}
