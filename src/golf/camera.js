import { CatmullRomCurve3, MathUtils } from 'three'
import { V } from './geometry.js'

const smooth = MathUtils.smoothstep,
  mix = MathUtils.lerp
// Timed camera and gaze paths. Move diagonally through the gap between
// the tee and the eastern stack, then arc in over the low side of the green.
const scout = new CatmullRomCurve3([
  V(0, 17.85, 12.5),
  V(7, 29, -4),
  V(15, 43, -23),
  V(25, 52, -54),
  V(27, 49, -86),
  V(18, 44, -109),
  V(7, 39, -119),
  V(-2, 37, -121),
])
const gaze = new CatmullRomCurve3([
  V(0, 12, -42),
  V(-3, 8, -63),
  V(-10, 3, -83),
  V(-14, 3, -103),
  V(-15, 8, -132),
  V(-14, 9, -142),
  V(-12, 10, -146),
  V(-12, 10, -148),
])
// Rise over the neck, hold both landing zones in the frame, then
// cross the saddle to show the different angles into the green.
const bayScout = new CatmullRomCurve3([
  V(0.48, 38.81, 12.65),
  V(5, 58, -16),
  V(13, 86, -51),
  V(8, 105, -82),
  V(-6, 112, -100),
  V(-29, 101, -133),
  V(-62, 76, -191),
  V(-39, 58, -238),
  V(12, 44, -279),
  V(44, 38, -317),
])
const bayGaze = new CatmullRomCurve3([
  V(-1.2, 30, -33),
  V(-13, 16, -140),
  V(-22, 13, -181),
  V(-25, 12, -211),
  V(-25, 13, -227),
  V(-22, 14, -246),
  V(-4, 14, -277),
  V(21, 14, -305),
  V(40, 14, -344),
  V(44, 14, -362),
])
export function courseCamera(
  eye,
  look,
  aspect,
  height,
  ball,
  aim,
  mode,
  progress,
  shot,
  tee,
  bay = false,
  pin,
  alpine = false,
) {
  const portrait = 1 - smooth(aspect, 0.52, 1.35)
  if (mode === 'flyover') {
    const t = smooth(progress, 0, 1)
    if (bay) {
      bayScout.getPoint(t, eye)
      bayGaze.getPoint(t, look)
      const rise = smooth(t, 0, 0.25)
      eye.y += portrait * rise * 106
      return 38 + rise * 17 + portrait * (19 + rise * 12)
    }
    scout.getPoint(t, eye)
    gaze.getPoint(t, look)
    const rise = smooth(t, 0, 0.3)
    eye.y += portrait * rise * 33
    return 32 + rise * 20 + portrait * 25
  }
  const dx = Math.sin(aim),
    dz = -Math.cos(aim)
  const ground = height(ball.x, ball.z)
  // A custom course can put its tee anywhere on the map.
  const origin = shot?.from ?? ball
  const address = 1 - smooth(Math.hypot(origin.x - tee.x, origin.z - tee.z), 4, 13)
  let back = mix(7.5, 12.5, address),
    lift = mix(2.38, 3.05, address)
  let fov = mix(46, 32, address) + portrait * (7 + 18 * address)
  let pitch = mix(0.178, 0.107, address)
  let side = 0
  if (pin) {
    const overview = smooth(Math.hypot(origin.x - pin.x, origin.z - pin.z), 25, 90)
    // Leave room below the ball for the landscape swing controls.
    back += 2.3 * overview * address * (1 - portrait)
    lift += overview * mix(1.1, 2.3, address)
    pitch += overview * 0.074
    fov += address * 6
  }
  if (bay) {
    const overview = smooth(Math.hypot(origin.x - 44, origin.z + 362), 22, 82)
    side = 2.0 * address
    lift += overview * mix(1.54, 1.76, address)
    pitch += overview * mix(0.073, 0.083, address)
    fov += 5 * address
  }
  // Keep the plunge green above the lip while retaining the golfer in frame.
  if (alpine) pitch -= 0.07 * address
  if (alpine && address && height(tee.x, tee.z) - height(pin.x, pin.z) > 80) {
    lift += 8.1 * address
    pitch += (0.41 - portrait * 0.09 + .048 * smooth(aspect,1.9,2.2)) * address
    fov += 22 * address
  }
  let y = ground
  if (mode === 'flight' && shot) {
    const flown = Math.hypot(ball.x - shot.from.x, ball.z - shot.from.z)
    const remaining = Math.hypot(ball.x - shot.to.x, ball.z - shot.to.z)
    const takeoff = smooth(flown, 2, 31)
    const above = shot.air ? smooth(shot.air.peak, 2, 25) : 0
    // Settle behind first contact even when a downhill run carries well past it.
    const carryLeft =
      shot.air && ball.y !== undefined ? Math.hypot(ball.x - shot.air.end.x, ball.z - shot.air.end.z) : 0
    const chase = takeoff * smooth(carryLeft, 0, 45) * above
    const follow = smooth(flown, 1, 17)
    // Follow the arc, never the sea floor. Bank out to see the rock face
    // as the foreground falls away, then settle behind the first bounce.
    y = Math.max(ground, ball.y ?? ground)
    back = mix(back, 8.3, takeoff) + chase * 9
    lift = mix(lift, 3.55, takeoff) + chase * (8 + 5 * (1 - smooth(flown, 25, 68)))
    side = side * (1 - takeoff) + chase * (5 + 6 * (1 - smooth(flown, 28, 71)))
    if (shot.water) {
      const approach = (1 - smooth(remaining, 3, 45)) * smooth(flown, 0, 17)
      lift += approach * 11
      back += approach * 9
    }
    fov = mix(fov, 44 + portrait * 7, takeoff) + chase * 19
    pitch =
      mix(pitch, Math.atan2(lift, Math.hypot(back, side)) - 0.066, follow) +
      chase * (0.15 + 0.16 * (1 - smooth(flown, 25, 65)))
  }
  eye.set(ball.x - dx * back - dz * side, y + lift, ball.z - dz * back + dx * side)
  const extra = Math.max(0, height(eye.x, eye.z) + 1.25 - eye.y)
  eye.y += extra
  const span = Math.hypot(back, side)
  look.set(ball.x, eye.y - extra - span * Math.tan(pitch), ball.z)
  return fov
}

