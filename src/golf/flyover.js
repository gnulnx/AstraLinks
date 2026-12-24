import { CatmullRomCurve3, MathUtils, Vector3 } from 'three'

const { smoothstep, lerp, clamp } = MathUtils

// Start time belongs to the first drawn frame. A slow draw or suspended tab
// shouldn't spend the rest of the pass while the player can't see it.
export function flyoverClock(duration) {
  let elapsed = 0, last
  return (now) => {
    elapsed += clamp(now - (last ?? now), 0, 150)
    last = now
    return Math.min(1, elapsed / duration)
  }
}

// Discard bends behind the ball, including when the player has overshot
// the green. Ease into the fairway from an off-line lie without doubling back.
function remainingPath({ fairway, pin }, ball, length, dx, dz) {
  const points = [new Vector3(ball.x, 0, ball.z)]
  let previous = 0
  for (const { x, z } of fairway) {
    const along = (x - ball.x) * dx + (z - ball.z) * dz
    if (along < previous + 20 || along > length - 28) continue
    const across = clamp((z - ball.z) * dx - (x - ball.x) * dz, -along * 0.65, along * 0.65)
    const offset = across * smoothstep(length - along, 20, 85) * 0.75
    points.push(new Vector3(ball.x + dx * along - dz * offset, 0, ball.z + dz * along + dx * offset))
    previous = along
  }
  points.push(new Vector3(pin.x, 0, pin.z))
  return new CatmullRomCurve3(points)
}

function fairwayPass(hole, height, ball) {
  const { pin } = hole
  const length = Math.hypot(pin.x - ball.x, pin.z - ball.z)
  const dx = length ? (pin.x - ball.x) / length : 0
  const dz = length ? (pin.z - ball.z) / length : -1
  const from = height(ball.x, ball.z), to = height(pin.x, pin.z)
  const path = remainingPath(hole, ball, length, dx, dz)
  const size = smoothstep(length, 0, 90)
  const back = Math.min(3 + length * 0.32, 23)
  const lead = Math.min(1, 72 / Math.max(1, path.getLength()))
  // A cliff edge can drop dozens of yards in a single frame. Pan across a
  // sampled elevation profile instead of pointing at every dip in the turf.
  const samples = 12
  const levels = []
  const point = new Vector3()
  for (let i = 0; i <= samples; i++) {
    path.getPointAt(i / samples, point)
    levels.push(height(point.x, point.z))
  }

  return (position, look, progress, aspect) => {
    const t = smoothstep(progress, 0.1, 0.94)
    const high = Math.sin(Math.PI * t)
    const portrait = 1 - smoothstep(aspect, 0.52, 1.35)
    const side = size * (high * 15 + t * 9)
    path.getPointAt(t, position)
    position.x -= dx * back + dz * side
    position.z -= dz * back - dx * side
    const altitude = 7 + size * 14 + high * (Math.min(length * 0.16, 62) + portrait * 22 * size)
    position.y = lerp(from, to, t) + altitude
    const target = Math.min(1, t + lead)
    path.getPointAt(target, look)
    const i = Math.min(samples - 1, Math.floor(target * samples))
    look.y = lerp(levels[i], levels[i + 1], target * samples - i) + 1
    return 52 + portrait * 21
  }
}

// Capture the actual view, including putts, sand, manual aim and HUD framing.
// Only a player on the tee can use a choreographed tee-to-green tour.
export function playerFlyover(hole, height, ball, eye, focus, fov, teeTour) {
  const start = eye.clone(), gaze = focus.clone()
  const atTee = ball.x === hole.tee.x && ball.z === hole.tee.z
  const pass = atTee && teeTour ? teeTour : fairwayPass(hole, height, ball)
  return (position, look, progress, aspect) => {
    const lift = smoothstep(progress, 0.035, 0.28)
    if (!lift) {
      position.copy(start)
      look.copy(gaze)
      return fov
    }
    const angle = pass(position, look, progress, aspect)
    position.lerp(start, 1 - lift)
    look.lerp(gaze, 1 - lift)
    position.y = Math.max(position.y, height(position.x, position.z) + 0.65 + 3 * lift)
    return lerp(fov, angle, lift)
  }
}
