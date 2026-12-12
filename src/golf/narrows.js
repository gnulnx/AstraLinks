// Stations in yards north of the bluff. The inlet bites all the way
// through the middle line before the granite tongue turns back east.
export const narrowsShore = [
  [-90, 62],
  [-30, 27],
  [-12, 21],
  [2, 14],
  [10, 9],
  [15, 5],
  [17, -3],
  [25, -8],
  [34, -7],
  [43, -17],
  [52, -16],
  [56, -21],
  [64, -18],
  [78, -29],
  [86, -26],
  [98, -34],
  [113, -32],
  [125, -41],
  [132, -37],
  [142, -44],
  [154, -42],
  [161, -49],
  [174, -46],
  [183, -49],
  [193, -40],
  [201, -42],
  [207, -30],
  [211, -29],
  [218, -16],
  [222, 3],
  [226, 11],
  [230, 31],
  [237, 38],
  [240, 45],
  [255, 49],
  [262, 47],
  [269, 53],
  [282, 50],
  [290, 55],
  [300, 53],
  [312, 65],
  [327, 61],
  [341, 69],
  [356, 66],
  [366, 71],
  [380, 67],
  [396, 72],
  [409, 57],
  [418, 60],
  [426, 38],
  [437, 26],
  [450, -28],
  [463, -59],
  [480, -168],
  [492, -235],
]
export const isNarrows = (h) => h.layout === 'narrows'
const oval = (x, z, a, b) => Math.hypot(x / a, z / b)
export function narrowsGreen(x, z) {
  const u = x - 42,
    v = z + 360
  return oval(u + 0.22 * v, v, 15 + 1.7 * Math.sin(v * 0.24), 19)
}
export function narrowsFairway(x, z) {
  const n = -z
  const spine = -73 + 0.00155 * (n - 190) ** 2
  const ridge = oval(x - spine, Math.max(0, 132 - n, n - 224), 24 + 4 * Math.cos(n * 0.032), 33)
  const shelf = oval(
    x - 24 - 0.12 * (n - 250),
    Math.max(0, 255 - n, n - 315),
    17 + 3 * Math.cos((n - 256) * 0.066),
    26,
  )
  const saddle = oval(x + 24 - 0.66 * (n - 275), n - 275, 24, 48)
  return Math.min(ridge, shelf, saddle, oval(x - 39, z + 344, 24, 32))
}
export const narrowsCuts = { greenRadius: narrowsGreen, apronRadius: narrowsFairway }
