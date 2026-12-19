import { Reflector } from 'three/addons/objects/Reflector.js'
import * as T from 'three'
import { V, geometry, TAU, random, addMesh } from './geometry.js'
import { grain } from './cove-water.js'
import { buildLand } from './cove-land.js'
import { spruceGrove, fescue } from './cove-plants.js'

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
  function pine(x, y, n, h, c) {
    for (let i = 0; i < 4; i++) {
      const width = h * (0.198 - i * 0.034)
      solid(c, x, y + h * (0.26 + i * 0.184), n, width, h * 0.47, width, cone)
    }
  }
  function finish() {
    return addMesh(parent, geometry(pos, faces, colors), material)
  }
  return { box, beam, rock, pine, solid, finish }
}
const cube = new T.BoxGeometry(),
  stone = new T.DodecahedronGeometry(1),
  cone = new T.ConeGeometry(1, 1, 6)
const timber = '#663f2b',
  iron = '#203948',
  cream = '#ffe8b7',
  red = '#f32c15',
  glass = '#215366'

function skyline(world, plan, clock) {
  const [blue, horizon, snow, bearing] = plan.light
  const clouds = new T.TextureLoader().load('/golf/squall.webp')
  clouds.wrapS = T.MirroredRepeatWrapping
  clouds.colorSpace = T.SRGBColorSpace
  const sky = addMesh(
    world,
    new T.SphereGeometry(2500, 48, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        clouds: { value: clouds },
        blue: { value: new T.Color(blue) },
        hazeTint: { value: new T.Color(horizon) },
        clock,
      },
      vertexShader: `varying vec3 v; void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:
        grain +
        `
      varying vec3 v;uniform sampler2D clouds; uniform vec3 blue,hazeTint; uniform float clock;
      void main(){
        vec3 p=normalize(v);
        vec2 uv=p.xz/max(.08,p.y)*1.55+vec2(clock*.006,0.);
        float puff=noise(uv)+.38*noise(uv*3.)+.14*noise(uv*9.);
        vec3 sky=mix(hazeTint,blue,smoothstep(.03,.44,p.y));
        vec3 vapor=texture2D(clouds,vec2(2.4+atan(p.x,-p.z)*.57,clamp(p.y*1.55-.05,.01,.99))).rgb;
        vec3 light=mix(sky,hazeTint,.44*smoothstep(.78,1.14,puff));
        gl_FragColor=vec4(mix(light,vapor*hazeTint,.51),1.);
        #include <colorspace_fragment>
      }`,
    }),
  )
  sky.material.map = clouds
  sky.renderOrder = -2
  // Faceted ridgelines wrap the camera. The two summit teeth share the
  // same snowline across the valley, while the approach bearing changes.
  const r = random(711)
  const pos = [],
    faces = [],
    colors = []
  for (let j = 0; j < (plan.number === 13 ? 2 : 3); j++) {
    for (let i = 0; i <= 512; i++) {
      const a = (i / 512) * TAU,
        t = a - bearing
      const tooth = Math.max(0, 1 - Math.abs(Math.abs(Math.sin(t / 2) * 2) - 0.083) * 6)
      const high =
        j === 0
          ? 122 + 118 * tooth + 37 * Math.cos(4 * t) + 35 * Math.sin(14 * t)
          : j === 1
            ? 81 + 38 * Math.sin(t * 6 - 1.5) + 23 * Math.cos(t * 16)
            : 39 - 24 * Math.cos(t * 7) + 14 * Math.sin(19 * t)
      const top = high + r() * 10 + 5 * Math.sin(t * 87) + 4 * Math.sin(t * 101)
      const shade = 0.48 + 0.29 * Math.sin(23 * a) + 0.18 * r()
      for (let k = 0; k <= 5; k++) {
        const rad = 1050 - j * 215 - (5 - k) * (75 - j * 10) + r() * 42
        const y = k === 0 ? -120 : k === 4 ? top * (0.72 + 0.2 * r()) : (top * k) / 5
        const id = pos.length / 3
        pos.push(rad * Math.sin(a), y, -rad * Math.cos(a) - plan.pin[1] * 0.5)
        const c = new T.Color(['#52658a', '#375574', '#174450'][j]).lerp(
          new T.Color(['#b4c6d4', '#72949f', '#447769'][j]),
          shade * (k > 1 ? 1 : 0.32),
        )
        if (j === 0 && y > 136 + 26 * Math.sin(a * 31) + r() * 27)
          c.lerp(new T.Color(snow), 0.56 + 0.44 * r())
        colors.push(c.r, c.g, c.b)
        if (i && k) faces.push(id - 7, id - 6, id, id - 7, id, id - 1)
      }
    }
  }
  const peaks = geometry(pos, faces, colors).toNonIndexed()
  peaks.computeVertexNormals()
  const { color, normal } = peaks.attributes
  for (let i = 0; i < color.count; i++) {
    const brightness = 0.76 + 0.5 * Math.abs(normal.getX(i) * 0.83 + normal.getY(i) * 0.5)
    color.setXYZ(i, color.getX(i) * brightness, color.getY(i) * brightness, color.getZ(i) * brightness)
  }
  addMesh(
    world,
    peaks,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false, toneMapped: false }),
  )
  return sky
}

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

function cascade(world, land, clock, x, n, h, width, base = 0, direction = 1) {
  if (direction === -1) {
    const reverse = new T.Group()
    reverse.position.z = -2 * n
    reverse.scale.z = -1
    world.add(reverse)
    const cliffs = model(reverse)
    cascade(reverse, cliffs, clock, x, n, h, width, base)
    cliffs.finish()
    return
  }
  const r = random(98)
  for (let i = width < 2 ? -1 : -9; i <= (width < 2 ? 1 : 9); i++) {
    const taper = 1 - 0.65 * Math.pow(Math.abs(i) / 9, 1.42)
    const w = width * (0.55 + r() * 0.52),
      y = h * (0.89 + r() * 0.35) * taper
    if (width >= 2)
      for (let j = 0; j < 9; j++) {
        const dy = ((j + 0.4) / 9) * y
        const radius = width * (0.63 + r() * 0.39)
        if (Math.abs(i) > 1)
          land.rock(
            ['#778694', '#637585', '#85909b'][j % 3],
            x + i * width * 0.72,
            base + dy,
            n + width * 0.82 + r() * 3,
            radius,
            y * 0.138,
            width * 0.72,
            0.15,
          )
      }
    land.rock(
      i % 2 ? '#81909a' : '#a3aab2',
      x + i * width * 0.72,
      base + y * 0.36,
      n + width * 1.53 + r() * 5,
      w,
      y * 0.71,
      width * 1.23,
      0.13,
    )
  }
  // Join the splitter to the wall and turn the sheet over the sill.
  land.rock('#697680', x, base + h * 0.59, n + width * 0.45, width * 0.48, h * 0.105, width * 1.15, 0.18)
  land.box('#657382', x, base + h * 0.49, n + width * 0.55, width * 1.42, h * 0.99, width * 1.61)
  land.box('#c1f2f6', x, base + h - 0.14, n + width * 0.19, width * 1.11, 0.45, width * 0.87)
  const sheet = new T.ShaderMaterial({
    uniforms: { clock },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:
      grain +
      `varying vec2 v;uniform float clock;
    void main(){
      float w=noise(v*vec2(22.,4.)+vec2(0.,clock*2.6));
      float f=noise(v*vec2(54.,19.)+vec2(0.,clock*7.));
      gl_FragColor=vec4(mix(vec3(.32,.65,.78),vec3(1.),.38+w*.49+f*.33),smoothstep(0.,.19,min(v.x,1.-v.x)+.1*(f-.5))*(.58+.42*w));
    }`,
  })
  for (const side of [-1, 1]) {
    const g = new T.PlaneGeometry(width * 0.85, h, 3, 26),
      p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const fall = 0.5 - p.getY(i) / h
      p.setX(i, p.getX(i) + side * width * (0.14 + 0.38 * T.MathUtils.smoothstep(fall, 0.18, 0.51)))
      p.setZ(i, width * (0.24 + fall * 0.54 + 0.36 * fall * fall))
    }
    addMesh(world, g, sheet, x, base + h * 0.5, -n)
  }
  if (width < 2) return
  const mist = new T.BufferGeometry(),
    points = []
  for (let i = 0; i < 350; i++) points.push((r() - 0.5) * width * 2, r(), r() * 6)
  mist.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  const spray = new T.Points(
    mist,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { clock },
      vertexShader: `uniform float clock;varying float opacity;void main(){
      float t=fract(position.y+clock*.39);
      vec4 p=modelViewMatrix*vec4(position.x+t*7.,t*(4.+position.z),position.z+3.*t,1.);
      gl_PointSize=clamp(1800./max(1.,-p.z),2.,110.);opacity=.26*(1.-t);
      gl_Position=projectionMatrix*p;}`,
      fragmentShader: `varying float opacity;void main(){gl_FragColor=vec4(.91,1.,1.,opacity*(1.-smoothstep(.08,.5,distance(gl_PointCoord,vec2(.5)))));}`,
    }),
  )
  spray.position.set(x, base + 1, -n + width * 1.08)
  world.add(spray)
}

function station(land, x, y, n) {
  land.box(timber, x, y + 2, n, 16, 9, 11)
  for (const s of [-1, 1]) land.box('#417978', x + s * 4.4, y + 8, n, 10, 0.8, 13, -s * 0.37)
  for (let i = -2; i <= 2; i++) land.box(cream, x + 3 * i, y + 4, n - 5.55, 2, 2, 0.22)
}

function overlook(land) {
  // A miniature front nine on the far side of Glacier Lake.
  land.box('#209bac', 0, -4, 570, 1100, 7, 700)
  for (const [x, n, yaw] of [
    [-191, 440, 0.4],
    [-163, 502, 0.6],
    [-100, 544, 0.1],
    [-32, 570, -0.4],
    [41, 565, -0.2],
    [113, 538, 0.3],
    [178, 515, -0.8],
    [206, 456, 0.6],
    [236, 394, 0.4],
  ]) {
    land.rock('#377451', x, -4, n, 78, 12, 62)
    for (let j = 0; j < 10; j++) land.pine(x + 23 * Math.cos(j), 4, n + 32 * Math.sin(j), 7 + j, '#235749')
    land.box('#79ad4b', x, 8, n, 14, 0.6, 66, 0, yaw)
    land.rock('#b8d762', x + 24 * Math.sin(yaw), 8, n + 24 * Math.cos(yaw), 12, 1.4, 9)
    land.rock('#ffdc88', x - 10, 7, n + 16, 5, 1.25, 4)
  }
  station(land, -184, 6, 469)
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
  buildLand(world, hole, terrain, grass, clock)
  const uniforms = { ball, t: clock, breeze: { value: new T.Vector2() } }
  spruceGrove(world, terrain, hole, uniforms)
  fescue(world, terrain, hole, uniforms)
  const ground = (x, n) => height(x, -n)
  // Distant trees are batched, shorter and outside the lines of play.
  for (let i = 0; i < 1570; i++) {
    const n = r() * (plan.pin[1] + 127) - 23,
      x = (r() - 0.5) * 385
    const row = plan.at(n)
    if (
      Math.abs(x - row.x) < row.w + 23 ||
      plan.apronRadius(x, -n) < 2 ||
      plan.margin?.(x, n) < 4 ||
      ground(x, n) < 1 ||
      plan.clear?.(x, n)
    )
      continue
    if (id === 13 && (n > 252 || Math.abs(x) < 53)) continue
    const h = id === 12 ? 3 + r() * 6 : 6 + r() * 15
    land.pine(
      x,
      ground(x, n) - 1,
      n,
      h,
      id >= 16 && r() < 0.51 ? '#ce7820' : r() < 0.4 ? '#225846' : '#387662',
    )
  }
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
      land.rock('#667a87', x, y, n, h, h, h * 0.82)
      land.rock('#f8f6de', x, y + h * 0.3, n, h * 1.02, h * 0.134, h * 0.88, 0.21)
    }
    haze(world, clock, 26, 10, 240, 74, 240, 0.63)
  }
  if (id === 3) {
    flowers(world, r, ground, clock, [
      [15, 36, 7, 39],
      [23, 73, 10, 37],
      [-26, 92, 12, 42],
      [32, 122, 5, 35],
    ])
    animate.push(meadow(world, land, ground))
  }
  if (id === 4) animate.push(trestle(world, land))
  if (id === 5) {
    animate.push(eddy(world, land, r))
    for (let i = 0; i < 22; i++) {
      const x = -30 + (i % 2 ? 1 : -1) * (41 + r() * 12),
        n = 445 + r() * 96,
        y = ground(x, n)
      land.box(timber, x, y + 7, n, 0.72, 15, 1)
      land.rock('#719234', x, y + 15, n, 5, 8, 6)
    }
  }
  if ([7, 10, 11, 13, 15].includes(id)) {
    // Extend the lake below the mesh so the frame never ends at a square edge.
    land.box('#248f9b', 0, id === 7 ? 17.4 : -0.8, id === 7 ? 742 : 230, 1520, 1, id === 7 ? 520 : 1400)
  }
  if (id === 7) {
    for (let i = 0; i < 30; i++) {
      const n = 222 + 4 * i,
        x = -48 - 9 * Math.sin(n * 0.036)
      land.rock('#374357', x, ground(x, n), n, 5, 8 + r() * 8, 6)
    }
    cascade(world, land, clock, -87, 564, 87, 11, 18)
  }
  if (id === 8 || id === 17) {
    const still = id === 17
    animate.push(still ? loon(world, land, r) : boathouse(world, land))
    mirror = reflection(world, clock, still)
    if (still) {
      lodge(land, -122, 0, 476)
      for (let i = 0; i < 11; i++)
        land.rock('#655c72', -156 + 24 * Math.sin(i), 0, 406 + 17 * Math.cos(i), 22, 43 + 2 * i, 22)
      station(land, -154, 52, 406)
    }
  }
  if (id === 10) {
    station(land, -19, ground(-19, -24), -24)
    animate.push(tram(world, land, [-119, 26, -75], [-17, 57, -24]))
    cascade(world, land, clock, -124, -62, 36, 10, 0, -1)
    land.box('#228fa7', -92, 0, -174, 296, 1, 199)
  }
  if (id === 11) {
    for (let i = 0; i < 42; i++) {
      const a = i * 0.43,
        radius = 19 - i * 0.27
      land.rock(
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
    land.rock('#637588', -61, 29, 96, 19, 63, 18, -0.08)
    land.rock('#73818e', -74, 9, 87, 12, 45, 21, 0.04)
    land.rock('#576a75', -102, 7, 99, 12, 38, 14)
    land.rock('#8e9aa3', -87, 37, 99, 22, 8, 12, -0.17)
    for (let i = 0; i < 55; i++) {
      const x = r() * 205 - 110,
        n = 194 + 56 * r()
      land.rock('#667684', x, ground(x, n) - 2, n, 5, 6 + r() * 10, 7)
    }
  }
  if (id === 12) {
    for (let i = 0; i < 32; i++) {
      const x = -116 + 6 * i,
        n = 543 + 8 * Math.cos(i)
      land.rock('#738699', x, ground(x, n), n, 17, 19, 22)
      land.rock('#f9ffff', x, ground(x, n) + 12, n, 18, 10, 26)
    }
    for (const n of [412, 449, 479])
      cascade(world, land, clock, -68 + 6 * Math.sin(0.057 * n), n, 3, 0.98, plan.level(0, n))
    flowers(
      world,
      r,
      ground,
      clock,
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
    land.rock('#798899', -28, ground(-28, 187) - 5, 187, 14, 11, 17)
  }
  if (id === 13) {
    overlook(land)
    animate.push(tram(world, land, [-112, 32, 86], [104, 77, 48]))
  }
  if (id === 6) {
    for (let i = 0; i <= 34; i++) land.box(timber, i - 10, 8.8, 220, 1, 0.46, 3.1)
    for (const n of [218.5, 221.5]) {
      land.box(timber, 7, 10, n, 35, 0.18, 0.18)
      for (let i = -9; i <= 24; i += 4) land.box(timber, i, 5, n, 0.32, 10, 0.32)
    }
    for (let i = 0; i < 20; i++) land.rock('#536375', 72 + r() * 12, 0, 180 + r() * 60, 2, 1 + r() * 2, 3)
  }
  if (id === 9) {
    cascade(world, land, clock, 47, 208, 75, 16)
    station(land, -17, ground(-17, 197), 197)
    animate.push(tram(world, land, [-18, 22, 198], [-117, 92, 267]))
  }
  land.finish().castShadow = true
  let start
  return {
    dispose() {
      mirror?.dispose()
    },
    update(time, wind, camera, position, finish, flyover) {
      start ??= time
      sky.position.copy(camera.position)
      ball.value.copy(position)
      uniforms.breeze.value.set(Math.sin(wind.heading), -Math.cos(wind.heading)).multiplyScalar(wind.mph / 15)
      clock.value = time - start
      for (const move of animate) move(flyover == null ? clock.value : flyover * 7, finish)
    },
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
function flowers(world, r, ground, clock, patches, heather = false) {
  const pos = [],
    colors = [],
    faces = []
  for (const [x, n, w, d] of patches) {
    for (let i = 0; i < 490; i++) {
      const u = x + w * (r() - 0.5),
        v = n + d * (r() - 0.5),
        y = ground(u, v) - 0.04,
        h = 0.26 + r() * 0.58
      const gold = r() < 0.43
      const k = pos.length / 3
      pos.push(
        u - 0.07,
        y,
        -v,
        u + 0.09,
        y,
        -v,
        u,
        y + h,
        -v,
        u - 0.13,
        y + 0.61 * h,
        -v,
        u + 0.13,
        y + 0.6 * h,
        -v,
        u,
        y + h * (gold ? 1 : 1.48),
        -v,
      )
      const c = heather ? [0.96, 0.19, 0.32] : gold ? [1, 0.81, 0.08] : [0.75, 0.39, 1]
      colors.push(0.08, 0.25, 0.07, 0.15, 0.4, 0.11, 0.37, 0.51, 0.16, ...c, ...c, ...c)
      faces.push(k, k + 1, k + 2, k + 3, k + 4, k + 5)
    }
  }
  addMesh(
    world,
    geometry(pos, faces, colors),
    new T.ShaderMaterial({
      uniforms: { clock },
      vertexColors: true,
      side: T.DoubleSide,
      vertexShader: `uniform float clock;varying vec3 tint;void main(){
      vec3 p=position; tint=color;
      p.x+=.18*color.r*sin(clock*2.4+p.z*.71+p.x*.39);
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      fragmentShader: `varying vec3 tint;void main(){gl_FragColor=vec4(tint,1.);}`,
    }),
  )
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
  const wood = '#875334'
  for (let x = -224; x <= -44; x += 12) {
    for (const n of [238, 242]) {
      land.box(wood, x, 10, n, 0.9, 32, 1)
      if (x !== -68 && x !== -56)
        for (const s of [-1, 1]) land.beam(wood, [x, 24, n], [x + s * 6, 0, n], 0.65)
      land.box(wood, x, 25, n, 12.1, 1.6, 0.83)
    }
    land.box('#43342b', x, 26, 240, 12.2, 0.64, 6)
  }
  const freight = model(world)
  for (let i = 0; i < 5; i++) {
    const x = i * 13
    freight.box([red, '#cc9628', '#147675', '#af4322'][i % 4], x, 2.84, 0, 12, 4.3, 4.1)
    freight.box(iron, x, 5.08, 0, 12.3, 0.34, 4.36)
    for (const t of [-1, 1]) {
      freight.box(iron, x, 1, 2 * t, 10, 0.78, 0.38)
      for (let j = -4; j <= 4; j += 2)
        freight.box(i ? timber : glass, x + j, 3.6, 2.1 * t, i ? 0.15 : 1.6, 2, 0.18)
    }
  }
  const train = freight.finish()
  return (time) => train.position.set(-211 + ((time * 14 + 68) % 112), 26.4, -240)
}
function eddy(world, land, r) {
  land.rock('#6d7777', 56, 0, 204, 6, 6, 6)
  for (let i = 0; i < 14; i++) {
    const x = 58 + 13 * r(),
      n = 198 + 10 * r()
    land.beam(i % 2 ? '#d2b08b' : '#ebd1a3', [x - 6, 0.43, n], [x + 7, 1.5 + r(), n + 12 * r() - 8], 0.52)
  }
  const foam = model(world)
  for (let i = 0; i < 52; i++) {
    const a = TAU * r(),
      d = 2 + r() * 3
    foam.box('#d7fffe', d * Math.cos(a), 0, d * Math.sin(a), 0.12, 0.08, 0.73, 0, a)
  }
  const swirl = foam.finish()
  swirl.position.set(59, 0.23, -192)
  return (time) => (swirl.rotation.y = time * 0.87)
}
function boathouse(world, land) {
  for (const x of [53, 65]) for (const n of [89, 101]) land.box(timber, x, 3, n, 0.55, 11, 0.56)
  for (const s of [-1, 1]) land.box('#1b8163', 59 + s * 3.6, 9, 95, 8.4, 0.49, 16, -s * 0.37)
  land.box(timber, 59, 7, 88, 13, 0.85, 0.58)
  land.box(timber, 52, 0.8, 94, 4, 0.7, 30)
  for (let i = 0; i < 9; i++)
    land.box([cream, red, '#dcae32'][i % 3], 53 + i * 1.45, 6.1, 88, 0.83, 1.1, 0.14, 0.18)
  const canoe = model(world)
  for (const x of [56, 60, 64]) {
    const m = x === 64 ? canoe : land
    for (let i = -5; i <= 5; i++) {
      const width = 1.12 * (1 - (i / 5.4) ** 2)
      m.box('#cc5623', x, 0.53 + i * i * 0.021, 97 + i, 2 * width, 0.74, 1.07)
      m.box('#582f19', x, 0.91 + i * i * 0.021, 97 + i, width * 1.6, 0.07, 1.02)
    }
  }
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
function loon(world, land, r) {
  for (let i = 0; i < 190; i++) {
    const n = 30 + r() * 79,
      x = -49 - 7 * r() + 6 * Math.sin(-0.035 * n)
    land.beam('#9b793d', [x, 0, n], [x + 0.32, 1.2 + r(), n], 0.09)
  }
  const bird = model(world)
  bird.rock('#132833', 0, 0.23, 0, 0.71, 0.48, 1.15)
  bird.rock('#162427', 0, 0.87, 0.76, 0.39, 0.47, 0.4)
  bird.box(cream, 0, 0.61, 0.77, 0.62, 0.13, 0.54)
  bird.box(iron, 0, 0.86, 1.27, 0.13, 0.12, 0.61)
  const mesh = bird.finish()
  return (time) => {
    const t = time % 9
    mesh.position.set(
      -63,
      0.15 - 2.1 * T.MathUtils.smoothstep(t, 1.35, 2.46) + 2.1 * T.MathUtils.smoothstep(t, 7, 8.6),
      -92,
    )
    mesh.rotation.x = -0.76 * Math.sin(Math.PI * T.MathUtils.smoothstep(t, 1.3, 2.6))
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
