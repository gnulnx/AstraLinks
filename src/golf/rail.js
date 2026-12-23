// World coordinates in yards, clock in milliseconds. The five coaches have
// a driving cab at each end, so the train can return without a cut or reset.
export const track = {
  west: -230,
  east: -38,
  z: -240,
  rail: 26.56,
  count: 5,
  spacing: 13,
}
export const coach = {
  body: { y: 2.79, width: 12, height: 4, depth: 4.1 },
  roof: { y: 4.96, width: 12.3, height: 0.34, depth: 4.36 },
  chassis: { y: 0.63, width: 10.9, height: 0.46, depth: 3.7 },
}
const trip = 8000
const ramp = 1400
const turn = trip + 1000
export const trainPeriod = turn * 2
export const trainPhase = (ms) => ((Math.round(ms) % trainPeriod) + trainPeriod) % trainPeriod

// Integrate a trapezoidal speed profile. Brake into each buffer, pause for
// a second, then accelerate back. Return the velocity for moving collisions.
export function trainAt(ms) {
  const phase = ((ms % trainPeriod) + trainPeriod) % trainPeriod
  const eastbound = phase < turn
  const t = Math.min(trip, phase % turn)
  const edge = Math.min(t, trip - t)
  const speed = Math.min(1, edge / ramp)
  const run = edge < ramp ? 0.5 * edge * speed : edge - ramp * 0.5
  const distance = trip - ramp
  const u = t < trip / 2 ? run / distance : 1 - run / distance
  const offset = coach.roof.width / 2 + 0.65
  const span = track.east - track.west - 2 * offset - (track.count - 1) * track.spacing
  return {
    x: track.west + offset + span * (eastbound ? u : 1 - u),
    vx: ((eastbound ? 1 : -1) * span * 1000 * speed) / distance,
  }
}

// The flyover follows the entire outbound trip before peeling away to the pin.
export const flyoverTrainMs = (progress) => trip * Math.min(1, progress / 0.6)
