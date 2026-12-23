import { MathUtils, PerspectiveCamera } from 'three'
import { distance, lie } from './course.js'
import { V } from './geometry.js'
import { CARRY_SCALE, clubs, nominalCarry, range, sampleShot, takeShot, newRound } from './round.js'
import { strikesTree } from './roll.js'
import { CHIP_CARRY } from './swing.js'

const { clamp, smoothstep } = MathUtils
const nearGreen = (from, pin) => distance(from, pin) <= 30

// The bunker rim can sit between the lens and the ball even when both
// endpoints are clear. Lift the eye just enough to see over every sample.
export function sandView(eye, look, height, ball, origin, aim, aspect, view, elapsed, fov) {
  const portrait = 1 - smoothstep(aspect, .52, 1.35)
  const angle = aim - view * (.48 - .27 * portrait)
  const back = 7.2 + portrait * 1.2
  const dx = -Math.sin(angle) * back, dz = Math.cos(angle) * back
  const ground = height(origin.x, origin.z)
  let lift = 2.85
  for (let i = 1; i <= 24; i++) {
    const u = i / 24
    const rim = height(origin.x + dx * u, origin.z + dz * u)
    lift = Math.max(lift, (rim - ground + .30 * u) / u)
  }
  // Stay through the explosion, then hand back to the usual chase.
  const rise = Math.max(0, ball.y - ground)
  const follow = Math.max(smoothstep(elapsed, 260, 670), smoothstep(rise, 4.5, 8))
  const weight = 1 - follow
  const focus = clamp(.17 * rise, 0, 1.2)
  eye.lerp(V(origin.x + dx, ground + lift, origin.z + dz), weight)
  look.lerp(V(origin.x, ground + 1.17 + focus, origin.z), weight)
  return MathUtils.lerp(fov, 48 + 8 * portrait + Math.min(12, rise * 2.8), weight)
}

// Short first contact alone would also select a full swing into a bunker lip.
// Check every recorded roll point so a long run back toward us cannot fool the fit.
export function isGreensideChip(hole, shot) {
  if (!shot.air || shot.air.tree || shot.air.wall || shot.water || !nearGreen(shot.from, hole.pin))
    return false
  return (
    nominalCarry(shot) <= CHIP_CARRY &&
    distance(shot.from, shot.air.end) < CHIP_CARRY &&
    distance(shot.from, shot.to) <= 24 &&
    shot.path.every((p) => distance(shot.from, p) <= 24) &&
    lie(hole, shot.to) !== 'Water' &&
    !strikesTree(hole, shot.from, shot.to)
  )
}

// Use exactly the same center for the framing check and the rendered ball.
export function ballCenter(out, ball, ground, air, elapsed) {
  const lift = air ? 0.09 * (1 - smoothstep(elapsed, 0, 200)) : 0
  return out.set(ball.x, Math.max(ground, ball.y ?? ground) + (ball.hop || 0) + 0.089 - lift, ball.z)
}

export function chipFocus(out, view, ball, elapsed) {
  const rise = smoothstep(elapsed, 80, 740)
  if (view.track) out.copy(ball).lerp(view.target, view.track)
  else {
    out.copy(view.target)
    out.y += rise
  }
  if (view.addressDrop) out.y -= view.addressDrop * (1 - rise)
  return out
}

// Leave room for the ball above the foreground bank, even between samples.
function clear(height, eye, point) {
  const steps = Math.max(2, Math.ceil(distance(eye, point) / 0.42))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    const x = eye.x + t * (point.x - eye.x),
      z = eye.z + t * (point.z - eye.z)
    if (height(x, z) + 0.045 > eye.y + t * (point.y - eye.y)) return false
  }
  return true
}

// Convert screen rectangles to camera coordinates once per plan. Leave a
// ball-width margin around the controls for motion between sampled frames.
export function hudBounds(canvas, panels, controls, clearance = 24) {
  const minY = controls ? Math.min(0, 1 - (2 * (controls.top - canvas.top - clearance)) / canvas.height) : -1
  const obstacles = panels.map(({ left, right, top, bottom }) => ({
    left: (2 * (left - canvas.left - 14)) / canvas.width - 1,
    right: (2 * (right - canvas.left + 14)) / canvas.width - 1,
    top: 1 - (2 * (top - canvas.top - 14)) / canvas.height,
    bottom: 1 - (2 * (bottom - canvas.top + 14)) / canvas.height,
  }))
  return { obstacles, minY }
}

