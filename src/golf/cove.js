import { survey, surveys, hump } from './headland.js'
import { isNarrows, narrowsShore, narrowsCuts } from './narrows.js'
// Stormbreak is measured in yards, with mean high water at zero. The coast is
// surveyed south to north. Each pair is [distance north of the tee, easting].
export const coveShore = [
  [-96, 76],
  [-44, 53],
  [-26, 27],
  [-9, 22],
  [1, 15],
  [8, 13],
  [9, 9],
  [14, 7],
  [16, 0],
  [18, -2],
  [19, -12],
  [24, -16],
  [28, -15],
  [31, -7],
  [37, -9],
  [40, -13],
  [45, -11],
  [51, -8],
  [54, -12],
  [55, -22],
  [57, -28],
  [64, -47],
  [70, -45],
  [74, -53],
  [82, -55],
  [89, -58],
  [93, -53],
  [98, -54],
  [104, -45],
  [106, -33],
  [110, -31],
  [112, -24],
  [119, -16],
  [125, -17],
  [130, -16],
  [132, -8],
  [136, -6],
  [138, 2],
  [142, 5],
  [144, 9],
  [151, 11],
  [156, 10],
  [162, 14],
  [168, 12],
  [174, 20],
  [180, 22],
  [185, 18],
  [193, 17],
  [200, 6],
  [202, -8],
  [210, -22],
  [218, -48],
  [222, -49],
  [232, -82],
  [238, -130],
  [250, -235],
]
function coast(stations) {
  const end = stations.at(-1)
  return {
    stations,
    landEnd: () => -end[0],
    shoreAt(z) {
      let lo = 0,
        hi = stations.length - 1
      if (-z >= end[0]) return end[1]
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1
        if (stations[mid][0] < -z) lo = mid
        else hi = mid
      }
      const [a, x] = stations[lo],
        [b, y] = stations[hi]
      return x + ((y - x) * (-z - a)) / (b - a)
    },
  }
}
export const coveEdge = coast(coveShore),
  narrowsEdge = coast(narrowsShore)
for (const plan of surveys.values()) {
  const end = plan.pin[1] + 145
  plan.edge = coast(
    plan.shore ?? [
      [-100, 205],
      [end, 205],
    ],
  )
  if (plan.west) plan.edge.westAt = coast(plan.west).shoreAt
}
export const isCoastal = (h) => !!survey(h) || isCove(h) || isNarrows(h)
export const cutsFor = (h) => survey(h) ?? (isNarrows(h) ? narrowsCuts : { greenRadius, apronRadius })
export const isCove = (h) => h.layout === 'stormbreak'
export function greenRadius(x, z) {
  const u = (x + 12) / 19
  const waist = Math.exp(-((u - 0.13) ** 2) * 9)
  return Math.hypot(u, (z + 153 + x * 0.24 + 1.7 * waist) / (13.5 - 3.1 * waist))
}
export const apronRadius = (x, z) => Math.hypot((x + 22) / 23, (z + 144 + (x + 20) * 0.47) / 23)
export const teeRadius = (x, z) => Math.hypot(x / 5.9, z / 6.3)
export const sandRadius = (x, z, b) =>
  Math.hypot((x - b.x) / b.rx, (z - b.z) / b.rz + 0.6 * ((x - b.x) / b.rx) ** 2)

