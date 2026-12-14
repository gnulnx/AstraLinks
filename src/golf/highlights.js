import { rankedCourses, distance, holeNumber } from './course.js'
import { newRound, takeShot, sampleShot } from './round.js'

// Saved rounds and network courses are copies. Only map known holes to a public board.
export function routeFor(course, index) {
  const hole = course.holes[index]
  for (const [id, route] of rankedCourses) {
    const i = route.holes.findIndex(
      (h) =>
        h.name === hole.name &&
        h.layout === hole.layout &&
        h.par === hole.par &&
        !distance(h.tee, hole.tee) &&
        !distance(h.pin, hole.pin),
    )
    if (i >= 0) return { id, index: i }
  }
}

const key = 'astralinks.highlights.v1'
export function localClips() {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '[]').filter(
      ({ id, index, shot }) => rankedCourses.get(id)?.holes[index] && shot?.highlight && shot.path?.length,
    )
  } catch {
    return []
  }
}
export function rememberShot(course, index, wind, shot) {
  const route = routeFor(course, index)
  if (!route || !shot.highlight) return
  const clip = { ...route, wind, shot, name: 'On this device' }
  try {
    localStorage.setItem(key, JSON.stringify([clip, ...localClips()].slice(0, 8)))
  } catch {} // Storage may be disabled. Live play and instant replay still work.
}

// Empty clubhouses get two labelled exhibitions, simulated with the real course physics.
export function exhibitions() {
  return [
    ['tideline', 0, 2, -0.0034325116, 0.8538085225],
    ['back', 7, 1, 0.0431520797, 0.7982703399],
  ].flatMap(([id, index, club, aim, power]) => {
    const hole = rankedCourses.get(id)?.holes[index]
    if (!hole) return []
    const course = { holes: [hole] }
    const round = newRound(course)
    round.wind = { heading: 0, mph: 6 }
    const shot = takeShot(course, round, { club, aim, power, timing: 0 })
    return shot.highlight ? [{ id, index, shot, wind: round.wind, name: 'Exhibition' }] : []
  })
}

export function caption(course, index, shot) {
  return (
    'Hole ' +
    holeNumber(course, index) +
    ' · ' +
    course.holes[index].name +
    ' · ' +
    Math.round(distance(shot.from, shot.to)) +
    ' yd'
  )
}

// One monotonic pass. Ease into the finish, hold the cup, then show the
// celebration only in the reel (the live player has just seen it).
export function replayFrame(shot, ms, reel) {
  const roll = shot.reaction?.roll ?? shot.duration
  const run = Math.max(2500, Math.min(5700, roll * 1.16))
  const t = Math.min(1, Math.max(0, ms / run))
  const elapsed = roll * (t + 0.45 * t * t * (1 - t)) + Math.max(0, ms - run)
  const fraction = Math.min(1, elapsed / shot.duration)
  const hold = reel && shot.reaction?.sunk ? shot.duration - roll : 650
  return {
    elapsed,
    fraction,
    ball: sampleShot(shot, fraction),
    progress: ms / (run + hold),
    done: ms >= run + hold,
  }
}
