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
    eye.y += portrait * smooth(t, 0, 0.3) * 48 * (1 - underArch)
    return 38 + smooth(t, 0, 0.3) * 16 + portrait * 20
  }
  pass.pin = plan.hole.pin
  return pass
}
