// World coordinates in yards, clock in milliseconds. The five coaches have
// a driving cab at each end, so the train can return without a cut or reset.
export const track = {
  west: -230,
  east: 226,
  z: -230,
  rail: 26.56,
  underside: 24,
  bay: 12,
  opening: [-56, 64],
  count: 5,
  spacing: 13,
}
export const coach = {
  body: { y: 2.79, width: 12, height: 4, depth: 4.1 },
  roof: { y: 4.96, width: 12.3, height: 0.34, depth: 4.36 },
  chassis: { y: 0.63, width: 10.9, height: 0.46, depth: 3.7 },
}
// Clear the playable elbow with a single span. Share the load-bearing
// timbers with the collision solver so a drive can pass between the bents.
export function bridgeParts() {
  const { west, east, z, underside, opening, bay } = track
  const parts = []
  const box = (part, color, x, y, dz, width, height, depth) =>
    parts.push({
      part,
      color,
      center: { x, y, z: z + dz },
      half: { x: width / 2, y: height / 2, z: depth / 2 },
    })
  const mid = (west + east) / 2
  box('deck', '#4c3627', mid, 26.02, 0, east - west, 0.68, 5.6)
  for (const side of [-1, 1]) {
    box('rail', '#686a69', mid, track.rail - 0.1, 1.39 * side, east - west, 0.2, 0.19)
    box('girder', '#844b29', mid, (25.68 + underside) / 2, 2 * side, east - west, 25.68 - underside, 0.84)
    for (let x = west + bay / 2; x < east; x += bay) {
      if (x > opening[0] && x < opening[1]) continue
      const size = opening.includes(x) ? 2.4 : 0.96
      box('pier', '#885433', x, 9, 2 * side, size, 30, size)
    }
  }
  return parts
}
// 53 mph at line speed. Start just as the leading cab enters the tee view.
const trip = 16400
const arrival = 5100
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

// The flyover follows the centre of the valley before peeling away to the pin.
export const flyoverTrainMs = (progress) => Math.min(trip, 3540 + 14000 * progress)

// Live motion, club contact, the eased ball flight and replay share one
// millisecond phase. Network wait time must not move a coach past an impact.
export function trainClock() {
  let origin, pending
  function live(now) {
    origin ??= now - arrival
    return now - origin
  }
  return {
    contact(now) {
      pending = trainPhase(live(now))
      return pending
    },
    frame(now, shot, fraction, waiting) {
      if (waiting && pending !== undefined) return pending
      pending = undefined
      if (shot?.trainMs !== undefined) origin = now - (shot.trainMs + fraction * shot.duration)
      return live(now)
    },
  }
}
