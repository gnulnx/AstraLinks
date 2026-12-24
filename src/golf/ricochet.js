import { track, trainAt, coach, bridgeParts } from './rail.js'
import { strikesTree } from './roll.js'

// Sweep the centre of the ball through an expanded box in the obstacle's
// moving frame. The first entering slab gives both the hit time and normal.
// This does not depend on how many frames either player's device can render.
const axes = ['x', 'y', 'z']
const radius = 0.082
const gravity = 10.72 // yards per second squared
export function sweepBox(a, b, center, half) {
  let enter = 0,
    exit = 1,
    axis,
    sign
  for (const k of axes) {
    const start = a[k] - center[k],
      delta = b[k] - a[k]
    const edge = half[k] + radius
    if (Math.abs(delta) < 1e-10) {
      if (Math.abs(start) > edge) return
      continue
    }
    const normal = delta < 0 ? 1 : -1
    const near = (normal * edge - start) / delta
    if (near >= enter) {
      enter = near
      axis = k
      sign = normal
    }
    exit = Math.min(exit, (-normal * edge - start) / delta)
    if (enter > exit) return
  }
  if (axis) return { u: enter, axis, sign }
}

const parts = []
for (let i = 0; i < track.count; i++) {
  const x = i * track.spacing
  for (const [part, { y, width, height, depth }] of Object.entries(coach))
    parts.push({
      car: i,
      part,
      center: { x, y: track.rail + y, z: track.z },
      half: { x: width / 2, y: height / 2, z: depth / 2 },
    })
  if (i)
    parts.push({
      car: i,
      part: 'coupler',
      center: { x: x - track.spacing / 2, y: track.rail + 1, z: track.z },
      half: { x: 0.6, y: 0.12, z: 0.24 },
    })
  for (const dx of [-4.5, -3.15, 3.15, 4.5])
    for (const dz of [-1.47, 1.47])
      parts.push({
        car: i,
        part: 'wheel',
        center: { x: x + dx, y: track.rail + 0.48, z: track.z + dz },
        half: { x: 0.45, y: 0.47, z: 0.15 },
      })
}
const bridge = bridgeParts()

// Shot heights in sampleShot are relative to the bottom of the rendered ball.
export function railHit(a, b, start, end) {
  if (
    Math.max(a.z, b.z) < track.z - 3.4 ||
    Math.min(a.z, b.z) > track.z + 3.4 ||
    Math.min(a.y, b.y) > 32 ||
    Math.max(a.x, b.x) < track.west - 1 ||
    Math.min(a.x, b.x) > track.east + 1
  )
    return
  const p = { ...a, y: a.y + 0.089 },
    q = { ...b, y: b.y + 0.089 }
  let best
  for (const { part, center, half } of bridge) {
    if (Math.min(p.x, q.x) > center.x + half.x + radius || Math.max(p.x, q.x) < center.x - half.x - radius)
      continue
    const hit = sweepBox(p, q, center, half)
    if (hit && (!best || hit.u < best.u)) best = { ...hit, part, vx: 0 }
  }
  p.x -= trainAt(start).x
  q.x -= trainAt(end).x
  for (const { car, part, center, half } of parts) {
    if (p.x > center.x + half.x + radius && q.x > center.x + half.x + radius) continue
    if (p.x < center.x - half.x - radius && q.x < center.x - half.x - radius) continue
    const hit = sweepBox(p, q, center, half)
    if (hit && (!best || hit.u < best.u))
      best = { ...hit, car, part, vx: trainAt(start + (end - start) * hit.u).vx }
  }
  return best
}

function ballistic(hit, ms) {
  const t = (ms - hit.at) / 1000,
    { position: p, velocity: v } = hit
  return { x: p.x + v.x * t, y: p.y + v.y * t - 0.5 * gravity * t * t, z: p.z + v.z * t }
}

export function ricochetPoint(rail, t, approach) {
  const ms = t * rail.duration
  const hit = rail.hits.findLast((h) => h.at <= ms)
  return hit ? ballistic(hit, ms) : approach(rail.original, ms / rail.carryMs)
}

// Project the incoming relative velocity onto the struck face. Steel
// returns about half the normal speed. Tangential loss transfers part
// of the carriage's sideways motion to the ball.
function deflect(a, b, start, end, hit) {
  const { u, axis, sign, part, car, vx } = hit
  const position = {},
    velocity = {}
  for (const k of axes) {
    const surface = k === 'x' ? vx : 0
    const incoming = ((b[k] - a[k]) * 1000) / (end - start)
    velocity[k] = surface + (incoming - surface) * (k === axis ? -0.51 : 0.68)
    position[k] = a[k] + (b[k] - a[k]) * u
  }
  position[axis] += sign * 0.001
  // Low second hops roll off the curved roof rather than coming to rest
  // on a moving object that cannot be used as a playing surface.
  if (axis === 'y' && sign > 0 && velocity.y < 2.4) {
    velocity.z = (position.z < track.z ? -1 : 1) * Math.max(4.2, Math.abs(velocity.z))
    velocity.y = 2.4
  }
  return { at: start + (end - start) * u, position, velocity, axis, sign, part, car }
}

export function traceRail(hole, terrain, from, original, trainMs, carryMs, sample) {
  const bend = Math.abs(original.bend?.z ?? 0) * 0.15
  if (
    Math.max(from.z, original.end.z) + bend < track.z - 3.4 ||
    Math.min(from.z, original.end.z) - bend > track.z + 3.4
  )
    return
  let t = 0,
    a = sample(original, 0),
    last
  const hits = []
  // Resolve the original curved carry up to the first touch. After that
  // the recorded free-flight legs take over until turf, water or a tree.
  while (t < carryMs + 14000) {
    const end = last ? t + 6 : Math.min(carryMs, t + 6)
    const b = last ? ballistic(last, end) : sample(original, end / carryMs)
    const hit = railHit(a, b, trainMs + t, trainMs + end)
    if (hit && hits.length < 12) {
      last = deflect(a, b, t, end, hit)
      hits.push(last)
      t = last.at
      a = last.position
      continue
    }
    if (!last && end >= carryMs) return
    if (last) {
      const clearance = b.y - terrain.surface(b.x, b.z)
      const tree = clearance > 0.04 && clearance < 9 && strikesTree(hole, from, b)
      if (clearance <= 0.04 || tree) {
        let lo = t,
          hi = end
        if (!tree)
          for (let i = 0; i < 10; i++) {
            const mid = (lo + hi) / 2,
              p = ballistic(last, mid)
            if (p.y > terrain.surface(p.x, p.z) + 0.04) lo = mid
            else hi = mid
          }
        const { x, z } = ballistic(last, hi)
        const v = last.velocity,
          speed = Math.max(0.001, Math.hypot(v.x, v.z))
        const descent = ((gravity * (hi - last.at)) / 1000 - v.y) / speed
        const rail = { original, carryMs, duration: hi, hits, descent }
        return {
          air: {
            launch: original.launch,
            peak: original.peak,
            travel: original.travel,
            end: { x, z },
            tree,
            rail,
          },
          direction: { x: v.x / speed, z: v.z / speed },
          // Residual horizontal kinetic energy supplies a new roll distance.
          reach: Math.min(260, (speed * speed) / gravity),
        }
      }
    }
    t = end
    a = b
  }
}
