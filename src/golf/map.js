import { contours } from './green-contours.js'
import { gradient } from './roll.js'
import { createTerrain } from './terrain.js'
import { isCoastal } from './cove.js'
import { bearing, coastline, distance, lie } from './course.js'

// The editor and the player's yardage map use the same world-to-paper transform.
export function drawMap(canvas, h, ball = null, full = false, view = null) {
  const c = canvas.getContext('2d'),
    w = canvas.width,
    k = canvas.height
  const points = [
    h.tee,
    ...h.fairway,
    h.pin,
    ...h.water,
    ...h.bunkers,
    ...h.trees,
    ...(h.terrain ?? []).flatMap((p) => [
      { x: p.x - p.rx, z: p.z - p.rz },
      { x: p.x + p.rx, z: p.z + p.rz },
    ]),
  ]
  const xs = points.map((p) => p.x),
    zs = points.map((p) => p.z)
  if (ball) {
    xs.push(ball.x)
    zs.push(ball.z)
  }
  const left = full ? -190 : Math.min(...xs) - 32,
    right = full ? 190 : Math.max(...xs) + 32
  const top = full ? -565 : Math.min(...zs) - 30,
    bottom = full ? 60 : Math.max(...zs) + 30
  let scale = Math.min(w / (right - left), k / (bottom - top))
  let ox = (w - scale * (right - left)) / 2 - left * scale,
    oz = (k - scale * (bottom - top)) / 2 - top * scale
  if (view) {
    scale = view.scale
    ox = view.ox
    oz = view.oz
  }
  const X = (p) => ox + p.x * scale,
    Z = (p) => oz + p.z * scale
  c.fillStyle = '#234c3f'
  c.fillRect(0, 0, w, k)
  const edge = coastline(h)
  c.fillStyle = '#528e94'
  c.beginPath()
  c.moveTo(w, 0)
  for (let py = 0; py <= k; py += 2) {
    c.lineTo(ox + edge.shoreAt((py - oz) / scale) * scale, py)
  }
  c.lineTo(w, k)
  c.fill()
  if (edge.westAt) {
    c.beginPath()
    c.moveTo(0, 0)
    for (let py = 0; py <= k; py += 2) {
      c.lineTo(ox + edge.westAt((py - oz) / scale) * scale, py)
    }
    c.lineTo(0, k)
    c.fill()
  }
  c.beginPath()
  c.moveTo(0, 0)
  for (let px = 0; px <= w; px += 2) {
    c.lineTo(px, oz + edge.landEnd((px - ox) / scale) * scale)
  }
  c.lineTo(w, 0)
  c.fill()
  if (full) {
    c.strokeStyle = '#ffffff13'
    c.lineWidth = 1
    c.beginPath()
    for (let x = -200; x <= 200; x += 25) {
      c.moveTo(X({ x }), 0)
      c.lineTo(X({ x }), k)
    }
    for (let z = -575; z <= 75; z += 25) {
      c.moveTo(0, Z({ z }))
      c.lineTo(w, Z({ z }))
    }
    c.stroke()
  }
  if (isCoastal(h)) {
    // Sample actual playable contours, including the waist of the green.
    const fills = { Water: '#528e94', Fairway: '#779960', Green: '#c3de82', Bunker: '#e5c48b' }
    for (let y = 0; y < k; y++) {
      for (let x = 0; x < w; x++) {
        const key = lie(h, { x: (x - ox) / scale, z: (y - oz) / scale }, edge)
        if (!fills[key]) continue
        c.fillStyle = fills[key]
        c.fillRect(x, y, 1, 1)
      }
    }
  } else {
    c.lineWidth = 42 * scale
    c.strokeStyle = '#779960'
    c.lineCap = 'round'
    c.lineJoin = 'round'
    c.beginPath()
    ;[h.tee, ...h.fairway, h.pin].forEach((p, i) => (i ? c.lineTo(X(p), Z(p)) : c.moveTo(X(p), Z(p))))
    c.stroke()
  }
  for (const p of h.terrain ?? []) {
    const x = X(p),
      z = Z(p)
    c.save()
    c.strokeStyle = p.kind === 'valley' ? '#a5d8ee' : p.kind === 'rolls' ? '#fcda82' : '#fff0ba'
    c.lineWidth = full ? 1.4 : 1.1
    if (p.kind === 'valley') c.setLineDash([4, 3])
    c.globalAlpha = full ? 0.8 : 0.55
    for (const radius of full ? [1, 0.72, 0.43] : [1, 0.57]) {
      c.beginPath()
      c.ellipse(x, z, p.rx * scale * radius, p.rz * scale * radius, 0, 0, 2 * Math.PI)
      c.stroke()
    }
    if (full) {
      c.fillStyle = c.strokeStyle
      c.font = 'bold 12px monospace'
      c.textAlign = 'center'
      const symbol = p.kind === 'valley' ? '−' : p.kind === 'rolls' ? '±' : '+'
      c.fillText(symbol + p.height, x, z - 6)
    }
    c.restore()
  }
  function oval(p, rx, rz, color) {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(X(p), Z(p), rx * scale, rz * scale, 0, 0, Math.PI * 2)
    c.fill()
  }
  if (!isCoastal(h)) {
    for (const p of h.bunkers) oval(p, p.rx, p.rz, '#e5c48b')
    oval(h.pin, 15, 15, '#b9cc80')
  }
  if (!isCoastal(h)) for (const p of h.water) oval(p, p.rx, p.rz, '#65a9ae')
  for (const p of h.trees) {
    oval(p, 4, 4, '#132f24')
    oval({ x: p.x - 1, z: p.z - 1 }, 2.5, 2.5, '#54784c')
  }
  oval(h.tee, 5, 5, '#e6dbab')
  if (full) for (const p of h.fairway) oval(p, 2.1, 2.1, '#d9e3b5')
  if (view) return
  const x = X(h.pin),
    z = Z(h.pin),
    flag = full ? 18 : 10
  c.strokeStyle = '#fff3d5'
  c.lineWidth = 2
  c.beginPath()
  c.moveTo(x, z)
  c.lineTo(x, z - flag)
  c.stroke()
  c.fillStyle = '#eebe58'
  c.beginPath()
  c.moveTo(x, z - flag)
  c.lineTo(x + flag * 0.8, z - flag * 0.75)
  c.lineTo(x, z - flag * 0.5)
  c.fill()
  if (ball) {
    c.fillStyle = 'white'
    c.beginPath()
    c.arc(X(ball), Z(ball), 4, 0, 2 * Math.PI)
    c.fill()
  }
  if (full) {
    c.fillStyle = '#e7e3c5'
    c.font = '13px monospace'
    c.fillText('N ↑', 18, 26)
    c.fillText('25 YD GRID', 18, k - 18)
  }
  return (px, py) => ({
    x: Math.max(-180, Math.min(180, Math.round((px - ox) / scale))),
    z: Math.max(-550, Math.min(45, Math.round((py - oz) / scale))),
  })
}

