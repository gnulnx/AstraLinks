import { sceneTexture } from './scene-texture.js'
import * as T from 'three'
import { addMesh, geometry, random, TAU } from './geometry.js'
import { grain } from './cove-water.js'

// Share the projection across the surveyed banks and the scenic outcrops.
// In particular a near-vertical wall must not stretch the turf texture.
export const stoneShader = `
  uniform sampler2D limestone;
  vec3 bedrock(vec3 p, vec3 n){
    vec3 weights=pow(abs(n),vec3(4.));
    weights/=max(.001,dot(weights,vec3(1.)));
    vec3 q=p*.069;
    q.y+=.11*q.x+.035*sin(q.z*4.)+.04*sin(q.x*2.);
    vec3 tex=texture2D(limestone,q.zy).rgb*weights.x+
             texture2D(limestone,q.xz).rgb*weights.y+
             texture2D(limestone,q.xy).rgb*weights.z;
    float veins=noise(q.xy*vec2(1.7,8.)+q.z*.6);
    float sun=max(0.,dot(n,normalize(vec3(.93,.76,-.12))));
    vec3 rock=tex*mix(vec3(.54,.635,.735),vec3(1.44,1.37,1.18),sun);
    return rock*(.82+.29*veins+.15*noise(p.xz*.088));
  }`

export const lakeShader = `
  vec3 lakeColor(vec3 p, float t){
    vec2 q=p.xz;
    vec3 ray=normalize(p-cameraPosition);
    vec2 ripple=vec2(q.x*.38,q.y*2.4)+vec2(.27,-.77)*t;
    float wind=noise(q*.047+t*.032);
    float a=noise(ripple+wind*4.);
    float b=noise(ripple*vec2(1.9,3.8)-t*.86);
    float wave=.68*a+.32*b;
    float fresnel=pow(1.-clamp(abs(ray.y)+.09*(wave-.5),0.,1.),4.);
    float tree=smoothstep(.02,.19,-ray.y+.06*(wave-.5)+.044*sin(ray.x*28.));
    vec3 reflection=mix(vec3(.14,.31,.34),vec3(.57,.78,.89),tree);
    vec3 water=mix(vec3(.026,.29,.36),vec3(.045,.61,.62),wind*.58+wave*.24);
    vec3 col=mix(water,reflection,.09+.77*fresnel);
    col+=.095*(wave-.44)+.28*smoothstep(.77,.926,wave);
    return mix(col,vec3(.29,.48,.55),.38*smoothstep(220.,920.,distance(p,cameraPosition)));
  }`

// The rectangular Timberfall grid already draws its own water hazards.
// Frame it with the distant lake so low, playable hollows can stay dry.
function lakeBackdrop(world) {
  const land = new T.Box3()
  for (const mesh of world.children) {
    if (mesh.userData.playingSurface) land.union(mesh.geometry.boundingBox)
  }
  const { min, max } = land
  const rectangle = (west, east, south, north) => [
    west, 0, south, east, 0, south, east, 0, north, west, 0, north,
  ]
  const horizon = rectangle(-1100, 1100, 890, -1310)
  const rim = rectangle(min.x, max.x, max.z, min.z)
  const faces = []
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4
    faces.push(i, next, next + 4, i, next + 4, i + 4)
  }
  return geometry([...horizon, ...rim], faces)
}

