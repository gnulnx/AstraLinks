import { sceneTexture } from './scene-texture.js'
import { track, coach, trainAt, flyoverTrainMs, bridgeParts } from './rail.js'
import { cascade } from './cascade.js'
import { Reflector } from 'three/addons/objects/Reflector.js'
import * as T from 'three'
import { V, geometry, TAU, random, addMesh } from './geometry.js'
import { grain } from './cove-water.js'
import { buildLand } from './cove-land.js'
import { skyline, alpineForest } from './alpine.js'
import { outcrops, lake } from './alpine-materials.js'
import { fescue } from './cove-plants.js'

// Batch scenery into a single colored mesh per moving part. Coordinates in
// this module use positive north, just like the survey and its flight path.
function model(parent) {
  const pos = [],
    faces = [],
    colors = []
  const material = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide })
  function solid(color, x, y, n, w, h, d, shape, rotation) {
    const tint = new T.Color(color),
      first = pos.length / 3
    const v = V(),
      scale = V(w, h, d)
    const a = shape.attributes.position
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i).multiply(scale)
      if (rotation) v.applyQuaternion(rotation)
      pos.push(x + v.x, y + v.y, -n + v.z)
      colors.push(tint.r, tint.g, tint.b)
    }
    if (shape.index) for (const i of shape.index.array) faces.push(i + first)
    else for (let i = 0; i < a.count; i++) faces.push(first + i)
  }
  function box(c, x, y, n, w, h, d, tilt = 0, yaw = 0) {
    solid(c, x, y, n, w, h, d, cube, new T.Quaternion().setFromEuler(new T.Euler(0, yaw, tilt)))
  }
  function rock(c, x, y, n, w, h, d, tilt = 0) {
    solid(c, x, y, n, w, h, d, stone, new T.Quaternion().setFromEuler(new T.Euler(0.19, x, tilt)))
  }
  function beam(c, a, b, r) {
    const line = V(b[0] - a[0], b[1] - a[1], a[2] - b[2])
    solid(
      c,
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
      (a[2] + b[2]) / 2,
      r,
      line.length(),
      r,
      cube,
      new T.Quaternion().setFromUnitVectors(V(0, 1, 0), line.normalize()),
    )
  }
  function log(c, a, b, diameter) {
    const line = V(b[0] - a[0], b[1] - a[1], a[2] - b[2])
    const q = new T.Quaternion().setFromUnitVectors(V(0, 1, 0), line.clone().normalize())
    const length = line.length()
    const x = (a[0] + b[0]) / 2,
      y = (a[1] + b[1]) / 2,
      n = (a[2] + b[2]) / 2
    solid(c, x, y, n, diameter, length, diameter, trunk, q)
    solid('#e3b780', x, y, n, 0.85 * diameter, length + 0.02, 0.85 * diameter, trunk, q)
  }
  function finish() {
    return addMesh(parent, geometry(pos, faces, colors), material)
  }
  return { box, beam, rock, solid, log, finish }
}
const cube = new T.BoxGeometry(),
  stone = new T.DodecahedronGeometry(1),
  cone = new T.ConeGeometry(1, 1, 9),
  trunk = new T.CylinderGeometry(0.44, 0.5, 1, 10)
const timber = '#663f2b',
  iron = '#203948',
  cream = '#ffe8b7',
  red = '#f32c15',
  glass = '#215366'

function tram(world, land, a, b, reverse = false) {
  for (const dx of [-0.94, 0.94]) land.beam(iron, [a[0] + dx, a[1], a[2]], [b[0] + dx, b[1], b[2]], 0.105)
  for (const [x, y, n] of [a, b]) {
    land.box(iron, x, y / 2, n, 1.1, y, 1.1)
    land.box(iron, x, y, n, 6, 0.6, 1.5)
    for (const s of [-1, 1]) land.beam(iron, [x, y - 5, n], [x + s * 2.6, y, n], 0.3)
  }
  const car = model(world)
  car.box(red, 0, -4, 0, 4, 2.1, 3.6)
  car.box(glass, 0, -2.45, 0, 3.94, 1.6, 3.55)
  for (const s of [-1, 1]) for (const t of [-1, 0, 1]) car.box(red, s * 1.95, -2.4, t * 1.7, 0.15, 1.9, 0.16)
  car.box(cream, 0, -3.24, 0, 4.06, 0.23, 3.66)
  car.box(red, 0, -1.55, 0, 4.2, 0.32, 3.83)
  car.box(iron, 0, -0.72, 0, 0.38, 1.55, 0.5)
  const cabin = car.finish()
  return (time, finish) => {
    const ride = 0.5 + 0.49 * Math.sin(time * 0.115 + (reverse ? 2.68 : -0.47))
    const u = reverse ? T.MathUtils.lerp(ride, 0.025, finish) : ride
    cabin.position.set(a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]), -a[2] - u * (b[2] - a[2]))
    cabin.rotation.z = 0.035 * Math.sin(1.4 * time)
  }
}

