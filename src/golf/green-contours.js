// Trace two-inch height intervals once per view. Interpolate edge crossings
// in paper coordinates so the contour lines rotate with the map.
export function contours(ctx, view, green, height, pin) {
  const { width, height: rows } = ctx.canvas
  const { scale, ox, oz } = view
  const base = height(pin.x, pin.z)
  const step = 4
  let prior = []
  ctx.beginPath()
  for (let j = 0; j <= rows + step; j += step) {
    const row = []
    for (let i = 0; i <= width + step; i += step) {
      const x = (i - ox) / scale, z = (j - oz) / scale
      const value = green(x, z) ? (height(x, z) - base) * 18 : NaN
      const k = row.length
      row.push(value)
      if (!k || !j) continue
      const a = prior[k - 1], b = prior[k], c = value, d = row[k - 1]
      const first = Math.ceil(Math.min(a, b, c, d))
      const last = Math.max(a, b, c, d)
      for (let level = first; level < last; level++) {
        let open = false
        const point = (u, v) => {
          if (open) ctx.lineTo(u, v)
          else ctx.moveTo(u, v)
          open = !open
        }
        if ((a > level) !== (b > level)) point(i - step + step * (level - a) / (b - a), j - step)
        if ((b > level) !== (c > level)) point(i, j - step + step * (level - b) / (c - b))
        if ((d > level) !== (c > level)) point(i - step + step * (level - d) / (c - d), j)
        if ((a > level) !== (d > level)) point(i - step, j - step + step * (level - a) / (d - a))
      }
    }
    prior = row
  }
  ctx.strokeStyle = '#28655773'
  ctx.lineWidth = 0.9
  ctx.stroke()
}
