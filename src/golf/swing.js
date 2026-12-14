export const CENTER = 0.2
const BACKSWING_MS = 1350
export const STRIKE_MS = 530
const FOLLOW_THROUGH_MS = 210

// The putter meter measures backswing, not a percentage of the 24-yard club.
// Keep short strokes proportional and leave room above the target for pace.
// Near the club limit only the upper half compresses.
export function puttMeter(yards, range) {
  const target = Math.max(0.001, Math.min(1, yards / range))
  return { target, maximum: Math.min(1, 2 * target), suggested: target === 1 ? 1 : 0.5 }
}

function shotPower(pull, meter) {
  if (!meter || meter.target === 1) return pull
  if (pull <= 0.5) return 2 * pull * meter.target
  return meter.target + (2 * pull - 1) * (meter.maximum - meter.target)
}

export function swingTiming(swing, now) {
  const elapsed = Math.max(0, now - swing.start)
  if (swing.phase === 'power') {
    const progress = Math.min(1, elapsed / BACKSWING_MS)
    const pull = swing.meter ? progress : progress ** 1.4
    return {
      pull,
      power: shotPower(pull, swing.meter),
      position: CENTER + (1 - CENTER) * pull,
      expired: elapsed > BACKSWING_MS + 220,
    }
  }
  const error = Math.max(-1, Math.min(1, (elapsed - STRIKE_MS) / FOLLOW_THROUGH_MS))
  const travel = (1 - CENTER) * (swing.pull ?? swing.power)
  const position =
    elapsed <= STRIKE_MS
      ? CENTER + (swing.meter ? travel : Math.max(0.25, travel)) * (1 - elapsed / STRIKE_MS)
      : CENTER * (1 - error)
  return { error, position, expired: elapsed > STRIKE_MS + FOLLOW_THROUGH_MS }
}

// A short, slow-motion launch gives the finish room in the frame before
// the chase. Retain initial velocity at contact and the shared LAN end time.
export function playbackFraction(shot, elapsed) {
  const t = Math.max(0, Math.min(1, elapsed / shot.duration))
  if (!shot.air) return t
  // The added celebration must not change the pace or time of cup contact.
  if (shot.reaction) {
    const roll = shot.reaction.roll
    if (elapsed >= roll) return t
    return playbackFraction({ ...shot, reaction: null, duration: roll }, elapsed) * roll / shot.duration
  }
  const follow = Math.min(shot.duration * 0.19, 280)
  const tChase = Math.max(0, (elapsed - follow) / (shot.duration - follow))
  const ramp = Math.min(0.57, 700 / (shot.duration - follow))
  const u = Math.min(1, tChase / ramp)
  const eased = tChase - ramp * (u - u ** 3 + 0.5 * u ** 4)
  const progress = Math.min(1, eased / (1 - ramp * 0.5))
  // Clear the face at impact before settling into the tracking speed.
  const carry = Math.hypot(shot.air.end.x - shot.from.x, shot.air.end.z - shot.from.z)
  const initial = (shot.air.chase ? 0.42 : 1) * carry
  const kick = Math.min(0.1, (2.5 * (shot.power ?? 1) ** 0.7) / initial) * shot.air.fraction
  const speed = 0.053 + 0.043 * (shot.power ?? 1)
  return progress + (1 - progress) * kick * (1 - Math.exp((-t * shot.duration) / (speed * 1000)))
}