function station(land, x, y, n) {
  land.box(timber, x, y + 2, n, 16, 9, 11)
  land.box('#524939', x, y + 0.25, n, 17, 1.5, 12)
  for (let i = 0; i < 5; i++) land.box(timber, x, y + 6.68 + i * 0.56, n, 15 - i * 3, 0.57, 11)
  for (const s of [-1, 1]) {
    land.box('#457373', x + s * 4.4, y + 8, n, 10, 0.64, 14, -s * 0.37)
    land.box('#c49b69', x + s * 4.4, y + 7.6, n - 6.95, 10, 0.28, 0.22, -s * 0.37)
    land.box(iron, x + s * 6, y + 5, n - 0.2, 0.98, 10, 1.26)
  }
  for (let i = -2; i <= 2; i++) {
    const u = x + 3 * i
    land.box(iron, u, y + 4, n - 5.55, 2.55, 3.25, 0.3)
    for (const s of [-1, 1]) land.box(cream, u + 0.54 * s, y + 4, n - 5.72, 0.94, 2.82, 0.13)
    land.box(timber, u, y + 4.58, n - 5.81, 2.24, 0.14, 0.09)
  }
  land.box(timber, x, y + 1.2, n - 6, 17, 0.48, 5)
  for (let i = -4; i <= 4; i++) land.box(timber, x + 2 * i, y + 1.9, n - 8.36, 0.19, 1.43, 0.19)
  land.box('#a0713e', x, y + 2.62, n - 8.36, 16.5, 0.19, 0.25)
}

// The distant front nine is cut into one sloping, wooded shore. Use the
// same height for the turf, station and tree roots so no platforms can float.
function overlook(world, land, forest) {
  const r = random(617)
  const shore = (x) =>
    470 - 142 * Math.sin(x * 0.006) ** 2 + 17 * Math.sin(0.044 * x) + 6 * Math.cos(0.092 * x)
  const grade = (x, d) =>
    -1.2 +
    Math.min(1, d * 0.065) *
      (5 + 0.044 * d + 3 * Math.sin(x * 0.043 + d * 0.054) + 1.25 * Math.sin(d * 0.158 + x * 0.078))
  const pos = [],
    faces = [],
    colors = []
  for (let i = 0; i <= 240; i++) {
    const x = (i - 120) * 3.5
    for (let j = 0; j <= 43; j++) {
      const d = j > 40 ? 160 + 45 * (j - 40) : j * 4
      const n = shore(x) + d
      const y = grade(x, d)
      const lane = ((x + 10 * Math.sin(0.044 * d + x * 0.012) + 540) % 60) - 30
      const fair = Math.abs(lane) < 9 + 2 * Math.cos(d * 0.16) && d > 17 && d < 112
      const green = Math.hypot(lane, d - 111) < 13
      const sand = Math.hypot(lane + 13, (d - 105) * 0.73) < 5
      const col = new T.Color(
        y < 2 ? '#9eaa96' : sand ? '#d6bd7d' : green ? '#8fac51' : fair ? '#659846' : '#295838',
      )
      const shade = 0.87 + 0.08 * Math.sin(d * 0.8) + 0.13 * r()
      const k = pos.length / 3
      pos.push(x, y, -n)
      colors.push(col.r * shade, col.g * shade, col.b * shade)
      if (i && j) faces.push(k - 45, k - 1, k, k - 45, k, k - 44)
      if (!fair && !green && !sand && y > 2 && r() < 0.22 && Math.hypot(x + 184, n - 438) > 17)
        forest.pine(x, y - 0.6, n, 6 + 12 * r(), i % 3)
    }
  }
  const mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false })
  addMesh(world, geometry(pos, faces, colors), mat)
  station(land, -184, grade(-184, 438 - shore(-184)), 438)
}