// A convex bank between the camera and a ball in a hollow can hide the
// ball even with perfect turf. Test the final sightline after camera easing.
export function clearGroundView(eye, ball, height) {
  const dx = eye.x - ball.x, dz = eye.z - ball.z
  const steps = Math.min(60, Math.ceil(Math.hypot(dx, dz) / 0.3))
  for (let i = 1; i <= steps; i++) {
    const u = i / steps
    const ground = height(ball.x + dx * u, ball.z + dz * u)
    const clearance = ground + 0.05 - (ball.y + (eye.y - ball.y) * u)
    if (clearance > 0) eye.y += clearance / u
  }
}

// At the tee the gaze is directly above the ball. Fit it above the measured
// swing panel, sharing the correction between tilt and a wider mountain view.
export function frameTee(eye, look, fov, ball, minY) {
  const span = Math.hypot(eye.x - ball.x, eye.z - ball.z)
  const pitch = Math.atan2(eye.y - look.y, span)
  const toBall = Math.atan2(eye.y - ball.y, span)
  const half = fov * Math.PI / 360
  const missing = toBall + Math.atan(minY * Math.tan(half)) - pitch
  if (missing <= 0) return fov
  const wider = half + Math.min(0.1, missing * 0.7)
  const tilt = toBall + Math.atan(minY * Math.tan(wider))
  look.y = eye.y - span * Math.tan(tilt)
  return wider * 360 / Math.PI
}

