// ---------------------------------------------------------------------------
// signalTiming — single source of truth for the demo traffic-signal cycle,
// shared by TrafficSignals (lamp colours) and VehicleLayer (demo drivers
// stopping at red), plus a live feed of crossing pedestrians so drivers can
// yield at zebra crossings. Phase 1 is visual-only: this drives graphics
// behaviour, never any simulation state.
// ---------------------------------------------------------------------------

/** 16 s demo cycle: EW green 6.5 s, EW amber 1.5 s, NS green 6.5 s, NS amber 1.5 s */
export const SIGNAL_CYCLE = 16

/** segment index for junction i at time t: 0 EW-green, 1 EW-amber, 2 NS-green, 3 NS-amber */
export function junctionSeg(jIdx: number, t: number): 0 | 1 | 2 | 3 {
  const local = (t + jIdx * 1.7) % SIGNAL_CYCLE
  let seg: 0 | 1 | 2 | 3 = local < 6.5 ? 0 : local < 8 ? 1 : local < 14.5 ? 2 : 3
  // alternate which axis goes first per junction
  if (jIdx % 2 === 1) seg = (seg < 2 ? seg + 2 : seg - 2) as 0 | 1 | 2 | 3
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
