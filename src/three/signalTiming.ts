// ---------------------------------------------------------------------------
// signalTiming — single source of truth for the demo traffic-signal cycle,
// shared by TrafficSignals (lamp colours) and VehicleLayer (demo drivers
// stopping at red), plus a live feed of crossing pedestrians so drivers can
// yield at zebra crossings. Phase 1 is visual-only: this drives graphics
// behaviour, never any simulation state.
// ---------------------------------------------------------------------------

/**
 * Configurable demo signal timings (seconds). Opposing movements can never
 * share a green: the cycle alternates the two axes exclusively, with an
 * all-red clearance interval after each amber so junction-clearing traffic
 * never meets a released movement inside the box.
 */
export const signalConfig = {
  cycle: 22,
  green: 6.5,
  amber: 1.5,
  allRed: 2,
  /** per-junction phase offset so a corridor does not ripple in lockstep */
  offsetStep: 1.7,
}

/** segment index: 0 EW-green, 1 EW-amber, 2 NS-green, 3 NS-amber, 4/5 all-red */
export function junctionSeg(jIdx: number, t: number): 0 | 1 | 2 | 3 | 4 | 5 {
  const { cycle, green, amber, allRed, offsetStep } = signalConfig
  const local = ((t + jIdx * offsetStep) % cycle + cycle) % cycle
  let seg: 0 | 1 | 2 | 3 | 4 | 5 =
    local < green
      ? 0
      : local < green + amber
        ? 1
        : local < green + amber + allRed
          ? 4
          : local < green * 2 + amber + allRed
            ? 2
            : local < green * 2 + amber * 2 + allRed
              ? 3
              : 5
  // alternate which axis goes first per junction
  if (jIdx % 2 === 1 && seg <= 3) seg = (seg < 2 ? seg + 2 : seg - 2) as 0 | 1 | 2 | 3
  return seg
}

/** state of the approach serving traffic along `ns` axis (true = N-S road) */
export function approachState(jIdx: number, ns: boolean, t: number): 'green' | 'amber' | 'red' {
  const seg = junctionSeg(jIdx, t)
  const green = ns ? seg === 2 : seg === 0
  const amber = ns ? seg === 3 : seg === 1
  return green ? 'green' : amber ? 'amber' : 'red'
}

/**
 * Pedestrian signal for a crossing over the road served by `crossNs`
 * (true = the crossing lies across the N-S road). Walk is permitted only
 * while that road holds red for vehicles — never during green/amber of the
 * conflicting movement, by construction.
 */
export function pedWalk(jIdx: number, crossNs: boolean, t: number): boolean {
  return approachState(jIdx, crossNs, t) === 'red'
}

/**
 * Live positions of pedestrians currently crossing on their zebra paths.
 * Written every frame by InhabitantsLayer while residents are visible;
 * VehicleLayer reads it to stop demo traffic for people in the road.
 */
export const crossFeed = {
  /** wall time (s) of the last write; stale > 0.5 s means "nobody live" */
  t: -1e9,
  x: new Float32Array(0),
  z: new Float32Array(0),
  n: 0,
}

/**
 * Live feed of moving vehicles (position, travel direction, speed) written
 * every frame by VehicleLayer. InhabitantsLayer uses it so crossing
 * pedestrians step back from approaching traffic. Stale > 0.5 s = ignore.
 */
export const vehFeed = {
  t: -1e9,
  x: new Float32Array(0),
  z: new Float32Array(0),
  dx: new Float32Array(0),
  dz: new Float32Array(0),
  v: new Float32Array(0),
  /** KINDS index of each mover (for collision half-extents) */
  k: new Float32Array(0),
  n: 0,
}
