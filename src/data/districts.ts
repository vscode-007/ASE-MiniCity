import type { District, DistrictId } from './types'

// Geographic layout of Meridian City (units ≈ metres, city core spans ±1300).
// The river curves through the eastern half; districts are arranged around it.

const defs: {
  id: DistrictId
  name: string
  description: string
  icon: string
  rect: [number, number, number, number]
  accent: string
}[] = [
  { id: 'residential', name: 'Residential', description: 'Housing & Neighbourhoods', icon: 'home', rect: [-1300, -1300, -430, -540], accent: '#8fbf7f' },
  { id: 'government', name: 'Government', description: 'Government & Institutions', icon: 'civic', rect: [-400, -1300, 420, -800], accent: '#a8b6c8' },
  { id: 'technology', name: 'Technology', description: 'Technology & Innovation', icon: 'chip', rect: [840, -1300, 1330, -440], accent: '#6fc3e8' },
  { id: 'commercial', name: 'Commercial', description: 'Retail & Commerce', icon: 'shop', rect: [-1300, -500, -450, 240], accent: '#e8c56f' },
  { id: 'financial', name: 'Financial', description: 'Finance & Capital Markets', icon: 'tower', rect: [-410, -760, 600, -40], accent: '#3fb6a8' },
  { id: 'healthcare', name: 'Healthcare', description: 'Health & Medical Services', icon: 'cross', rect: [860, -400, 1330, 320], accent: '#e88f8f' },
  { id: 'education', name: 'Education', description: 'Education & Research', icon: 'book', rect: [-1300, 300, -470, 1340], accent: '#b79fe0' },
  { id: 'entertainment', name: 'Entertainment', description: 'Culture, Sport & Leisure', icon: 'star', rect: [-400, 20, 340, 850], accent: '#e8a45f' },
  { id: 'transport', name: 'Transport', description: 'Mobility & Gateways', icon: 'transit', rect: [-720, 920, 340, 1400], accent: '#7fa8d8' },
  { id: 'industrial', name: 'Industrial', description: 'Industry & Logistics', icon: 'factory', rect: [860, 380, 1330, 1400], accent: '#c8a070' },
]

export const DISTRICTS: District[] = defs.map((d) => ({
  id: d.id,
  name: d.name,
  description: d.description,
  icon: d.icon,
  rect: { x0: d.rect[0], z0: d.rect[1], x1: d.rect[2], z1: d.rect[3] },
  accent: d.accent,
  centroid: [(d.rect[0] + d.rect[2]) / 2, (d.rect[1] + d.rect[3]) / 2],
  buildingCount: 0, // filled by generator
}))

/** Camera framing for each district (computed from rect + river-aware offsets). */
export function districtFocus(d: District): { pos: [number, number, number]; target: [number, number, number] } {
  const { x0, z0, x1, z1 } = d.rect
  const cx = (x0 + x1) / 2
  const cz = (z0 + z1) / 2
  const span = Math.max(x1 - x0, z1 - z0)
  const dist = span * 1.55
  return {
    pos: [cx + dist * 0.42, dist * 0.72, cz + dist * 0.78],
    target: [cx, 0, cz],
  }
}
