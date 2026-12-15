import { buildCityModel } from './cityGenerator'

/** Single deterministic city model, built once at module load. */
export const CITY = buildCityModel()