export function lake(world, clock, spillway) {
  const mat = new T.ShaderMaterial({
    uniforms: { clock },
    vertexShader: `varying vec3 p;
      void main(){
        p=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:
      grain +
      lakeShader +
      `
      varying vec3 p;uniform float clock;
      void main(){gl_FragColor=vec4(lakeColor(p,clock),1.);}`,
  })
  if (spillway) {
    const plane = addMesh(world, new T.PlaneGeometry(2200, 920), mat, 0, 17.96, -941)
    plane.rotation.x = -Math.PI / 2
  } else {
    addMesh(world, lakeBackdrop(world), mat, 0, -0.04)
  }
}

export function outcrops(world, number) {
  const texture = sceneTexture('/golf/limestone.webp', '#7a8186')
  texture.wrapS = texture.wrapT = T.MirroredRepeatWrapping
  texture.anisotropy = 4
  const pos = [],
    faces = [],
    colors = []
  const r = random(108 + number)
  // Reuse the ring profile and angular samples across beds. With a new
  // iterator and profile for each rock, WebKit crashed on larger cliffs.
  const levels = [-1, -0.48, 0.04, 0.46, 0.76, 0.93, 1]
  const widths = [0.69, 1, 0.98, 0.91, 0.8, 0.62, 0]
  const count = 11
  const radii = new Float64Array(count)
  const east = new Float64Array(count)
  const north = new Float64Array(count)
  // Fractured beds with a shared strike, narrowing toward the summit.
  function rock(color, x, y, n, w, h, d, tilt = 0) {
    const tint = new T.Color(color).convertLinearToSRGB()
    const yaw = r() * TAU
    for (let i = 0; i < count; i++) {
      const angle = yaw + (TAU * i) / count
      radii[i] = 0.81 + 0.34 * r()
      east[i] = Math.cos(angle)
      north[i] = Math.sin(angle)
    }
    for (let j = 0; j < levels.length; j++) {
      const level = levels[j], scale = widths[j]
      const bed = 0.89 + 0.2 * r()
      const start = pos.length / 3
      for (let i = 0; i < count; i++) {
        const radius = scale * radii[i] * bed * (0.87 + 0.22 * r())
        const dx = w * (east[i] * radius + tilt * level)
        const dy = h * (level + scale * (r() - 0.5) * 0.13) + tilt * dx
        pos.push(x + dx, y + dy, -n + north[i] * d * radius)
        const shade = 0.84 + 0.18 * r() + level * 0.16
        colors.push(tint.r * shade, tint.g * shade, tint.b * shade)
        if (j) {
          const a = start + i,
            b = start + ((i + 1) % count)
          faces.push(a - count, a, b - count, b - count, a, b)
        }
      }
    }
  }
  // A continuous apron of ice rises behind the head of Snowmelt Creek.
  // Shear the front into ridges and open a dark notch above the water.
  function icefield() {
    const across = 128
    for (let j = 0; j <= 46; j++)
      for (let i = 0; i <= across; i++) {
        const x = -207 + 2.91 * i
        const t = j / 46
        const mouth = Math.exp(-((x + 74) ** 2) / 290)
        const warp =
          0.47 * Math.sin(0.081 * x + 0.18 * j) +
          0.32 * Math.sin(0.26 * x + 0.1 * j) +
          0.22 * Math.cos(0.067 * x + 0.93 * j) +
          0.21 * r()
        const wall = 0.5 + 0.29 * Math.cos(0.07 * x + 0.024 * j) + 0.21 * Math.sin(0.026 * x)
        const n = 536 + 8 * warp + 13 * mouth + 204 * t + 9 * Math.cos(x * 0.036)
        const fracture = Math.sin(0.42 * x + 0.08 * j + warp) + 0.67 * Math.sin(x * 0.91 + 0.3 * j)
        const rise = Math.min(1, t * 14)
        const y =
          23 + rise * (19 + 10 * wall - 14 * mouth + 2.1 * fracture + 4.9 * r()) + t * (26 + 25 * wall)
        const k = pos.length / 3
        pos.push(x + 0.65 * r(), y, -n)
        const ice = T.MathUtils.smoothstep(j + 2 * warp + 1.3 * fracture, 1, 5)
        colors.push(0.42 + 0.57 * ice, 0.52 + 0.46 * ice, 0.61 + 0.39 * ice)
        if (i && j) faces.push(k - across - 2, k - across - 1, k, k - across - 2, k, k - 1)
      }
  }
  function finish() {
    // The terrain also owns a reference to this map, even without outcrops.
    if (!faces.length) return
    const mat = new T.ShaderMaterial({
      uniforms: { limestone: { value: texture }, evening: { value: number >= 16 } },
      vertexColors: true,
      side: T.DoubleSide,
      vertexShader: `
        varying vec3 p,tint,n;
        void main(){
          p=position;tint=color;n=normal;
          gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        }`,
      fragmentShader:
        grain +
        stoneShader +
        `
        varying vec3 p,tint,n;
        uniform bool evening;
        void main(){
          vec3 norm=normalize(mix(normalize(n),normalize(cross(dFdx(p),dFdy(p))),.43));
          vec3 col=bedrock(p,norm)*(.35+1.18*tint);
          col*=.79+.41*noise(p.xy*.057+.065*p.z);
          float patchy=noise(p.xz*.27)+.24*noise(p.xz*1.72);
          float moss=smoothstep(.18,.85,norm.y)*smoothstep(.33,.85,patchy);
          col=mix(col,vec3(.235,.34,.143)*(.6+patchy*.42),moss);
          if(tint.r>.7){
            float ridges=noise(p.xz*vec2(.8,.14)+.18*p.y)+.4*noise(p.xz*2.);
            float snow=smoothstep(.70,.95,tint.r)*smoothstep(-.29,.65,norm.y+patchy*.49);
            float sun=clamp(dot(norm,normalize(vec3(.78,.83,.39))),0.,1.);
            vec3 powder=mix(vec3(.45,.645,.78),vec3(1.,.994,.95),sun);
            powder*=.77+.24*ridges+.11*patchy;
            col=mix(col,powder,snow);
          }
          if(evening) col*=vec3(1.25,.94,.93);
          col=mix(col,evening?vec3(.49,.39,.48):vec3(.53,.69,.81),.53*smoothstep(26.,510.,distance(cameraPosition,p)));
          gl_FragColor=vec4(col,1.);
        }`,
    })
    addMesh(world, geometry(pos, faces, colors), mat).castShadow = true
  }
  return { texture, rock, icefield, finish }
}
