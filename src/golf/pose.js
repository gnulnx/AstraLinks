import { CatmullRomCurve3, MathUtils, Quaternion } from 'three'
import { V, clamp } from './geometry.js'
import { nominalCarry, sampleShot } from './round.js'
import { CHASE_CARRY, playbackFraction, STRIKE_MS, swingTiming } from './swing.js'

const { smoothstep: ease } = MathUtils
const X = V(1, 0, 0),
  Y = V(0, 1, 0),
  Z = V(0, 0, 1)
const turn = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle)
const relative = (origin, q, x, y, z) => V(x, y, z).applyQuaternion(q).add(origin)
const still = new Quaternion()

// Yards in the player's frame. +X faces the ball, -Z is down the line.
// The same grip and hosel are used to build the club and solve the stroke.
export const clubsAtAddress = [
  // stance (half width), grip x & height, shoulder turn, finish
  [0.356, 0.66, 0.92, 1, 1],
  [0.32, 0.61, 0.9, 0.95, 0.94],
  [0.278, 0.55, 0.887, 0.89, 0.89],
  [0.246, 0.51, 0.872, 0.82, 0.81],
  [0.198, 0.47, 0.851, 0.7, 0.59],
  [0.19, 0.376, 0.844, 0, 0],
].map(([stance, reach, y, coil, finish], index) => {
  const grip = V(-reach, y, index === 5 ? 0.046 : 0.008)
  const head = V(0, 0.076, index < 2 ? 0.151 : index === 5 ? 0.106 : 0.108)
  const shaft = head
    .clone()
    .sub(grip)
    .add(V(-0.07, 0, 0))
  return { stance, grip, head, shaft, coil, finish }
})

// Offsets from the grip at impact. Keep the takeaway low and wide;
// break the wrists as the lead arm crosses the chest, then wrap over the shoulder.
const path = (rows) =>
  new CatmullRomCurve3(
    rows.map((r) => V(...r)),
    false,
    'catmullrom',
    0.5,
  )
const back = path([
  [0, 0, 0],
  [-0.009, 0.034, 0.274],
  [-0.076, 0.153, 0.521],
  [-0.21, 0.38, 0.646],
  [-0.35, 0.681, 0.648],
  [-0.48, 0.934, 0.535],
])
const through = path([
  [0, 0, 0],
  [0.002, 0.06, -0.323],
  [-0.055, 0.242, -0.608],
  [-0.185, 0.493, -0.804],
  [-0.528, 0.825, -0.773],
  [-0.82, 0.967, -0.496],
])
const amplitude = (power) => 0.105 + 0.895 * Math.sqrt(power)
const loftedFollow = (t) => 1 - (1 - t) ** 2.55
const followThroughGains = new WeakMap()
const clearanceFrames = [1000 / 60, 50, 85, 120]

function followThroughGain(shot, club, finish, duration) {
  const cached = followThroughGains.get(shot)
  if (cached !== undefined) return cached
  const spec = clubsAtAddress[club]
  const address = shot.address ?? shot.aim
  const dx = Math.sin(address), dz = -Math.cos(address)
  let gain = 1
  // Use some of the gap at address and budget the head's advance against
  // the ball early in the follow-through. Resolve this once per shot.
  for (const ms of clearanceFrames) {
    const phase = finish * loftedFollow(ms / duration)
    const { clubRotation, grip } = golfPose(club, phase)
    const head = spec.head.clone().sub(spec.grip).applyQuaternion(clubRotation).add(grip)
    const clubTravel = spec.head.z - head.z
    const ball = sampleShot(shot, playbackFraction(shot, ms))
    const ballTravel = (ball.x - shot.from.x) * dx + (ball.z - shot.from.z) * dz
    if (clubTravel > 0 && Number.isFinite(ballTravel)) {
      gain = Math.min(gain, clamp((ballTravel + 0.014) / clubTravel, 0, 1))
    }
  }
  followThroughGains.set(shot, gain)
  return gain
}

