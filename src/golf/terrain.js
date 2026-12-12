import { isCoastal, coveTerrain } from './cove.js'
import { coastline } from './course.js'

export const SEA_LEVEL = -4.6
const clamp01 = (value) => Math.max(0, Math.min(1, value))
const lerp = (a, b, t) => a + (b - a) * t
const smooth = (min, max, value) => {
  const t = clamp01((value - min) / (max - min))
  return t * t * (3 - 2 * t)
}

export function createTerrain(hole) {
  if (isCoastal(hole)) return coveTerrain(hole)
  const { tee, pin } = hole
  const edge = coastline(hole)
  const landEdge = (x, z) => Math.min(edge.shoreAt(z) - x, z - edge.landEnd(x))
  const segments = [tee, ...hole.fairway, pin].slice(1).map((b, i) => {
    const a = i === 0 ? tee : hole.fairway[i - 1]
    const dx = b.x - a.x, dz = b.z - a.z
    return { a, dx, dz, lengthSquared: dx * dx + dz * dz }
  })
  function centerAt(z) {
    let best = Infinity, x = tee.x
    for (const { a, dx, dz } of segments) {
      const t = clamp01((z - a.z) / (dz || 1))
      const d = Math.abs(z - a.z - dz * t)
      if (d < best) {
        best = d
        x = a.x + dx * t
      }
    }
    return x
  }
  function fairwayDistance(x, z) {
    let best = Infinity
    for (const { a, dx, dz, lengthSquared } of segments) {
      const t = clamp01(((x - a.x) * dx + (z - a.z) * dz) / (lengthSquared || 1))
      best = Math.min(best, Math.hypot(x - a.x - dx * t, z - a.z - dz * t))
    }
    return best
  }
  const features = hole.terrain ?? []
  function sculpt(x, z) {
    let elevation = 0
    for (const feature of features) {
      const across = (x - feature.x) / feature.rx
      const along = (z - feature.z) / feature.rz
      const falloff = 1 - across * across - along * along
      if (falloff <= 0) continue
      const profile = feature.kind === 'rolls' ? Math.cos(along * 3 * Math.PI)
        : feature.kind === 'valley' ? -1 : 1
      elevation += feature.height * profile * falloff * falloff
    }
    return Math.max(-85, Math.min(115, elevation))
  }
  function contours(x, z) {
    const distanceToEdge = landEdge(x, z)
    if (distanceToEdge < 0) return -7 + Math.max(-2, distanceToEdge) * 0.35
    const clear = clamp01((fairwayDistance(x, z) - 21) / 29)
    const dune = x > centerAt(z) ? 0.34 : 1
    const teeBluff = 7.8 * Math.exp(-((Math.hypot(x - tee.x, z - tee.z) / 43) ** 2))
    const fairwayRoll = 1.3 + 1.1 * Math.sin(z * 0.037 + x * 0.025) + 0.75 * Math.cos(z * 0.021 - x * 0.049)
    const rough = dune * clear * (3.4 + 2.4 * Math.sin(x * 0.061 + z * 0.052) + 1.4 * Math.sin(z * 0.081 - x * 0.037))
    return (teeBluff + fairwayRoll + rough + sculpt(x, z)) * clamp01(distanceToEdge / 5)
  }
  const ponds = hole.water.map((pond) => ({ ...pond, level: contours(pond.x, pond.z) - 0.3 }))
  const teeLevel = contours(tee.x, tee.z)
  const greenLevel = contours(pin.x, pin.z)
  // Preserve naturally occurring sidehill breaks on the older links greens.
  // Keep short practice greens level where they overlap the tee pad.
  const tilt = Math.hypot(pin.x-tee.x,pin.z-tee.z)>30 ? .46 : 0
  const pinSculpt = sculpt(pin.x, pin.z)
  function height(x, z) {
    let elevation = contours(x, z)
    for (const pond of ponds) {
      const margin = (Math.hypot((x - pond.x) / pond.rx, (z - pond.z) / pond.rz) - 1) * Math.min(pond.rx, pond.rz)
      elevation = lerp(pond.level - 1.2, elevation, smooth(0.8, 6, margin))
    }
    const teeDistance = Math.hypot(x - tee.x, z - tee.z)
    const pinDistance = Math.hypot(x - pin.x, z - pin.z)
    elevation = lerp(teeLevel, elevation, smooth(6.5, 12, teeDistance))
    if (pinDistance >= 21) return elevation
    const shape=sculpt(x,z)-pinSculpt
    const green=greenLevel+shape*.24+tilt*(elevation-greenLevel-shape)
    return lerp(green, elevation, smooth(15, 21, pinDistance))
  }
  function surface(x, z) {
    for (const pond of ponds) {
      if (((x - pond.x) / pond.rx) ** 2 + ((z - pond.z) / pond.rz) ** 2 < 1)
        return pond.level + 0.02
    }
    return landEdge(x, z) < 0 ? SEA_LEVEL : height(x, z)
  }
  return { edge, landEdge, centerAt, fairwayDistance, ponds, height, surface }
}