export function buildValley(world, hole, terrain, grass) {
  const { plan, height } = terrain
  const id = plan.number,
    r = random(714 + id),
    land = model(world),
    animate = []
  const clock = { value: 0 },
    ball = { value: V() }
  const sky = skyline(world, plan, clock)
  const cliffs = outcrops(world, id)
  buildLand(world, hole, terrain, grass, clock, false, cliffs.texture)
  const uniforms = { ball, t: clock, breeze: { value: new T.Vector2() } }
  const forest = alpineForest(world, terrain, hole, uniforms)
  fescue(world, terrain, hole, uniforms)
  const ground = (x, n) => height(x, -n)
  if (plan.distantFlag) {
    const [x, n] = plan.distantFlag
    const y = ground(x, n)
    land.box(cream, x, y + 1, n, 0.14, 7, 0.14)
    land.box(red, x + 1.12, y + 4, n, 2.3, 1.1, 0.11)
  }
  let mirror
  if (id === 1 || id === 18) {
    const first = id === 1
    const x = first ? -35 : -53,
      n = first ? -19 : 573,
      y = ground(x, n)
    lodge(land, x, y, n)
    const bx = x + 10,
      porch = first ? -5 : n - 11
    if (first) {
      land.box('#854125', -30, y + 6, -8, 14, 0.48, 8)
      land.box(timber, -36, y + 2, -5, 0.6, 9, 0.6)
    }
    land.beam(timber, [bx, y - 4, porch], [bx, y + 6, porch], 0.36)
    land.box(timber, bx, y + 6, porch + 1, 0.42, 0.36, 2.8)
    land.solid('#ffb927', bx, y + 5.16, porch + 2, 0.63, 1.49, 0.63, cone)
    land.rock('#e79522', bx, y + 4.34, porch + 2, 0.22, 0.23, 0.22)
    animate.push(
      first
        ? tram(world, land, [-32, 37, 6], [84, 84, 342])
        : tram(world, land, [-64, 26, 562], [95, 103, 354], true),
    )
    if (first) haze(world, clock, 0, 21, 155, 280, 188, 0.47)
  }
  if (id === 2) {
    for (const [x, n, h] of [
      [-49, 104, 9],
      [-56, 141, 14],
      [-54, 174, 11],
      [-62, 215, 18],
      [-55, 258, 9],
    ]) {
      const y = ground(x, n)
      cliffs.rock('#667a87', x, y, n, h, h, h * 0.82)
      cliffs.rock('#f8f6de', x, y + h * 0.3, n, h * 1.02, h * 0.134, h * 0.88, 0.21)
    }
    haze(world, clock, 26, 10, 240, 74, 240, 0.63)
  }
  if (id === 3) {
    flowers(world, r, ground, uniforms, [
      [15, 36, 7, 39],
      [23, 73, 10, 37],
      [-26, 92, 12, 42],
      [32, 122, 5, 35],
    ])
    animate.push(meadow(world, land, ground))
  }
  const train = id === 4 ? trestle(world, land) : null
  if (id === 5) {
    animate.push(eddy(world, land, cliffs, r))
    for (let i = 0; i < 22; i++) {
      const x = -30 + (i % 2 ? 1 : -1) * (41 + r() * 12),
        n = 445 + r() * 96,
        y = ground(x, n)
      forest.pine(x, y - 0.2, n, 19, 1)
    }
  }
  if ([7, 10, 11, 13, 15].includes(id)) {
    // Extend the lake below the mesh so the frame never ends at a square edge.
    lake(world, clock, id === 7)
  }
  if (id === 7) {
    for (let i = 0; i < 30; i++) {
      const n = 222 + 4 * i,
        x = -48 - 9 * Math.sin(n * 0.036)
      cliffs.rock('#374357', x, ground(x, n), n, 5, 8 + r() * 8, 6)
    }
    cascade(world, cliffs, forest, clock, -87, 564, 87, 11, 18)
  }
  if (id === 8 || id === 17) {
    const still = id === 17
    animate.push(still ? loon(world) : boathouse(world, land))
    mirror = reflection(world, clock, still)
    if (still) {
      lodge(land, -122, 0, 476)
      // The lodge and tram house share a tree-lined granite point.
      cliffs.rock('#796c72', -154, 0, 406, 23, 35, 27)
      for (let i = 0; i < 77; i++) {
        const x = -181 + 70 * r(),
          n = 353 + 129 * r()
        const d = Math.hypot((x + 154) / 45, (n - 406) / 76)
        const h = Math.max(2, (1 - d) * 33 + 7 * r())
        cliffs.rock('#766f72', x, 0, n, 6 + 8 * r(), h, 8 + 11 * r(), 0.06)
        if (d > 0.36)
          for (let k = 0; k < 3; k++)
            forest.pine(x + 6 * r() - 3, h - 2.2, n + 6 * r() - 3, 7 + 10 * r(), (i + k) % 4)
      }
      station(land, -154, 34, 406)
    }
  }
  if (id === 10) {
    station(land, -19, ground(-19, -24), -24)
    animate.push(tram(world, land, [-119, 26, -75], [-17, 57, -24]))
    cascade(world, cliffs, forest, clock, -124, -62, 36, 10, 0, -1)
  }
  if (id === 11) {
    for (let i = 0; i < 42; i++) {
      const a = i * 0.43,
        radius = 19 - i * 0.27
      cliffs.rock(
        i % 2 ? '#637993' : '#869197',
        -61 + radius * Math.cos(a),
        i * 1.98,
        96 + radius * Math.sin(a),
        8,
        12,
        8,
        0.15,
      )
    }
    cliffs.rock('#637588', -61, 29, 96, 19, 63, 18, -0.08)
    cliffs.rock('#73818e', -74, 9, 87, 12, 45, 21, 0.04)
    cliffs.rock('#576a75', -102, 7, 99, 12, 38, 14)
    cliffs.rock('#8e9aa3', -87, 37, 99, 22, 8, 12, -0.17)
    for (let i = 0; i < 55; i++) {
      const x = r() * 205 - 110,
        n = 194 + 56 * r()
      cliffs.rock('#667684', x, ground(x, n) - 2, n, 5, 6 + r() * 10, 7)
    }
  }
  if (id === 12) {
    cliffs.icefield()
    for (const n of [412, 449, 479])
      cascade(world, cliffs, forest, clock, -68 + 6 * Math.sin(0.057 * n), n, 3, 0.98, plan.level(0, n))
    flowers(
      world,
      r,
      ground,
      uniforms,
      [
        [-51, 296, 13, 39],
        [48, 318, 8, 34],
      ],
      true,
    )
  }
  if (id === 14) {
    for (let j = 0; j < 6; j++) haze(world, clock, 186, 14 + j * 3, 240 + j * 23, 390, 565, 0.9)
  }
  if (id === 15) animate.push(eagle(world))
  if (id === 16) {
    animate.push(switchbacks(world, land, ground))
    cliffs.rock('#798899', -28, ground(-28, 187) - 5, 187, 14, 11, 17)
  }
  if (id === 13) {
    overlook(world, land, forest)
    animate.push(tram(world, land, [-112, 32, 86], [104, 77, 48]))
  }
  if (id === 6) {
    for (let i = 0; i <= 34; i++) land.box(timber, i - 10, 8.8, 220, 1, 0.46, 3.1)
    for (const n of [218.5, 221.5]) {
      land.box(timber, 7, 10, n, 35, 0.18, 0.18)
      for (let i = -9; i <= 24; i += 4) land.box(timber, i, 5, n, 0.32, 10, 0.32)
    }
    for (let i = 0; i < 20; i++) cliffs.rock('#536375', 72 + r() * 12, 0, 180 + r() * 60, 2, 1 + r() * 2, 3)
  }
  if (id === 9) {
    cascade(world, cliffs, forest, clock, 47, 208, 75, 16)
    station(land, -17, ground(-17, 197), 197)
    animate.push(tram(world, land, [-18, 22, 198], [-117, 92, 267]))
  }
  if ([8, 9, 12, 17].includes(id)) waterline(cliffs, plan)
  cliffs.finish()
  forest.finish()
  land.finish().castShadow = true
  let start
  return {
    dispose() {
      mirror?.dispose()
    },
    update(time, wind, camera, position, finish, flyover, trainMs) {
      start ??= time
      sky.position.copy(camera.position)
      ball.value.copy(position)
      uniforms.breeze.value.set(Math.sin(wind.heading), -Math.cos(wind.heading)).multiplyScalar(wind.mph / 15)
      clock.value = time - start
      if (train) train(flyover == null ? (trainMs ?? clock.value * 1000) : flyoverTrainMs(flyover))
      for (const move of animate) move(flyover == null ? clock.value : flyover * 7, finish)
    },
  }
}