// Survey shots use independent camera and target tracks in yards above ground.
export function headlandPass({ plan, height }) {
  const eyePath = new CatmullRomCurve3(plan.flight.map(([x, y, n]) => V(x, height(x, -n) + y, -n)))
  const targetPath = new CatmullRomCurve3(
    plan.flight.map(([, , , x, n, lift = 0]) => V(x, height(x, -n) + lift, -n)),
  )
  function pass(eye, look, progress, aspect) {
    const t = smooth(progress, 0, 1),
      portrait = 1 - smooth(aspect, 0.52, 1.35)
    eyePath.getPoint(t, eye)
    targetPath.getPoint(t, look)
    const underArch = plan.layout === 'cathedral' ? smooth(t, 0.32, 0.5) * (1 - smooth(t, 0.73, 0.86)) : 0
    const underRoof = plan.layout === 'boathouse' ? 1 - smooth(t, 0.34, 0.52) : 0
    eye.y += portrait * smooth(t, 0, 0.3) * 48 * (1 - underArch) * (1 - underRoof)
    if (plan.alpine) eye.y = Math.max(eye.y, height(eye.x, eye.z) + 1.5)
    return 38 + smooth(t, 0, 0.3) * 16 + portrait * 20
  }
  pass.alpine = plan.alpine
  pass.pin = plan.hole.pin
  return pass
}

// Broadcast cuts use the actual ball position, including slope, spin and bounce.
// Keep the lens on the same side of the line as the shot travels downrange.
export function highlightCamera(eye, look, aspect, height, ball, shot, elapsed, replay) {
  const roll = shot.reaction?.roll ?? shot.duration
  const portrait = 1 - smooth(aspect, 0.5, 1.3)
  const angle = shot.address
  const x = Math.sin(angle),
    z = -Math.cos(angle)
  const left = Math.hypot(shot.to.x - ball.x, shot.to.z - ball.z)
  const t = elapsed / roll
  let fov
  if (shot.reaction?.kind && elapsed >= roll + 280 && replay !== 'instant') {
    // Three-quarter portrait from downrange. Slowly push in on the reaction.
    // Pull back far enough for a raised club, including narrow phones.
    const depth = 4.95 + Math.max(0, 4.65 / aspect - 4.95) - 0.46 * smooth(elapsed - roll, 300, 2150)
    const { from } = shot
    look.set(
      from.x + z * 0.94,
      height(from.x, from.z) + (shot.reaction.kind === 'ace' ? 1.47 : 1.18),
      from.z - x * 0.94,
    )
    eye.set(look.x + x * depth - z * 2.1, look.y + 0.19, look.z + z * depth + x * 2.1)
    fov = 41 + portrait * 15
  } else if (replay) {
    look.copy(ball)
    if (t < (shot.air ? 0.18 : 0.52)) {
      // Low tracking shot across the player's open side.
      const side = shot.air ? 6.8 : 3.2
      eye.set(ball.x - z * side - x * 2.8, ball.y + (shot.air ? 1.9 : 0.86), ball.z + x * side - z * 2.8)
      look.y += 0.38
      fov = 41
    } else if (shot.air && t < shot.air.fraction * 0.94) {
      const sweep = (t - 0.18) * 1.4
      const back = 14 * Math.sin(sweep)
      const side = 14 * Math.cos(sweep)
      eye.set(ball.x - z * side - x * back, ball.y + 6.2, ball.z + x * side - z * back)
      fov = 54
    } else {
      // Green-side camera just beyond the flag, following the final break.
      const span = Math.min(12, left * 0.55)
      eye.set(
        shot.to.x + x * 1.8 - z * (2.5 + span),
        height(shot.to.x, shot.to.z) + 0.82 + span,
        shot.to.z + z * 1.8 + x * (2.5 + span),
      )
      look.y += 0.13
      fov = 35 + Math.min(18, left * 3)
    }
    fov += portrait * 12
  } else return
  eye.y = Math.max(eye.y, height(eye.x, eye.z) + 0.65)
  return fov
}