// Lock the axis to the lie, independent of the player's aim. A square crop
// covering the diagonal lets the terrain and arrows rotate without bare corners.
export function cupUpView(ball, pin, w, h, rolling) {
  const rotation = -bearing(ball, pin)
  const cos = Math.cos(rotation), sin = Math.sin(rotation)
  const cx = (ball.x + pin.x) / 2, cz = (ball.z + pin.z) / 2
  const across = (p) => cos * (p.x - cx) - sin * (p.z - cz)
  const down = (p) => sin * (p.x - cx) + cos * (p.z - cz)
  let scale = (h - 66) / Math.max(0.01, distance(ball, pin))
  // Leave extra space if a long putt rolls past the cup. Never turn the
  // green around mid-roll, even if the ball crosses to the opposite side.
  if (rolling) {
    scale = Math.min(scale, (w / 2 - 24) / Math.abs(across(rolling)), (h / 2 - 28) / Math.abs(down(rolling)))
  }
  const size = Math.ceil(Math.hypot(w, h)) + 2
  return {
    rotation, size, scale,
    ox: size / 2 - cx * scale,
    oz: size / 2 - cz * scale,
    x: (p) => w / 2 + across(p) * scale,
    y: (p) => h / 2 + down(p) * scale,
  }
}

// Keep arrow motion separate from the ball and swing clocks. A long frame
// should slow the read briefly instead of skipping an entire fade.
export function arrowMotion() {
  let last = null, seconds = 0
  return {
    due(now) {
      // Leave a little margin for fractional 30/60 Hz frame timestamps.
      return last === null || now - last >= 32
    },
    advance(now) {
      if (last !== null && now <= last) return seconds
      if (last !== null) seconds += Math.min(now - last, 50) * .001 * .7
      last = now
      return seconds
    },
  }
}

export function arrowOpacity(phase) {
  // Ease to transparent at both ends, hiding the return to the uphill end.
  const fade = Math.min(1, phase * 5, (1 - phase) * 5)
  return fade * fade * (3 - 2 * fade)
}

