import { CatmullRomCurve3, MathUtils, Quaternion } from 'three'
import { V, clamp } from './geometry.js'
import { STRIKE_MS, swingTiming } from './swing.js'

const { smoothstep: ease } = MathUtils
const X = V(1, 0, 0),
  Y = V(0, 1, 0),
  Z = V(0, 0, 1)
const turn = (axis, angle) => new Quaternion().setFromAxisAngle(axis, angle)
const relative = (origin, q, x, y, z) => V(x, y, z).applyQuaternion(q).add(origin)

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

export function strokePhase(now, swing, shot, elapsed, club) {
  const spec = clubsAtAddress[club],
    putt = club === 5
  if (shot) {
    const power = amplitude(shot.power ?? 1)
    const duration = putt ? 355 : 280 + spec.finish * 245
    const t = clamp(elapsed / duration, 0, 1)
    const follow = putt ? Math.sin((t * Math.PI) / 2) : 1 - (1 - t) ** 2.55
    return power * (putt ? 1 : spec.finish) * (follow - 0.035 * ease(elapsed, duration, duration + 350))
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
  const step = ease(sunk ? t : Math.min(t, 0), -460, 250)
  const pump = sunk ? ease(t, 100, 440) - 0.64 * ease(t, 440, 655) - 0.36 * ease(t, 940, 1430) : 0
  return { step, pump, watch: ease(t, -850, -160), release: sunk ? ease(t, 30, 250) : 0 }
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
  const { step, pump, watch, release } = shot?.reaction
    ? birdieMotion(shot, elapsed)
    : { step: 0, pump: 0, watch: 0, release: 0 }
  const up = putt ? 0 : Math.max(0, -phase),
    out = putt ? 0 : Math.max(0, phase)
  const breath = idle * Math.sin(time * 2.4)
  const follow = ease(out, 0.18, 0.94)
  const load = ease(up, 0, 1)
  const rock = putt ? phase * 0.32 : 0
  const slope = ground(spec.grip.x - 0.38, 0)
  const hipX = spec.grip.x - (putt ? 0.59 : 0.54) + 0.18 * Math.abs(slope)
  const ballForward = club === 0 ? 0.078 : 0
  const feet = [-1, 1].map((side) => {
    const trail = side === 1
    const rise = trail ? ease(out, 0.07, 0.93) : 0
    const yaw = trail ? -0.12 : 0.29
    // Keep the toe fixed through the trail heel lift, even as it pivots.
    const toe = V(hipX + 0.296, 0, side * stance + ballForward - 0.19 * Math.sin(yaw))
    if (!trail) {
      toe.z -= step * 0.39
      toe.x += step * 0.055
    }
    toe.y = ground(toe.x, toe.z) + (!trail ? 0.095 * Math.sin(step * Math.PI) : 0)
    // Seat the whole sole on the local tangent, then pivot around the toe.
    const normal = V(
      ground(toe.x - 0.12, toe.z) - ground(toe.x + 0.12, toe.z),
      0.24,
      ground(toe.x, toe.z - 0.12) - ground(toe.x, toe.z + 0.12),
    ).normalize()
    const q = new Quaternion()
      .setFromUnitVectors(Y, normal)
      .multiply(turn(Y, yaw - rise * 0.86 + (trail ? 0 : step * 0.92)))
      .multiply(turn(Z, -rise * 1.35))
    return { side, toe, q, ankle: relative(toe, q, -0.194, 0.105, 0) }
  })
  const support = (feet[0].toe.y + feet[1].toe.y - 0.095 * Math.sin(step * Math.PI)) * 0.5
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
  const hipTurn = -0.72 * up + 1.44 * ease(out, 0, 0.86) + 0.64 * watch
  const hips = turn(Y, hipTurn)
  const lean = (putt ? 0.555 : 0.437) - 0.37 * follow - 0.465 * watch + 0.55 * slope
  const twist = -1.55 * up + 1.78 * out + 0.86 * watch
  const spine = turn(Z, -lean).multiply(turn(X, -0.047 * up + 0.074 * follow))
  const chest = spine.clone().multiply(turn(Y, twist)).multiply(turn(X, rock))
  const shoulder = relative(pelvis, spine, 0.013, 0.536 + breath * 0.005, 0)
  const neck = relative(shoulder, spine, 0.037, 0.082, 0)
  const gaze = ease(out, 0.1, 0.69) + (putt ? ease(elapsed, 140, 590) : 0)
  const glance = idle * Math.pow(Math.max(0, Math.cos(0.84 * time + 2.8)), 16)
  const head = turn(Y, -0.12 * up + gaze * 1.43 + glance * 1.03).multiply(
    turn(Z, -0.69 + 0.62 * gaze + 0.36 * glance + 0.075 * pump - (putt ? 0.19 : 0)),
  )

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
  const shaft = spec.shaft.clone().normalize().applyQuaternion(clubRotation)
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
    // The trailing hand comes off only for the post-drop fist pump.
    if (trail && release) hand.lerp(relative(shoulder, chest, 0.356, -0.376 + 0.572 * pump, 0.29), release)
    const elbowDir = V(-1, -0.82, side * 0.59).applyQuaternion(chest)
    const elbow = joint(socket, hand, elbowDir, 0.336, 0.368)
    arms.push({ side, socket, elbow, hand })
  }
  return { pelvis, hips, shoulder, chest, neck, head, grip, clubRotation, legs, arms, release }
}