const hill = (a, b) => Math.exp(-a * a - b * b)
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t))
function narrowsTerrain(hole) {
  const { greenRadius, apronRadius } = narrowsCuts
  const landEdge = (x, z) => Math.min(narrowsEdge.shoreAt(z) - x, z + 492)
  function height(x, z) {
    if (landEdge(x, z) < 0) return 0
    const n = -z
    const ridge = hill((x + 75) / 64, (n - 198) / 93)
    const moor = hill((x + 137) / 47, (n - 180) / 158)
    const knoll = hill((x + 46) / 38, (n - 333) / 42)
    const cut = apronRadius(x, z)
    const rough = ease((cut - 0.82) / 0.84)
    const surface =
      12 +
      9 * ridge +
      24 * moor +
      13 * knoll +
      7 * hill((x - 9) / 73, (n - 408) / 25) +
      1.2 * Math.cos(n * 0.081 + x * 0.05) +
      0.87 * Math.sin(x * 0.13 - n * 0.04) +
      rough *
        (1.55 * Math.sin(x * 0.16 + n * 0.09) +
          1.2 * Math.cos(n * 0.27) +
          0.5 * Math.sin(x * 0.29 - n * 0.21))
    const bluff = 34 - 14 * ease((n - 4) / 23)
    const blend = ease((Math.hypot(x, n * 0.54) - 8) / 31)
    const outer = hill((x - 30) / 34, (n - 263) / 42)
    const green = 14.2 + 0.036 * (n - 362) - 0.041 * (x - 44) + 0.67 * hill((x - 35) / 6, (n - 356) / 7)
    let y = bluff + (surface - bluff) * blend + 5.7 * outer
    y += (green - y) * (1 - ease((greenRadius(x, z) - 1) / 0.68))
    for (const b of hole.bunkers) y -= 1.18 * (1 - ease((sandRadius(x, z, b) - 0.45) / 0.7))
    return y
  }
  return { edge: narrowsEdge, landEdge, height, surface: height, ...narrowsCuts }
}
function headlandTerrain(hole, plan) {
  const { edge, apronRadius, greenRadius, at, bank, pin } = plan
  const landEdge = (x, z) =>
    Math.min(edge.shoreAt(z) - x, z - edge.landEnd(x), x - (edge.westAt?.(z) ?? -Infinity))
  const [px, end] = pin
  const top = at(end).y
  function height(x, z) {
    if (landEdge(x, z) < 0) return 0
    const n = -z,
      row = at(n),
      d = x - row.x
    const rough = ease((Math.abs(d) - row.w) / 35)
    const u = x - px,
      v = n - end
    const green = plan.green
      ? top + plan.green(u, v)
      : top + 0.037 * v + 0.03 * u + 0.65 * hump((u + 9) / 7, (v - 4) / 6)
    if (plan.alpine) {
      const margin = plan.margin?.(x, n) ?? Infinity
      const level = plan.level?.(x, n) ?? 0
      if (margin <= 0) return level
      const wild = ease((Math.abs(d) - row.w - 4) / 40) * ease((apronRadius(x, z) - 1.2) / 1.6)
      const waves = 0.49 * Math.sin(n * 0.085 + x * 0.091) + 0.33 * Math.cos(n * 0.13 - x * 0.048)
      const hills = wild * (5 + 3 * Math.sin(x * 0.091 + n * 0.046) + 2 * Math.cos(n * 0.087 - x * 0.06))
      let y = row.y + (waves + hills + (bank?.(x, n) ?? 0)) * ease((Math.hypot(x, n) - 7) / 18)
      y += (green - y) * (1 - ease((greenRadius(x, z) - 1) / 0.62))
      for (const b of hole.bunkers) y -= 1.2 * (1 - ease((sandRadius(x, z, b) - 0.48) / 0.64))
      return level + (y - level) * ease(margin / (plan.bankWidth ?? 8))
    }
    const hills =
      (plan.layout === 'bog' ? 0.27 : 1) *
      rough *
      (6 + 4 * Math.sin(x * 0.068 + n * 0.04) + 3 * Math.cos(n * 0.066 - x * 0.04))
    const undulation = 1.1 * Math.sin(x * 0.104 + n * 0.06) + 0.78 * Math.cos(n * 0.108 - x * 0.06)
    let y = row.y + (undulation + hills + (bank?.(x, n) ?? 0)) * ease((Math.hypot(x, z) - 7) / 18)
    if (plan.west) y = Math.max(3, y - hills)
    if (plan.layout === 'cathedral') {
      const beach = ease((n - 120) / 45) * ease((379 - n) / 43)
      y -= (y - 0.72) * beach * ease((x - row.x - 5) / Math.max(10, edge.shoreAt(z) - row.x - 5))
    }
    if (plan.layout === 'ebb') {
      // Broad flats outside the mown strip. The charted channels cut
      // through the flats and the fairway at the same waterline.
      y +=
        (0.65 + 0.23 * Math.sin(x * 0.14 + n * 0.09) + 0.14 * Math.cos(n * 0.19) - y) *
        ease((Math.abs(d) - row.w - 2) / 17) *
        ease((n - 30) / 51)
    }
    if (plan.layout === 'lastlight') {
      y += (21 - y) * ease((n - 425) / 26) * ease((n - 432) / 20)
    }
    if (plan.layout === 'keeper')
      y += (30 - y) * (1 - ease((Math.hypot((x - 10) / 23, (n - 191) / 17) - 0.72) / 0.54))
    y += (green - y) * (1 - ease((greenRadius(x, z) - 1) / 0.7))
    for (const b of hole.bunkers) y -= 1.1 * (1 - ease((sandRadius(x, z, b) - 0.48) / 0.67))
    if (plan.layout === 'cathedral') y = Math.max(0.94, y)
    const wet = plan.waterPoint?.(x, z)
    for (const w of hole.water) {
      const depth = Math.hypot(((wet?.x ?? x) - w.x) / w.rx, ((wet?.z ?? z) - w.z) / w.rz)
      y *= ease((depth - 1) / 0.19)
    }
    return y
  }
  return { edge, landEdge, height, surface: height, greenRadius, apronRadius, plan }
}
export function coveTerrain(hole) {
  if (survey(hole)) return headlandTerrain(hole, survey(hole))
  if (isNarrows(hole)) return narrowsTerrain(hole)
  function landEdge(x, z) {
    return Math.min(coveEdge.shoreAt(z) - x, z + 250)
  }
  function height(x, z) {
    if (landEdge(x, z) < 0) return 0
    const approach = z + 155
    // Keep the cup on a distinct, gently pitched shelf. The high left
    // shoulder feeds the ball down toward it, with a swale across the front.
    const green =
      10 -
      0.051 * approach -
      0.032 * x +
      1.07 * hill((x + 19) / 8, (approach - 4) / 10) -
      0.62 * hill((x + 6) / 10, (approach - 11) / 5)
    const collar = Math.min(greenRadius(x, z), apronRadius(x, z))
    const rough =
      10 +
      1.6 * Math.sin(0.14 * x + 0.03 * z) * Math.cos(0.15 * z) +
      1.1 * Math.sin(0.29 * z + 0.12 * x) +
      9 * hill((x + 66) / 27, (z + 164) / 44) +
      11 * hill((x + 98) / 49, (z + 63) / 38) +
      5 * hill((x + 12) / 31, (z + 191) / 22)
    const tee = 14.8 - (14.8 - 40 / 3) * ease((-z - 5) / 11)
    const teeBlend = ease((Math.hypot(x, z * 0.24) - 7.4) / 19)
    const greenBlend = ease((collar - 1) / 0.62)
    let y =
      z > -60
        ? tee + (rough - tee) * teeBlend - 2.6 * hill((x + 19) / 11, (z + 51) / 10) * ease((z + 60) / 7)
        : green + (rough - green) * greenBlend
    for (const b of hole.bunkers) y -= 0.82 * (1 - ease((sandRadius(x, z, b) - 0.5) / 0.6))
    return y
  }
  return { edge: coveEdge, landEdge, height, surface: height, greenRadius, apronRadius }
}
