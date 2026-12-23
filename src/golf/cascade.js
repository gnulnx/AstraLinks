import * as T from 'three'
import { addMesh, random, geometry } from './geometry.js'
import { grain } from './cove-water.js'

// Local distance is measured out from the cliff. Midstation looks at the
// opposite bank, so the entire cascade, including its ledges, faces south or north.
export function cascade(world, cliffs, forest, clock, x, n, h, width, base = 0, direction = 1) {
  const r = random(98)
  const large = width > 2
  const north = (d) => n - direction * d * width
  const stone = (u, v, d, w, y, l, tilt = 0) =>
    cliffs.rock('#778591', x + u * width, base + v * h, north(d), w * width, y * h, l * width, tilt)
  stone(0, 0.43, -0.74, 2.1, 0.56, 1.14)
  stone(0, 0.5, 0.34, 0.53, 0.18, 0.54, 0.14)
  stone(-0.08, 0.28, 0.45, 0.36, 0.34, 0.38)
  if (large) {
    stone(0, 0.88, -0.32, 1.24, 0.114, 1.03, 0.012)
    // Interlocking buttresses leave a notch for the headwater. Spruce stands
    // thin out on ledges near the spray and take root on the outer shoulders.
    for (const side of [-1, 1])
      for (let i = 0; i < 14; i++) {
        const u = side * (1.46 + i * 0.54)
        const crest = (0.99 + 0.14 * Math.sin(u * 1.76) + 0.12 * r()) * Math.max(0.13, 1 - (i / 14) ** 1.32)
        const front = 0.044 * i + 0.45 * r() - (side < 0 ? 0.41 * i : 0)
        stone(u, crest * 0.38, front - 1.68, 1.37, crest * 0.62, 1.51, side * 0.08)
        if (i < 8) stone(u, 0.32 * crest, front + 0.11, 0.46, 0.37 * crest, 0.68, side * 0.16)
        for (let j = 0; j < 3; j++) {
          const v = crest * (0.32 + 0.34 * j)
          const d = front + 0.32 * (2 - j)
          stone(u, v * 0.39, d - 0.96, 0.48 + 0.53 * r(), v * 0.62, 0.92, side * 0.07)
          if (Math.abs(u) < 2.35) continue
          for (let k = 0; k < 4; k++) {
            const height = (0.055 + 0.118 * r()) * h
            forest.pine(
              x + (u + 0.49 * (r() - 0.5)) * width,
              base + v * h - height * 0.35,
              north(d - 0.7 - r() * 0.47),
              height,
              k % 3,
            )
          }
        }
      }
    for (let i = 0; i < 49; i++) {
      const u = (i % 2 ? 1 : -1) * (1.35 + r() * 5.6)
      stone(
        u,
        0.012,
        1.03 + r() * 1.34 + Math.min(0, u) * 0.51,
        0.14 + r() * 0.56,
        0.025 + 0.085 * r(),
        0.35 + r() * 0.53,
      )
    }
  }

  // Several strands spill over the rim. Horizontal throw is nearly linear
  // in time, while vertical distance grows with time squared. UVs follow
  // travel time so the foam accelerates down the face.
  const pos = [],
    faces = [],
    uv = [],
    colors = []
  for (const side of [-1, 1])
    for (let strand = 0; strand < 6; strand++) {
      const main = strand === 0
      const offset = main ? 0.27 : 0.12 + 0.42 * r()
      const half = main ? (side === 1 ? 0.22 : 0.4) : 0.034 + 0.085 * r()
      const out = main ? 0.69 : 0.66 + 0.48 * r()
      const phase = r() * 15
      for (let j = 0; j <= 40; j++) {
        const t = j / 40
        const split = T.MathUtils.smoothstep(t, 0.42, 0.78)
        const spread = split * (main ? (side === 1 ? 0.47 : 0.25) : 0.06 + 0.67 * offset)
        for (let i = 0; i <= 6; i++) {
          const u = i / 3 - 1
          const s =
            side * (offset + spread + half * u * (1 + 0.49 * t) + 0.027 * Math.sin(t * 9 + phase)) +
            0.17 * t * t
          const d =
            0.06 + 0.36 * Math.min(t * 6, 1) + t * out + 0.22 * split + 0.03 * Math.sin(phase + u * 4 + t * 5)
          const drop = t * t * 1.02 + 0.009 * u * u
          const k = pos.length / 3
          pos.push(x + s * width, base + h * (1 - drop), -north(d))
          uv.push(i / 6, t)
          colors.push(phase, main ? 1 : 0.54, side)
          if (i && j) faces.push(k - 8, k - 7, k, k - 8, k, k - 1)
        }
      }
    }
  const sheet = new T.ShaderMaterial({
    vertexColors: true,
    uniforms: { clock, speed: { value: large ? 0.27 : 1.35 } },
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: `
      varying vec2 v;varying vec3 strand;
      void main(){
        v=uv;strand=color;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:
      grain +
      `
      varying vec2 v;varying vec3 strand;
      uniform float clock,speed;
      void main(){
        vec2 q=vec2(v.x+strand.x,v.y-clock*speed);
        float plume=noise(q*vec2(13.,27.));
        float foam=noise(q*vec2(47.,94.));
        float flow=noise(q*vec2(32.,9.)+.65*plume);
        float edge=min(v.x,1.-v.x)+.24*(plume-.5)+.11*(foam-.5);
        float alpha=smoothstep(-.04,.19,edge)*(.43+.34*flow+.22*foam)*strand.y;
        float air=.16+.45*flow+.32*foam+.22*plume+.18*v.y;
        gl_FragColor=vec4(mix(vec3(.27,.58,.71),vec3(1.),air),alpha);
      }`,
  })
  const falls = addMesh(world, geometry(pos, faces, colors, uv), sheet)
  falls.renderOrder = 1
  if (!large) return
  mist(world, clock, x, base, -north(1.39), width, 1)
  mist(world, clock, x, base + h * 0.565, -north(0.93), width, 0.41)
}

function mist(world, clock, x, y, z, width, scale) {
  const pos = [],
    r = random(814)
  for (let i = 0; i < 280; i++) pos.push((r() - 0.5) * 2.34, r(), r() - 0.5)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  const spray = new T.Points(
    g,
    new T.ShaderMaterial({
      uniforms: { clock, span: { value: width * scale } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
      uniform float clock,span;
      varying float fade;
      void main(){
        float t=fract(position.y+clock*(.27+.15*position.z));
        vec3 q=vec3(position.x+.56*t, (.92+position.z)*t,position.z*(1.+t*1.8));
        vec4 p=modelViewMatrix*vec4(span*q,1.);
        gl_PointSize=clamp(span*(220.+280.*t)/max(1.,-p.z),2.,155.);
        fade=.31*(1.-t)*(1.-t);
        gl_Position=projectionMatrix*p;
      }`,
      fragmentShader: `
      varying float fade;
      void main(){
        float radius=distance(gl_PointCoord,vec2(.5));
        gl_FragColor=vec4(.89,.97,1.,fade*(1.-smoothstep(.01,.5,radius)));
      }`,
    }),
  )
  spray.position.set(x, y, z)
  spray.renderOrder = 2
  spray.frustumCulled = false
  world.add(spray)
}
