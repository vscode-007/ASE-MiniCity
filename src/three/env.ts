import type { TimeOfDay } from '../store/useCityStore'

/** Shared environment state — written by EnvironmentController each frame,
 *  read by building / streetlight materials to drive night illumination.
 *  This keeps lighting concerns decoupled from the renderer modules. */
export const envState = {
  night: 0, // 0 = full day, 1 = full night
}

export interface EnvPreset {
  sunDir: [number, number, number]
  sunColor: string
  sunIntensity: number
  ambientColor: string
  ambientIntensity: number
  skyTop: string
  skyHorizon: string
  fogColor: string
  fogNear: number
  fogFar: number
  exposure: number
}

export const PRESETS: Record<TimeOfDay, EnvPreset> = {
  day: {
    sunDir: [1400, 1900, 900],
    sunColor: '#fff6e8',
    sunIntensity: 2.9,
    ambientColor: '#bcd0de',
    ambientIntensity: 0.85,
    skyTop: '#6fa8d8',
    skyHorizon: '#dfe9ef',
    fogColor: '#cfdde7',
    fogNear: 3400,
    fogFar: 9500,
    exposure: 1.0,
  },
  evening: {
    sunDir: [-1700, 420, -700],
    sunColor: '#ff9e5f',
    sunIntensity: 2.1,
    ambientColor: '#8fa2c0',
    ambientIntensity: 0.55,
    skyTop: '#33517a',
    skyHorizon: '#f0a86e',
    fogColor: '#d9a37c',
    fogNear: 2800,
    fogFar: 8200,
    exposure: 1.02,
  },
  night: {
    sunDir: [700, 1300, -900],
    sunColor: '#8fa8d8',
    sunIntensity: 0.32,
    ambientColor: '#3c4c6c',
    ambientIntensity: 0.3,
    skyTop: '#05070d',
    skyHorizon: '#131f33',
    fogColor: '#0b111c',
    fogNear: 2200,
    fogFar: 7200,
    exposure: 1.15,
  },
}