// Broken ledges and small erratics on the wet side of the surveyed banks.
// Keep these below the playing surface and clear of the landing area.
function waterline(cliffs, plan) {
  const r = random(41 + plan.number)
  const [x0, x1, n0, n1] = {
    8: [32, 88, 74, 187],
    9: [-40, 63, 98, 174],
    12: [-82, -48, 388, 530],
    17: [-78, 14, 322, 427],
  }[plan.number]
  for (let i = 0; i < 1900; i++) {
    const x = x0 + (x1 - x0) * r(),
      n = n0 + (n1 - n0) * r()
    const margin = plan.margin(x, n)
    if (margin > -0.12 || margin < -2.2) continue
    const size = 0.28 + 1.18 * r() ** 2
    cliffs.rock('#747b79', x, plan.level?.(x, n) ?? 0, n, size, size * (0.47 + 0.44 * r()), size * 1.3, 0.17)
  }
}

function lodge(land, x, y, n) {
  for (const wing of [-1, 0, 1]) {
    const cx = x + wing * 14,
      depth = n + 5 * Math.abs(wing)
    land.box(timber, cx, y + 2, depth, 14, 13, 13)
    for (const s of [-1, 1]) {
      land.box('#bc592e', cx + s * 3.9, y + 10, depth, 9.6, 0.72, 17, -s * 0.48)
      land.box('#793e25', cx + s * 4, y + 9.6, depth, 9.5, 0.38, 17, -s * 0.48)
    }
    for (let i = -1; i <= 1; i++) {
      land.box(iron, cx + i * 4, y + 5, depth - 6.6, 3, 5, 0.27)
      for (const t of [-1, 1]) land.box('#ffca63', cx + i * 4 + t * 0.68, y + 5, depth - 6.8, 1.15, 4.4, 0.18)
      land.box(timber, cx + i * 5, y + 1, depth - 10, 0.48, 7, 0.48)
    }
    land.box('#8e4025', cx, y + 4.33, depth - 9, 15, 0.52, 6)
    land.box('#aa7042', cx, y + 0.5, depth - 9, 15, 1, 6)
    land.box('#626067', cx + 5, y + 10, depth, 1.8, 5, 2)
  }
}
function haze(world, clock, x, y, n, width, depth, opacity) {
  const sheet = addMesh(
    world,
    new T.PlaneGeometry(width, depth),
    new T.ShaderMaterial({
      uniforms: { clock, opacity: { value: opacity } },
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:
        grain +
        `varying vec2 v;uniform float clock,opacity;
      void main(){
        vec2 uv=v*vec2(8.,4.)+vec2(.06*clock,0.);
        float layer=.52*noise(uv)+.32*noise(uv*2.)+.16*noise(uv*6.);
        gl_FragColor=vec4(.89,.95,.98,opacity*layer*(1.-smoothstep(.13,.5,length(v-.5))));
      }`,
    }),
    x,
    y,
    -n,
  )
  sheet.rotation.x = -Math.PI / 2
}
// Collect the blooms in irregular drifts. Two rooted faces per plant keep
// the flowers visible from both the low camera and the overhead pass.
function flowers(world, r, ground, uniforms, patches, heather = false) {
  const pos = [],
    colors = [],
    faces = [],
    uv = []
  for (const [x, n, w, d] of patches) {
    for (let i = 0; i < 570; i++) {
      const offset = (r() - 0.5) * d
      const u =
        x + w * (r() - 0.5) * (0.68 + 0.4 * Math.cos(offset * 0.41)) + 0.19 * w * Math.sin(offset * 0.37)
      const v = n + offset
      const y = ground(u, v) - 0.095
      const height = 0.39 + r() * 0.75
      const yaw = r() * TAU
      const species = heather && r() < 0.83 ? 2 : r() + 0.33 * Math.sin(v * 0.6 + u * 0.39) > 0.5 ? 0 : 1
      const light = 0.84 + 0.44 * r()
      for (const angle of [yaw, yaw + Math.PI * 0.5]) {
        const k = pos.length / 3
        for (const top of [0, 1])
          for (const side of [-1, 1]) {
            const dx = side * height * 0.365
            pos.push(u + Math.cos(angle) * dx, y + height * top, -v + Math.sin(angle) * dx)
            const shade = light * (top ? 1.16 : 0.23)
            colors.push(shade, shade, shade * 0.92)
            uv.push((species + 0.5 + side * 0.483) / 3, top)
          }
        faces.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
      }
    }
  }
  const map = sceneTexture('/golf/wildflowers.webp')
  map.colorSpace = T.SRGBColorSpace
  const mat = new T.MeshBasicMaterial({
    map,
    alphaTest: 0.27,
    vertexColors: true,
    side: T.DoubleSide,
    toneMapped: false,
  })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.clock = uniforms.t
    shader.uniforms.breeze = uniforms.breeze
    shader.vertexShader =
      'uniform float clock;uniform vec2 breeze;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wind=.06+.112*sin(clock*2.35+position.z*.77+position.x*.39);
        transformed.xz+=breeze*wind*uv.y;`,
      )
  }
  addMesh(world, geometry(pos, faces, colors, uv), mat)
}
function meadow(world, land, ground) {
  for (let x = -43; x <= 40; x += 4) {
    const y = ground(x, 188),
      next = ground(x + 4, 188)
    land.box(timber, x, y + 0.7, 188, 0.24, 2.3, 0.28)
    for (const t of [0.6, 1.36]) land.beam('#ab7640', [x, y + t, 188], [x + 4, next + t, 188], 0.19)
  }
  const heads = []
  for (const x of [-21, -13]) {
    const n = x === -21 ? 193 : 198,
      y = ground(x, n)
    land.rock('#b88449', x, y + 1.6, n, 1.7, 0.83, 0.68)
    for (const s of [-1, 1])
      for (const t of [-1, 1])
        land.beam(timber, [x + 1.03 * s, y + 1.5, n + t * 0.34], [x + 1.18 * s, y - 0.12, n + t * 0.4], 0.22)
    const face = model(world)
    face.beam(timber, [0, 0, 0], [1.18, -0.65, 0], 0.68)
    face.rock('#492617', 1.45, -0.8, 0, 0.67, 0.51, 0.42, 0.5)
    for (const s of [-1, 1]) {
      face.beam(cream, [1.3, -0.55, 0], [0.74, 0.52, s * 0.71], 0.09)
      face.beam(cream, [1, -0.01, s * 0.34], [1.25, 0.47, s * 0.52], 0.08)
    }
    const head = face.finish()
    head.position.set(x + 1.05, y + 1.72, -n)
    heads.push(head)
  }
  return (time) => heads.forEach((head, i) => (head.rotation.z = 0.42 * Math.sin(0.89 * time + 2 * i) - 0.1))
}
function trestle(world, land) {
  const wood = '#885433',
    n = -track.z,
    height = track.rail
  for (const { color, center, half } of bridgeParts())
    land.box(color, center.x, center.y, -center.z, half.x * 2, half.y * 2, half.z * 2)
  const [left, right] = track.opening
  for (let x = track.west + track.bay / 2; x < track.east; x += track.bay) {
    for (const side of [-1, 1]) {
      const z = n + 2 * side
      if (x <= left || x >= right) {
        const edge = x === left ? -1 : x === right ? 1 : 0
        land.box('#ac6e43', x + edge * 3, 17, z, edge ? 6 : 12, 0.47, 0.38)
        for (const s of [-1, 1]) {
          land.beam('#7e492b', [x, 24, z], [x + s * 6, 9, z], 0.55)
          land.beam(wood, [x, 17, z], [x + s * 6, 0, z + side * 1.2], 0.52)
        }
      }
      land.box('#b47740', x, 24.13, z + side * .44, 12, .26, .17)
    }
    for (let i = 0; i < 11; i++) land.box('#906449', x - 5.5 + i * 1.09, 26.34, n, 0.5, 0.08, 5.2)
  }
  for (const side of [-1, 1]) {
    // Clad the river span with panels above the clear opening.
    const z = n + 2.44 * side
    for (let x = left; x < right; x += 4) {
      land.beam('#b97641', [x, 24.18, z], [x + 2, 25.64, z], .17)
      land.beam('#b97641', [x + 2, 25.64, z], [x + 4, 24.18, z], .17)
    }
    const x = side < 0 ? track.west + 0.25 : track.east - 0.25
    land.box(iron, x, 26.87, n, 0.48, 1.1, 4.8)
    land.box('#ffd084', x, 27.25, n, 0.52, 0.14, 4.82)
  }
  const cars = model(world)
  const wheel = new T.CylinderGeometry(0.48, 0.48, 0.3, 12)
  const turn = new T.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2)
  for (let i = 0; i < track.count; i++) {
    const x = track.spacing * i,
      cab = i === 0 || i === track.count - 1
    const paint = cab ? '#db321c' : i === 2 ? '#166765' : '#bd7720'
    for (const [part, { y, width, height, depth }] of Object.entries(coach))
      cars.box(part === 'body' ? paint : part === 'roof' ? '#405561' : iron, x, y, 0, width, height, depth)
    if (i) cars.box(iron, x - track.spacing / 2, 1, 0, 1.2, 0.24, 0.48)
    for (const s of [-1, 1]) {
      const face = 2.07 * s
      cars.box(cream, x, 2.09, face, 11.96, 0.23, 0.076)
      cars.box('#f0af4a', x, 4.54, face, 12, 0.13, 0.076)
      for (let j = -3; j <= 3; j++) {
        const u = x + 1.61 * j
        cars.box(iron, u, 3.37, face, 1.36, 1.53, 0.08)
        cars.box('#638e9d', u, 3.46, face + s * 0.05, 1.19, 1.14, 0.05)
        cars.box('#accbd1', u, 3.86, face + s * 0.08, 1.18, 0.14, 0.025)
      }
      for (const dx of [-4.5, -3.15, 3.15, 4.5]) {
        cars.solid('#1d262c', x + dx, 0.48, 1.47 * s, 1, 1, 1, wheel, turn)
        cars.solid('#7b7e78', x + dx, 0.48, 1.64 * s, 0.53, 0.35, 0.53, wheel, turn)
      }
      if (cab) {
        const end = x + (i === 0 ? -6 : 6)
        cars.box(glass, end, 3.4, s * 0.9, 0.045, 1.5, 1.62)
        cars.box('#fffbd3', end, 1.98, s * 1.39, 0.13, 0.37, 0.48)
      }
    }
  }
  const train = cars.finish()
  return (ms) => train.position.set(trainAt(ms).x, height, track.z)
}
function eddy(world, land, cliffs, r) {
  cliffs.rock('#667083', 56, 0, 204, 6, 5.5, 6)
  for (let i = 0; i < 14; i++) {
    const x = 55 + 6 * r(),
      n = 199 + 10 * r()
    const size = 1 + 1.6 * r()
    cliffs.rock('#82919a', x, 0, n, size, size * 0.8, size)
  }
  for (let i = 0; i < 14; i++) {
    const x = 63 + 6 * r(),
      n = 197 + 10 * r(),
      dy = 0.15 + i * 0.059
    const a = [x - 6, dy + 0.46 * r(), n],
      b = [x + 4 + 3 * r(), r() * 0.37, n + 14 * r() - 8]
    land.log(['#976846', '#bb9564', '#784224', '#845d37'][i % 4], a, b, 0.41 + 0.31 * r())
    for (let j = 0; j < 3; j++) {
      const v = 0.2 + r() * 0.6
      const [x, h, z] = a.map((u, k) => u + (b[k] - u) * v)
      land.log('#825533', [x, h, z], [x + 0.5 + r(), h + 0.54 * r(), z + (r() - 0.5) * 2], 0.135)
    }
  }
  const foam = model(world)
  for (let i = 0; i < 125; i++) {
    const a = TAU * r(),
      d = 2 + r() * 3
    foam.rock('#d7fffe', d * Math.cos(a), 0, d * Math.sin(a), 0.056, 0.036, 0.09 + 0.13 * r())
  }
  const swirl = foam.finish()
  swirl.position.set(59, 0.23, -192)
  return (time) => (swirl.rotation.y = time * 0.87)
}
// Loft the hull around a curved keel. The bow rises above the waterline,
// and the inside of the boat has a contrasting gunwale and three thwarts.
function canoeHull(m, x, paint) {
  const stations = 24
  const width = (t) => 0.96 * (1 - t * t) + 0.026
  for (const side of [-1, 1]) {
    const frames = [
      [0, -0.22],
      [0.74, -0.02],
      [1, 0.49],
      [1, 0.64],
      [0.91, 0.64],
      [0.88, 0.31],
      [0, 0.095],
    ]
    for (let j = 1; j < frames.length; j++) {
      const pos = [],
        faces = []
      for (let i = 0; i <= stations; i++) {
        const t = (2 * i) / stations - 1
        for (const [beam, h] of [frames[j - 1], frames[j]]) {
          pos.push(side * width(t) * beam, h + 0.45 * t ** 4, 5.23 * t)
        }
        const k = i * 2
        if (i) faces.push(k - 2, k - 1, k, k - 1, k + 1, k)
      }
      const color = [null, '#48271c', paint, paint, '#f8bf72', '#99522c', '#6e381d'][j]
      m.solid(color, x, 0, 97, 1, 1, 1, geometry(pos, faces))
    }
  }
  for (const dz of [-2.84, 0, 2.84]) {
    m.box('#d09454', x, 0.59, 97 + dz, 1.81 * width(dz / 5.23), 0.08, dz === 0 ? 0.18 : 0.58)
  }
  m.beam('#ae6534', [x - 0.28, 0.72, 94], [x + 0.49, 0.68, 99.6], 0.099)
  m.box('#d3a668', x + 0.54, 0.69, 99.8, 0.36, 0.11, 1.19, 0, -0.14)
}

function boathouse(world, land) {
  for (const x of [53, 65]) for (const n of [89, 101]) land.box(timber, x, 3, n, 0.55, 11, 0.56)
  for (const s of [-1, 1]) land.box('#1b8163', 59 + s * 3.6, 9, 95, 8.4, 0.49, 16, -s * 0.37)
  land.box(timber, 59, 7, 88, 13, 0.85, 0.58)
  land.box(timber, 52, 0.8, 94, 4, 0.7, 30)
  for (let i = 0; i < 9; i++)
    land.box([cream, red, '#dcae32'][i % 3], 53 + i * 1.45, 6.1, 88, 0.83, 1.1, 0.14, 0.18)
  const canoe = model(world)
  canoeHull(land, 56, '#b84321')
  canoeHull(land, 60, '#125f64')
  canoeHull(canoe, 64, '#da5424')
  const boat = canoe.finish()
  boat.geometry.translate(-64, 0, 97)
  return (t) => {
    boat.position.set(64 + 0.3 * Math.cos(t), 0.15 * Math.sin(t * 1.6), -97)
    boat.rotation.z = 0.1 * Math.cos(t * 1.6)
  }
}
function eagle(world) {
  const bird = model(world)
  bird.rock('#69351d', 0, 0, 0, 0.56, 0.44, 1.2)
  bird.rock('#d79e47', 0, 0.1, 0.91, 0.42, 0.39, 0.59)
  for (const s of [-1, 1]) {
    bird.box('#59351e', s * 1.34, 0.32, 0, 2.72, 0.21, 1.26, s * 0.22)
    for (let i = 0; i < 6; i++)
      bird.box('#372820', s * (2.73 + i * 0.19), 0.61, -0.27, 0.23, 0.17, 1.6 - i * 0.1, 0, -s * 0.36)
  }
  const mesh = bird.finish()
  return (t) => {
    const a = t * 0.53 - 0.31
    mesh.position.set(18 * Math.sin(a), 54 + 9 * Math.cos(2 * a), -147 + 61 * Math.cos(a))
    mesh.rotation.set(0.13, -0.7 * Math.cos(a), 0.74 * Math.sin(a))
  }
}
function switchbacks(world, land, ground) {
  const path = (t) => [91 + 35 * Math.sin(t), 69 + 18 * t]
  let last
  for (let i = 0; i <= 180; i++) {
    const [x, n] = path(i * 0.08)
    const point = [x, ground(x, n) - 0.63, n]
    if (last) land.beam('#c39968', last, point, 2.36)
    last = point
  }
  const truck = model(world)
  truck.box(red, 0, 1, 0, 3, 1.4, 5.7)
  truck.box(glass, 0, 2.3, 1.27, 2.9, 1.4, 2.5)
  truck.box(red, 0, 3, 1.27, 3, 0.24, 2.8)
  for (const s of [-1, 1])
    for (const t of [-1, 1]) truck.rock(iron, 1.4 * s, 0.61, 1.98 * t, 0.43, 0.69, 0.69)
  const mesh = truck.finish()
  return (time) => {
    const t = (time * 0.69 + 1.7) % 14,
      [x, n] = path(t)
    mesh.position.set(x, ground(x, n) + 0.43, -n)
    mesh.rotation.y = -Math.atan2(35 * Math.cos(t), 18)
  }
}
function loon(world) {
  const bird = model(world)
  const plumage = new T.SphereGeometry(1, 16, 10)
  const feather = (c, x, y, n, w, h, d) => bird.solid(c, x, y, n, w, h, d, plumage)
  feather('#eff0d8', 0, 0.03, 0, 0.57, 0.32, 1.22)
  feather('#112631', 0, 0.2, -0.16, 0.54, 0.36, 1.19)
  feather('#123137', 0, 0.48, 0.79, 0.279, 0.52, 0.32)
  feather('#f2efdf', 0, 0.63, 0.79, 0.288, 0.088, 0.31)
  feather('#142530', 0, 0.94, 0.88, 0.29, 0.33, 0.395)
  for (const side of [-1, 1]) {
    feather('#f2351e', 0.27 * side, 0.995, 0.97, 0.04, 0.044, 0.05)
    for (let j = 0; j < 9; j++) {
      const u = (j - 4) / 5
      feather('#ebefd7', side * (0.42 - 0.19 * u * u), 0.42, -0.2 + u, 0.061, 0.032, 0.066)
    }
  }
  bird.solid(
    '#132733',
    0,
    0.93,
    1.45,
    0.096,
    0.73,
    0.084,
    cone,
    new T.Quaternion().setFromAxisAngle(V(1, 0, 0), -Math.PI / 2),
  )
  const mesh = bird.finish()
  return (time) => {
    const t = time % 9
    mesh.position.set(
      -63,
      0.026 * Math.sin(t * 2.6) -
        2.1 * T.MathUtils.smoothstep(t, 1.35, 2.46) +
        2.1 * T.MathUtils.smoothstep(t, 7, 8.6),
      -92,
    )
    mesh.rotation.order = 'YXZ'
    mesh.rotation.y = 1.29 + 0.19 * Math.sin(t * 0.7)
    mesh.rotation.x = -0.86 * Math.sin(Math.PI * T.MathUtils.smoothstep(t, 1.3, 2.6))
  }
}

// A small planar render only on the two still-water holes. The mirror
// sits below the cutout in the terrain and owns its render target.
function reflection(world, clock, still) {
  const mirror = new Reflector(new T.PlaneGeometry(460, 720), {
    textureWidth: 384,
    textureHeight: 224,
    multisample: 0,
    shader: {
      uniforms: Reflector.ReflectorShader.uniforms,
      vertexShader: `uniform mat4 textureMatrix;varying vec4 uvp;varying vec2 q;
        void main(){
          uvp=textureMatrix*vec4(position,1.);
          q=(modelMatrix*vec4(position,1.)).xz;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader:
        grain +
        `
        varying vec4 uvp;varying vec2 q;uniform sampler2D tDiffuse;uniform float clock;
        void main(){
          float radius=length(q-vec2(${still ? '-63.,-92.' : '64.,-97.'}));
          float wave=noise(q*vec2(.36,3.7)+vec2(.12,.54)*clock)-.5;
          float ring=sin(radius*4.-clock*6.)*exp(-.16*radius);
          ${still ? 'ring*=smoothstep(1.4,2.4,mod(clock,9.))*(1.-smoothstep(3.,8.,mod(clock,9.)));' : ''}
          vec2 uv=uvp.xy/uvp.w+vec2(.002,.009)*(wave+ring);
          vec3 c=texture2D(tDiffuse,uv).rgb;
          gl_FragColor=vec4(mix(c,vec3(.045,.53,.61),.32)+.08*wave+.13*ring,1.);
        }`,
    },
  })
  mirror.material.uniforms.clock = clock
  mirror.rotation.x = -Math.PI / 2
  mirror.position.set(-17, -0.045, -244)
  world.add(mirror)
  return mirror
}
