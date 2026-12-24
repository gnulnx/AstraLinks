import { sceneTexture } from './scene-texture.js'
import * as T from 'three'
import { addMesh, geometry, random, TAU } from './geometry.js'
import { grain } from './cove-water.js'

// The opening and closing panoramas share a notch. Turn it to the survey bearing and
// keep the intermediate ridges in world space for parallax on a flyover.
export function skyline(world, plan, clock) {
  const { number, light } = plan
  const evening = number >= 16
  const mist = [2, 4, 7, 9, 14].includes(number)
  const ice = [10, 11, 12, 13].includes(number)
  const view = evening ? 'alpenglow' : mist ? 'morning-pass' : ice ? 'icefield' : 'split-summit'
  const loaded = { value: false }
  const panorama = sceneTexture('/golf/' + view + '.webp', null, () => {
    loaded.value = true
  })
  const material = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: {
      panorama: { value: panorama },
      bearing: { value: { 4: 0.57, 9: 0.44, 11: -0.65, 12: 0.19, 13: -0.23, 14: -0.49 }[number] ?? light[3] },
      elevation: { value: mist ? 0.242 : ice ? 0.292 : 0.355 },
      scale: { value: mist ? 2.8 : ice ? 2.65 : 2.27 },
      air: { value: new T.Color(light[1]).convertLinearToSRGB() },
      warm: { value: T.MathUtils.smoothstep(number, 12, 16) },
      evening: { value: evening },
      clock,
      loaded,
    },
    vertexShader: `
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:
      grain +
      `
      varying vec3 ray;
      uniform sampler2D panorama;
      uniform vec3 air;
      uniform float bearing, warm, clock, elevation, scale;
      uniform bool evening,loaded;
      void main(){
        vec3 p=normalize(ray);
        float a=atan(p.x,-p.z)-bearing;
        // Fold over the side horizons, bending the join through a saddle.
        float u=.5+.22*sin(a)+.18*asin(.999*sin(a))+.035*sin(3.*a);
        float v=elevation+p.y*scale;
        v+=.038*pow(abs(sin(a)),9.)*sin(3.*a+v*3.);
        v+=.085*(1.-smoothstep(-.95,.05,cos(a)));
        vec3 ridge=texture2D(panorama,vec2(u,min(v,.99))).rgb;
        vec3 high=evening?vec3(.115,.14,.32):vec3(.045,.34,.63);
        if(!loaded) ridge=mix(air,high,smoothstep(0.,.39,p.y));
        ridge=mix(ridge,high,smoothstep(.855,1.015,v));
        if(!evening) ridge*=mix(vec3(1.),vec3(1.12,.94,.85),warm);
        // Stratus slipping across the lower rock faces, below the snow.
        vec2 q=p.xz*13.+vec2(clock*.016,0.);
        float cloud=.65*noise(q+vec2(p.y*29.))+.35*noise(q*3.+p.y*78.);
        float fog=smoothstep(.49,.9,cloud)*(1.-smoothstep(.01,.105,abs(p.y-.055)));
        ridge=mix(ridge,air,.15*fog+.07*(1.-smoothstep(0.,.22,p.y)));
        gl_FragColor=vec4(ridge,1.);
      }`,
  })
  material.map = panorama
  const sky = addMesh(world, new T.SphereGeometry(2450, 48, 24), material)
  sky.renderOrder = -2
  foothills(world, plan)
  return sky
}

function foothills(world, plan) {
  const pos = [],
    faces = [],
    colors = []
  const center = plan.pin[1] * 0.5
  const evening = plan.number >= 16
  // The high passes look down beyond the survey. Carry the forest floor
  // under the hole so those views can't look through to the sky dome.
  pos.push(0, -16, -center)
  colors.push(0.018, 0.067, 0.049)
  for (let j = 0; j < 2; j++) {
    const tint = new T.Color((evening ? ['#40425c', '#243541'] : ['#3d5e77', '#214653'])[j])
    const r = random(216 + plan.number * 5 + j)
    const steps = 1024
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * TAU
      const t = a - plan.light[3] + j * 2.3
      const crest = (j ? 30 : 48) + 12 * Math.sin(t * 5) + 7 * Math.cos(t * 14) + 3 * Math.sin(t * 39)
      for (let k = 0; k <= 4; k++) {
        const distance = (j ? 570 : 940) + center * 0.42 + 41 * Math.sin(7 * t) + k * 36
        const y = k ? crest * (k / 4) ** 1.4 + (i === 0 || i === steps ? 2.5 : 5 * r()) : -16
        const index = pos.length / 3
        pos.push(Math.sin(a) * distance, y, -center - Math.cos(a) * distance)
        const l = 0.73 + 0.19 * Math.cos(16 * t + k * 0.26) + 0.32 * r() + k * 0.061
        colors.push(tint.r * l, tint.g * l, tint.b * l)
        if (i && k) faces.push(index - 6, index - 5, index, index - 6, index, index - 1)
        if (j && i && !k) faces.push(0, index - 5, index)
      }
    }
  }
  const mat = new T.MeshBasicMaterial({
    vertexColors: true,
    side: T.DoubleSide,
    fog: false,
    toneMapped: false,
  })
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 point;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\npoint=position;')
    shader.fragmentShader =
      grain +
      'varying vec3 point;\n' +
      shader.fragmentShader.replace(
        '#include <colorspace_fragment>',
        `#include <colorspace_fragment>
      vec2 q=point.xz*.21;
      float canopy=noise(q)+.47*noise(q*2.5);
      gl_FragColor.rgb*=.74+.33*canopy;
      gl_FragColor.rgb+=vec3(.053,.071,.071)*(1.-smoothstep(0.,21.,point.y));`,
      )
  }
  addMesh(world, geometry(pos, faces, colors), mat)
}

// Crossed, rooted crowns keep their depth and shadow when the camera passes
// a tree. Batch by distance along the hole so off-camera stands are culled.
export function alpineForest(world, terrain, hole, uniforms) {
  const { plan, height } = terrain
  const buckets = new Map()
  const r = random(714 + plan.number)
  function pine(x, y, n, h, species, near = false) {
    const key = Math.floor(n / 100)
    if (!buckets.has(key)) buckets.set(key, { pos: [], colors: [], faces: [], uv: [] })
    const { pos, colors, faces, uv } = buckets.get(key)
    const half = h * (0.182 + 0.088 * r())
    const yaw = r() * TAU
    const light = (0.61 + 0.54 * r()) * (species === 3 ? 0.91 : 1)
    const count = near ? 3 : 2
    for (let i = 0; i < count; i++) {
      const a = yaw + (Math.PI * i) / count,
        dx = Math.cos(a) * half,
        dz = Math.sin(a) * half
      const k = pos.length / 3
      for (const top of [0, 1])
        for (const side of [-1, 1]) {
          const shade = light * (top ? 1.32 : 0.54)
          pos.push(x + side * dx, y + top * h, -n + side * dz)
          colors.push(shade, shade * 1.05, shade * 1.12)
          uv.push((species + 0.5 + side * 0.488) / 4, top)
        }
      faces.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
  }
  // The survey's collision trees stay at their exact playing coordinates.
  hole.trees.forEach(({ x, z }, i) => pine(x, height(x, z) - 0.22, -z, 14 + Math.cos(i * 4) * 3, i % 3, true))
  for (let i = 0; i < 2350; i++) {
    const n = r() * (plan.pin[1] + 127) - 23,
      x = (r() - 0.5) * 394
    const row = plan.at(n)
    const beyond = n > plan.pin[1] + 42
    if (
      (!beyond && Math.abs(x - row.x) < row.w + 23) ||
      plan.apronRadius(x, -n) < 2 ||
      plan.margin?.(x, n) < 7 ||
      (!beyond && plan.clear?.(x, n)) ||
      height(x, -n) < 1
    )
      continue
    if (plan.number === 13 && !beyond && Math.abs(x) < 53) continue
    if (plan.number === 18 && beyond && Math.hypot(x + 53, n - 573) < 40) continue
    if (plan.number === 9 && (n > 190 || (x > 15 && x < 47 && n < 117))) continue
    if (plan.number === 7 && x < 0 && x > -0.25 * n && n < 292) continue
    const h = plan.number === 12 ? 3 + r() * 6 : 6 + r() * 16
    const larch = plan.number >= 16 && r() < 0.29 + 0.19 * Math.sin(n * 0.07 + x * 0.047)
    pine(x, height(x, -n) - 0.62, n, h, larch ? 3 : Math.floor(r() * 3))
  }
  const atlas = sceneTexture('/golf/conifers.webp')
  atlas.colorSpace = T.SRGBColorSpace
  const mat = new T.MeshBasicMaterial({
    map: atlas,
    alphaTest: 0.36,
    side: T.DoubleSide,
    vertexColors: true,
    toneMapped: false,
  })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.ball = uniforms.ball
    shader.vertexShader =
      'varying vec3 point;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\npoint=position;')
    shader.fragmentShader =
      'uniform vec3 ball; varying vec3 point;\n' +
      shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
      vec3 ray=ball-cameraPosition;
      float along=clamp(dot(point-cameraPosition,ray)/max(.01,dot(ray,ray)),0.,1.);
      if(dot(ray,ray)<225. && distance(point,cameraPosition+along*ray)<1.18) discard;`,
      )
  }
  function finish() {
    for (const { pos, faces, colors, uv } of buckets.values())
      addMesh(world, geometry(pos, faces, colors, uv), mat).castShadow = true
  }
  return { pine, finish }
}