export function strokePhase(now, swing, shot, elapsed, club, replay = false) {
  const spec = clubsAtAddress[club],
    putt = club === 5
  if (shot) {
    const power = amplitude(shot.power ?? 1)
    const duration = putt ? 355 : 280 + spec.finish * 245
    const t = clamp(elapsed / duration, 0, 1)
    const follow = putt ? Math.sin((t * Math.PI) / 2) : loftedFollow(t)
    const finish = power * (putt ? 1 : spec.finish)
    const phase = finish * (follow - 0.035 * ease(elapsed, duration, duration + 350))
    if (replay || putt || shot.water || nominalCarry(shot) >= CHASE_CARRY) return phase
    return phase * followThroughGain(shot, club, finish, duration)
  }
  if (!swing) return 0
  const scale = putt ? 1 : spec.coil
  if (swing.phase === 'power') {
    const { power } = swingTiming(swing, now)
    return -scale * amplitude(power) * ease(now - swing.start, 0, 260)
  }
  const down = swing.input ? swing.contact - swing.release : now
  const t = clamp((down - swing.start) / STRIKE_MS, 0, 1)
  const release = swing.input ? clamp((now - down) / swing.release, 0, 1) : 0
  return -scale * amplitude(swing.power) * (1 - 0.83 * t * t) * (1 - release)
}

export function birdieMotion(shot, elapsed) {
  const { at, sunk } = shot.reaction
  const t = elapsed - at
  // A checked step for a miss. Only plant the foot once it falls.
  const step = ease(sunk ? t : Math.min(t, 0), -460, 250) * ease(elapsed, 120, 400)
  const pump = sunk ? ease(t, 100, 440) - 0.64 * ease(t, 440, 655) - 0.36 * ease(t, 940, 1430) : 0
  const watch = ease(t, -850, -160) * ease(elapsed, 90, 360)
  return { step, pump, watch, release: sunk ? ease(t, 30, 250) : 0 }
}

function celebrationMotion(shot, elapsed) {
  const { at, kind, sunk } = shot.reaction
  if (!sunk || elapsed <= at) return null
  const t = elapsed - at
  const recovery = ease(t, 0, 420)
  const release = ease(t, 35, 250)
  const accent = (start, peak, end) => ease(t, start, peak) * (1 - ease(t, peak, end))
  const motion = {
    recovery,
    release,
    lead: V(0.16, -0.51, -0.36),
    trail: V(0.23, -0.46, 0.34),
    shaft: V(0.43, -0.58, -0.57),
    yaw: 1.22,
    lean: 0,
    height: 0,
    jump: 0,
    jumpTravel: 0,
    turnStep: ease(t, 35, 410),
  }
  if (kind === 'ace') {
    const raise = ease(t, 220, 685) * (1 - ease(t, 1470, 2400))
    const air = clamp((t - 510) / 520, 0, 1)
    motion.jump = 0.28 * 4 * air * (1 - air)
    motion.height = -0.15 * accent(215, 425, 515) - 0.145 * accent(1015, 1145, 1450)
    motion.jumpTravel = 0.085 * ease(t, 510, 1030)
    motion.lead.lerp(V(0.14, 0.39, -0.54), raise)
    motion.trail.lerp(V(0.17, 0.52, 0.52), raise)
    motion.shaft.lerp(V(0.02, 0.91, -0.41), raise)
    motion.yaw += 0.13 * raise
  } else if (kind === 'albatross') {
    const spread = ease(t, 240, 740) * (1 - ease(t, 1540, 2370))
    const bank = spread * Math.sin((t - 740) * Math.PI / 840)
    motion.lead.lerp(V(0.05, 0.08 + 0.09 * bank, -0.8), spread)
    motion.trail.lerp(V(0.09, 0.14 - 0.09 * bank, 0.82), spread)
    motion.shaft.lerp(V(0.18, 0.21, -0.96), spread)
    motion.lean = 0.12 * spread
    motion.yaw += 0.1 * bank
  } else {
    const eagle = kind === 'eagle'
    const pump = eagle
      ? accent(205, 535, 815) + 0.82 * accent(795, 1125, 1650)
      : accent(140, 475, 1440)
    motion.trail.lerp(V(0.3, 0.22, 0.37), pump)
    motion.height = -0.065 * pump
    motion.yaw -= 0.13 * pump
  }
  return motion
}