export function planChip(hole, height, shot, aspect, readHud) {
  if (!isGreensideChip(hole, shot)) return null
  const { obstacles = [], minY = -1 } = readHud?.() ?? {}
  const { from, address = shot.aim, air } = shot
  const { pin } = hole
  const ground = height(from.x, from.z)
  const cup = V(pin.x, height(pin.x, pin.z) + 0.089, pin.z)
  const flag = cup.clone()
  flag.y += 3.15 - 0.089
  const end = shot.reaction?.roll ?? shot.duration
  const landing = end * air.fraction
  // Sample flight and roll separately. Even a very short roll gets full coverage.
  const frames = Array.from({ length: 37 }, (_, i) => {
    const ms = i <= 18 ? (landing * i) / 18 : landing + ((end - landing) * (i - 18)) / 18
    const b = sampleShot(shot, ms / shot.duration)
    return { ms, point: ballCenter(V(), b, height(b.x, b.z), air, ms) }
  })
  const camera = new PerspectiveCamera(45, aspect, 0.045, 3200)
  const vector = V()
  function fits(p) {
    vector.copy(p).project(camera)
    const { x, y, z } = vector
    return (
      Math.abs(x) <= 0.91 &&
      Math.abs(y) <= 0.91 &&
      Math.abs(z) <= 1 &&
      !obstacles.some((rect) => x >= rect.left && x <= rect.right && y >= rect.bottom && y <= rect.top)
    )
  }
  function usable(view, includePin = true) {
    camera.position.copy(view.eye)
    camera.fov = view.fov
    camera.updateProjectionMatrix()
    // The swing panel disappears on contact. Start with the ball above it,
    // then release the extra tilt with the same gentle lift as the shot.
    if (minY > -1) {
      const start = frames[0].point
      const focus = chipFocus(vector, view, start, 0)
      const span = distance(view.eye, focus)
      const pitch = Math.atan2(view.eye.y - focus.y, span)
      camera.lookAt(focus)
      camera.updateMatrixWorld()
      const y = vector.copy(start).project(camera).y
      if (y < minY) {
        const tan = Math.tan(MathUtils.degToRad(view.fov / 2))
        const tilt = Math.atan(minY * tan) - Math.atan(y * tan)
        view.addressDrop = span * (Math.tan(pitch + tilt) - Math.tan(pitch))
      }
    }
    for (const { ms, point } of frames) {
      camera.lookAt(chipFocus(vector, view, point, ms))
      camera.updateMatrixWorld()
      if (!fits(point) || (includePin && (!fits(cup) || !fits(flag)))) return false
    }
    if (includePin && !clear(height, view.eye, cup)) return false
    return frames.every(({ point }) => clear(height, view.eye, point))
  }

  const forward = Math.sin(address),
    right = Math.cos(address)
  const portrait = 1 - smoothstep(aspect, 0.5, 1.35)
  function position(side, back, lift, clearance) {
    const x = from.x + right * side - forward * back
    const z = from.z + forward * side + right * back
    return V(x, Math.max(ground + lift, height(x, z) + clearance), z)
  }
  // Prefer the familiar three-quarter view. Raise it above sand or a ridge
  // before changing pitch for a large height difference to the green.
  const slope = clamp((cup.y - 0.089 - ground) / Math.max(8, distance(from, pin)), -0.28, 0.36)
  const angles = [
    [3.8 - 2.35 * portrait, 7.1 + 1.5 * portrait, 2.25, 0.95, 49 + portrait * 6],
    [2 - portrait, 8.5, 4.9, 3.8, 58 + portrait * 4],
    [1.35, 6.5, 7.5, 6.1, 62 + portrait * 4],
  ]
  for (const adjustment of [0, 0.62, 1]) {
    for (const [side, back, lift, drop, fov] of angles) {
      if (adjustment && lift === 2.25) continue
      const eye = position(side, back, lift, 1.15)
      const y = eye.y - drop + (back + 4.25) * slope * adjustment
      const target = V(from.x + forward * 4.25, y, from.z - right * 4.25)
      const view = { eye, target, fov: fov + (adjustment ? 6 : 0) }
      if (usable(view)) return view
    }
  }

  // Keep the eye planted even on severe slopes. Turn toward the ball and
  // cup together if possible, then prioritize the ball over an obscured pin.
  for (const includePin of [true, false]) {
    for (const [back, lift] of [
      [6, 5],
      [4, 7],
      [2, 9],
      [1, 12],
      [0.5, 16],
    ]) {
      const eye = position(0, back, lift, 2)
      const target = includePin ? cup : V(eye.x + forward * lift, eye.y - lift, eye.z - right * lift)
      const track = includePin ? 0.35 : aspect < 0.7 ? 0.18 : 0.3
      const view = { eye, target, fov: 62, track }
      if (usable(view, includePin)) return view
    }
  }
  return null
}

// Predict once when the power locks. Only the real shot controls playback,
// including shots received late from the server. Replan on viewport rotation.
export function greensideCamera(hole, height, readHud) {
  const course = { holes: [hole] }
  let key, aspect, view
  return (ratio, shot, ball, aim, club, wind, swing, spin) => {
    const next = shot ?? (swing?.phase === 'strike' ? swing.start : null)
    if (next === key && aspect === ratio) return view
    key = next
    aspect = ratio
    view = null
    if (next === null) return null
    if (!shot) {
      if (
        club === 5 ||
        !nearGreen(ball, hole.pin) ||
        range(hole, ball, clubs[club]) * swing.power * CARRY_SCALE > CHIP_CARRY
      )
        return null
      const scratch = newRound(course, 1, wind)
      scratch.players[0].ball = ball
      scratch.players[0].strokes = 1
      shot = takeShot(course, scratch, { aim, club, power: swing.power, spin })
    }
    if (shot) view = planChip(hole, height, shot, ratio, readHud)
    return view
  }
}