// Cache the terrain and arrows between changes of lie or view.
export function yardageMap(canvas, clock = () => performance.now()) {
  const ctx = canvas.getContext('2d')
  const paper = document.createElement('canvas')
  const w = 190, h = 246
  const ink = '#112f29',
    gold = '#ffce66',
    ivory = '#fff7db'
  let hole, view, putting, start, target, trail, shot, range, cupUp = false
  let aids = null, flow = []
  const motion = arrowMotion()
  const X = (p) => cupUp ? view.x(p) : p.x * view.scale + view.ox
  const Z = (p) => cupUp ? view.y(p) : p.z * view.scale + view.oz
  function courseView(ball, extra) {
    const pts = putting
      ? [hole.pin, ball]
      : [hole.tee, hole.pin, ...hole.fairway, ...hole.trees, ...hole.bunkers, ball]
    pts.push(extra)
    const xs = pts.map((p) => p.x),
      zs = pts.map((p) => p.z)
    const l = Math.min(...xs),
      r = Math.max(...xs),
      t = Math.min(...zs),
      b = Math.max(...zs)
    const pad = putting ? Math.min(4, Math.max(.8, distance(ball,hole.pin))) : 16
    const scale = Math.min((w - 24) / (r - l + pad * 2), (h - 38) / (b - t + pad * 2))
    return { scale, ox: w / 2 - ((r + l) * scale) / 2, oz: h / 2 - ((b + t) * scale) / 2 }
  }
  function fit(ball, extra) {
    view = cupUp ? cupUpView(ball, hole.pin, w, h, shot ? extra : null) : courseView(ball, extra)
    paper.width = view.size ?? w
    paper.height = view.size ?? h
    drawMap(paper, hole, null, false, view)
    flow = []
    if (!putting) return
    const c = paper.getContext('2d'),
      { scale } = view,
      { height } = createTerrain(hole)
    const green = (x, z) => lie(hole, { x, z }) === 'Green'
    if (aids?.contours) contours(c, view, green, height, hole.pin)
    if (aids && !aids.arrows) return
    for (let j = 12; j < paper.height; j += 19)
      for (let i = 11; i < paper.width; i += 19) {
        const x = (i - view.ox) / scale,
          z = (j - view.oz) / scale
        if (!green(x, z)) continue
        const g = gradient(height, x, z),
          s = Math.hypot(g.x, g.z)
        if (s < 0.008) continue
        const len = Math.min(7, (aids?.contrast ? 3 : 2) + s * 51)
        const angle = Math.atan2(-g.z, -g.x)
        const color = aids?.contrast ? 'rgba(9,63,50,' + Math.min(1, .35 + s * 9) + ')' : '#285437aa'
        const width = aids?.contrast ? Math.min(2.1, 1 + 12 * s) : 1.35
        if (aids?.motion) flow.push({ i, j, len, angle, color, width, speed: .28 + 9 * s })
        else arrow(c, i, j, angle, len, color, width)
      }
  }
  function arrow(c, x, y, angle, len, color, width, travel = 0) {
    c.save()
    c.translate(x, y)
    c.rotate(angle)
    c.translate(travel, 0)
    c.strokeStyle = color
    c.lineWidth = width
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(-len, 0)
    c.lineTo(len, 0)
    c.moveTo(len - 3, -2.5)
    c.lineTo(len, 0)
    c.lineTo(len - 3, 2.5)
    c.stroke()
    c.restore()
  }
  function outside(p) {
    return X(p) < 9 || X(p) > w - 9 || Z(p) < 10 || Z(p) > h - 10
  }
  function spot(p, r, color) {
    ctx.beginPath()
    ctx.arc(X(p), Z(p), r, 0, Math.PI * 2)
    ctx.lineWidth = 2
    ctx.strokeStyle = ink
    ctx.fillStyle = color
    ctx.fill()
    ctx.stroke()
  }
  function paint(ball, now = clock()) {
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
    // Rotate the terrain and downhill arrows together. Draw the flag and yardage upright.
    ctx.save()
    ctx.translate(w / 2, h / 2)
    ctx.rotate(view.rotation ?? 0)
    ctx.translate(-paper.width / 2, -paper.height / 2)
    ctx.drawImage(paper, 0, 0)
    const seconds = flow.length ? motion.advance(now) : 0
    for (const { i, j, len, angle, color, width, speed } of flow) {
      const t = (seconds * speed + i * .017 + j * .019) % 1
      ctx.globalAlpha = arrowOpacity(t)
      arrow(ctx, i, j, angle, len, color, width, (t - .5) * 10)
    }
    ctx.restore()
    if (aids?.line) {
      ctx.beginPath()
      ctx.moveTo(X(start), Z(start))
      ctx.lineTo(X(hole.pin), Z(hole.pin))
      // Mark the same thirds used by the break read, even at dead-center aim.
      const dx = X(hole.pin) - X(start), dz = Z(hole.pin) - Z(start)
      const unit = 7 / Math.max(1, Math.hypot(dx, dz))
      for (const t of [1 / 3, 2 / 3]) {
        const x = X(start) + t * dx, z = Z(start) + t * dz
        ctx.moveTo(x - dz * unit, z + dx * unit)
        ctx.lineTo(x + dz * unit, z - dx * unit)
      }
      ctx.strokeStyle = '#117b79'
      ctx.lineWidth = 6
      ctx.stroke()
      ctx.strokeStyle = 'white'
      ctx.lineWidth = 2.5
      ctx.stroke()
    }
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(X(start), Z(start))
    if (shot) for (const p of trail) ctx.lineTo(X(p), Z(p))
    else ctx.lineTo(X(target), Z(target))
    ctx.lineWidth = 4
    ctx.strokeStyle = '#112e29cf'
    ctx.stroke()
    ctx.setLineDash(shot ? [] : [5, 4])
    ctx.lineWidth = 2.15
    ctx.strokeStyle = shot ? ivory : gold
    ctx.stroke()
    ctx.setLineDash([])
    const flag = hole.pin
    spot(flag, 3.3, ink)
    ctx.fillStyle = ink
    ctx.fillRect(X(flag) - 1, Z(flag) - 16, 2, 16)
    ctx.beginPath()
    ctx.moveTo(X(flag), Z(flag) - 17)
    ctx.lineTo(X(flag) + 12, Z(flag) - 13)
    ctx.lineTo(X(flag), Z(flag) - 9)
    ctx.closePath()
    ctx.fillStyle = '#ff6c43'
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.3
    ctx.stroke()
    ctx.fill()
    if (!shot && !outside(target)) {
      ctx.beginPath()
      ctx.arc(X(target), Z(target), 6, 0, Math.PI * 2)
      ctx.strokeStyle = ink
      ctx.lineWidth = 4
      ctx.stroke()
      ctx.strokeStyle = gold
      ctx.lineWidth = 2
      ctx.stroke()
    }
    spot(ball, 5, 'white')
    // Leave the course clear at the top and bottom of the frame.
    const yards = shot ? distance(start, ball) : range
    const units = aids?.feet ? Math.round(yards * 3) + ' FT' :
      (yards < 10 ? yards.toFixed(1) : Math.round(yards)) + ' YD'
    const text = aids && !shot ? 'MAX ' + units : units
    ctx.font = 'bold 13px monospace'
    ctx.fillStyle = ink
    ctx.fillRect(4, h - 22, ctx.measureText(text).width + 14, 19)
    ctx.fillStyle = shot ? ivory : gold
    ctx.fillText(text, 11, h - 8)
  }
  return {
    setAids(options) {
      aids = options
      view = null
      flow = []
    },
    animate() {
      if (!flow.length || shot) return
      const now = clock()
      if (motion.due(now)) paint(start, now)
    },
    aim(holeData, ball, angle, yards, isPutt, orient = false) {
      const newLie = !start || start.x !== ball.x || start.z !== ball.z
      const align = isPutt && orient
      shot = null
      start = ball
      target = { x: ball.x + Math.sin(angle) * yards, z: ball.z - Math.cos(angle) * yards }
      if (
        newLie ||
        range !== yards ||
        hole !== holeData ||
        putting !== isPutt ||
        cupUp !== align ||
        !view ||
        // In Cup up, a full-power aim line can extend past the edge without moving the map.
        (!align && outside(target)) ||
        outside(ball)
      ) {
        hole = holeData
        range = yards
        putting = isPutt
        cupUp = align
        fit(ball, target)
      }
      paint(ball)
    },
    follow(holeData, current, ball, orient = false) {
      if (shot !== current) {
        const align = current.putt && orient
        const changed = align && (start?.x !== current.from.x || start?.z !== current.from.z)
        shot = current
        start = shot.from
        trail = []
        if (hole !== holeData || !view || putting !== shot.putt || cupUp !== align || changed || outside(start)) {
          hole = holeData
          putting = shot.putt
          cupUp = align
          fit(start, hole.pin)
        }
      }
      if (outside(ball)) fit(start, ball)
      if (!trail.length || distance(ball, trail.at(-1)) * view.scale > 0.32) trail.push(ball)
      paint(ball)
    },
  }
}