// Analytical two-link IK. The pole picks the anatomical side of the bend.
function joint(start, end, pole, a, b) {
  const axis = end.clone().sub(start)
  const d = axis.length()
  axis.normalize()
  const along = (a * a - b * b + d * d) / (2 * d)
  const bend = Math.sqrt(Math.max(0, a * a - along * along))
  pole.addScaledVector(axis, -axis.dot(pole)).normalize()
  return axis.multiplyScalar(along).addScaledVector(pole, bend).add(start)
}

export function golfPose(club, phase, { time = 0, idle = 0, elapsed = -1, shot, ground = () => 0 } = {}) {
  const spec = clubsAtAddress[club],
    { stance } = spec
  const putt = club === 5
  const reaction = shot?.reaction
  const birdiePutt = reaction && putt && (!reaction.kind || reaction.kind === 'birdie')
  const celebration = reaction && !birdiePutt ? celebrationMotion(shot, elapsed) : null
  const { step, pump, watch, release } = birdiePutt
    ? birdieMotion(shot, elapsed)
    : { step: 0, pump: 0, watch: 0, release: 0 }
  const recover = celebration?.recovery ?? 0
  const up = putt ? 0 : Math.max(0, -phase),
    out = putt ? 0 : Math.max(0, phase)
  const breath = idle * Math.sin(time * 2.4)
  const follow = ease(out, 0.18, 0.94)
  const load = ease(up, 0, 1)
  const rock = putt ? phase * 0.32 : 0
  const turnStep = celebration?.turnStep ?? 0
  const slope = ground(spec.grip.x - 0.38, 0)
  const hipX = spec.grip.x - (putt ? 0.59 : 0.54) + 0.18 * Math.abs(slope)
  const ballForward = club === 0 ? 0.078 : 0
  const feet = [-1, 1].map((side) => {
    const trail = side === 1
    const rise = trail ? (1 - recover) * ease(out, 0.07, 0.93) : 0
    const yaw = trail ? -0.12 : 0.29
    // Keep the toe fixed through the trail heel lift, even as it pivots.
    const toe = V(hipX + 0.296, 0, side * stance + ballForward - 0.19 * Math.sin(yaw))
    if (!trail) {
      toe.z -= step * 0.39
      toe.x += step * 0.055
    } else {
      toe.x += turnStep * 0.23
      toe.z -= turnStep * 0.12
    }
    toe.z -= celebration?.jumpTravel ?? 0
    const stepLift = trail ? 0.095 * Math.sin(turnStep * Math.PI) : 0.095 * Math.sin(step * Math.PI)
    toe.y = ground(toe.x, toe.z) + stepLift + (celebration?.jump ?? 0)
    // Seat the whole sole on the local tangent, then pivot around the toe.
    const normal = V(
      ground(toe.x - 0.12, toe.z) - ground(toe.x + 0.12, toe.z),
      0.24,
      ground(toe.x, toe.z - 0.12) - ground(toe.x, toe.z + 0.12),
    ).normalize()
    const q = new Quaternion()
      .setFromUnitVectors(Y, normal)
      .multiply(turn(Y, yaw - rise * 0.86 + (trail ? 0 : step * 0.92) + recover * (trail ? 0.48 : 0.76)))
      .multiply(turn(Z, -rise * 1.35))
    return { side, toe, q, ankle: relative(toe, q, -0.194, 0.105, 0) }
  })
  const support = feet.reduce((y, { toe }) => y + ground(toe.x, toe.z), 0) * 0.5 + (celebration?.jump ?? 0)
  const pelvis = V(
    hipX + 0.123 * follow + 0.065 * step,
    0.989 +
      0.044 * follow -
      0.02 * Math.sin(Math.PI * out) +
      0.015 * watch +
      support -
      Math.max(0, slope) * 0.29,
    ballForward + 0.075 * load - (stance - 0.062) * ease(out, 0, 0.82) - 0.254 * step,
  )
  let hipTurn = -0.72 * up + 1.44 * ease(out, 0, 0.86) + 0.64 * watch
  if (celebration) {
    hipTurn = MathUtils.lerp(hipTurn, celebration.yaw - 0.19, recover)
    pelvis.lerp(
      V(
        hipX + 0.1,
        0.945 + support - Math.max(0, slope) * 0.29 + celebration.height,
        ballForward - 0.06 - celebration.jumpTravel,
      ),
      recover,
    )
  }
  const hips = turn(Y, hipTurn)
  if (celebration) {
    let maxHeight = pelvis.y
    for (const { side, ankle } of feet) {
      const offset = relative(pelvis, hips, 0, -0.045, side * 0.105).sub(ankle)
      const verticalReach = Math.sqrt(Math.max(0, 0.894 ** 2 - offset.x ** 2 - offset.z ** 2))
      maxHeight = Math.min(maxHeight, pelvis.y - offset.y + verticalReach)
    }
    pelvis.y = MathUtils.lerp(pelvis.y, maxHeight, recover)
  }
  let lean = (putt ? 0.555 : 0.437) - 0.37 * follow - 0.465 * watch + 0.55 * slope
  let twist = -1.55 * up + 1.78 * out + 0.86 * watch
  if (celebration) {
    lean = MathUtils.lerp(lean, celebration.lean + 0.22 * slope, recover)
    twist = MathUtils.lerp(twist, celebration.yaw, recover)
  }
  const spine = turn(Z, -lean).multiply(turn(X, (-0.047 * up + 0.074 * follow) * (1 - recover)))
  const chest = spine.clone().multiply(turn(Y, twist)).multiply(turn(X, rock * (1 - recover)))
  const shoulder = relative(pelvis, spine, 0.013, 0.536 + breath * 0.005, 0)
  const neck = relative(shoulder, spine, 0.037, 0.082, 0)
  const gaze = ease(out, 0.1, 0.69) + (putt ? ease(elapsed, 140, 590) : 0)
  const glance = idle * Math.pow(Math.max(0, Math.cos(0.84 * time + 2.8)), 16)
  const head = turn(Y, -0.12 * up + gaze * 1.43 + glance * 1.03).multiply(
    turn(Z, -0.69 + 0.62 * gaze + 0.36 * glance + 0.075 * pump - (putt ? 0.19 : 0)),
  )
  if (celebration) head.slerp(turn(Y, celebration.yaw + 0.12).multiply(turn(Z, -0.05)), recover)

  const grip = spec.grip.clone()
  let clubRotation
  if (putt) {
    // The arms and shaft follow a single shoulder pendulum.
    clubRotation = turn(X, rock)
    grip.sub(shoulder).applyQuaternion(clubRotation).add(shoulder)
    grip.add(V(-0.197 * watch, 0.145 * watch, -0.287 * step))
    clubRotation.multiply(turn(X, -0.08 * watch))
  } else {
    grip.add((phase < 0 ? back : through).getPoint(Math.abs(phase)))
    const axis = V(-spec.shaft.y, spec.shaft.x, 0).normalize()
    const hinge = up * (2.84 + 1.58 * ease(up, 0.2, 0.88))
    const unwind = out * (3.11 + 2.13 * ease(out, 0.4, 0.96))
    clubRotation = turn(axis, unwind - hinge)
  }
  // On a sidehill lie the shaft tilts about the clubhead. Contact
  // stays at the ball even though the grip and shoulders move.
  const tilt = turn(Z, -0.46 * slope)
  const pivot = spec.head.clone().sub(spec.grip).applyQuaternion(clubRotation)
  grip.add(pivot).sub(pivot.applyQuaternion(tilt))
  clubRotation.premultiply(tilt)
  grip.z += idle * (0.023 + 0.016 * Math.sin(time * 3.4))
  const shaft = spec.shaft.clone().normalize()
  const trailingRelease = celebration?.release ?? release
  if (celebration) {
    const carriedShaft = celebration.shaft.normalize().applyQuaternion(chest)
    const outerShaft = V(0.28, 0.22, -0.93).normalize().applyQuaternion(chest)
    const shaftDirection = shaft.clone().applyQuaternion(clubRotation)
    // Swing the club around the lead side before lowering or raising it.
    const swingOut = new Quaternion()
      .setFromUnitVectors(shaftDirection, outerShaft)
      .slerp(still, 1 - ease(recover, 0, 0.68))
    const settle = new Quaternion()
      .setFromUnitVectors(shaftDirection.applyQuaternion(swingOut), carriedShaft)
      .slerp(still, 1 - ease(recover, 0.32, 1))
    clubRotation.premultiply(swingOut).premultiply(settle)
    const lead = celebration.lead.applyQuaternion(chest).add(shoulder)
    const leadHand = grip.clone().addScaledVector(shaft.clone().applyQuaternion(clubRotation), -0.052)
    leadHand.lerp(lead, recover)
    const headFromHand = spec.head.clone().sub(spec.grip).addScaledVector(shaft, 0.052)
    // On a sidehill, lift the club about the held hand as it approaches the turf.
    for (let adjustment = 0; adjustment < 2; adjustment++) {
      const offset = headFromHand.clone().applyQuaternion(clubRotation)
      const head = offset.clone().add(leadHand)
      const clearance = ground(head.x, head.z) + 0.15 - leadHand.y
      if (offset.y >= clearance) break
      const length = offset.length()
      const from = Math.asin(clamp(offset.y / length, -1, 1))
      const to = Math.asin(clamp(clearance / length, -1, 1))
      clubRotation.premultiply(turn(V(-offset.z, 0, offset.x).normalize(), recover * (to - from)))
    }
    grip.copy(leadHand).addScaledVector(shaft.clone().applyQuaternion(clubRotation), 0.052)
  }
  shaft.applyQuaternion(clubRotation)
  const legs = [],
    arms = []
  for (const foot of feet) {
    const { side, ankle } = foot,
      trail = side === 1
    const hip = relative(pelvis, hips, 0, -0.045, side * 0.105)
    const kneeDir = V(1, 0, side * 0.21).applyAxisAngle(Y, hipTurn * 0.78 + (trail ? 0 : 0.36 * step))
    const knee = joint(hip, ankle, kneeDir, 0.464, 0.439)
    legs.push({ ...foot, hip, knee })
    const socket = relative(shoulder, chest, 0, 0, side * 0.207)
    const hand = grip.clone().addScaledVector(shaft, side * 0.052)
    // The lead hand carries the club through the release and celebration.
    if (trail && trailingRelease) {
      const target = celebration
        ? celebration.trail.applyQuaternion(chest).add(shoulder)
        : relative(shoulder, chest, 0.356, -0.376 + 0.572 * pump, 0.29)
      hand.lerp(target, trailingRelease)
    }
    const elbowDir = V(-1, -0.82, side * 0.59).applyQuaternion(chest)
    const elbow = joint(socket, hand, elbowDir, 0.336, 0.368)
    arms.push({ side, socket, elbow, hand })
  }
  return { pelvis, hips, shoulder, chest, neck, head, grip, clubRotation, legs, arms, release: trailingRelease }
}
