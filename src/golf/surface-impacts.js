import * as T from 'three'
import { bearing, distance, lie } from './course.js'
import { CARRY_SCALE } from './round.js'
import { gradient, impactSteepness } from './roll.js'
import { addMesh, random } from './geometry.js'
import { grain } from './cove-water.js'

// Everything needed to reproduce the strike and first bounce is already in a
// saved shot. Never infer a landing from the ball's final resting position.
export function surfaceContacts(hole, height, shot) {
  const { air, from, club } = shot
  if (!air || shot.putt || club === 5) return []
  const contacts = []
  const start = lie(hole, from)
  const aim = shot.aim ?? bearing(from, air.end)
  if (start === 'Bunker' || (club >= 2 && ['Green', 'Fairway', 'Rough'].includes(start))) {
    contacts.push({
      point: from,
      angle: aim,
      sand: start === 'Bunker',
      strike: true,
      at: 0,
      force: 0.42 + 0.58 * Math.sqrt(shot.power ?? 0.5),
    })
  }
  if (air.tree || air.wall || !(air.travel > 0)) return contacts
  const end = lie(hole, air.end)
  if (end !== 'Bunker' && end !== 'Green') return contacts
  const angle = bearing(air.rail?.hits.at(-1).position ?? from, air.end)
  const slope = gradient(height, air.end.x, air.end.z)
  const grade = slope.x * Math.sin(angle) - slope.z * Math.cos(angle)
  const carry = distance(from, air.end)
  const steep = impactSteepness(air, grade, carry / (CARRY_SCALE * air.travel))
  const sand = end === 'Bunker'
  const force = (0.42 + 0.58 * steep) * Math.min(1, Math.sqrt(carry / 54))
  if (!sand && (force < 0.32 || distance(air.end, hole.pin) < 0.39)) return contacts
  contacts.push({
    point: air.end,
    angle,
    sand,
    strike: false,
    force,
    at: air.fraction * (shot.water?.contact ?? shot.reaction?.roll ?? shot.duration),
  })
  return contacts
}

// Copy only the overlapping triangles. A tangent plane can hover above a bunker
// lip or disappear into the coarser terrain of a course made in the editor.
function patch(surfaces, { point: { x, z }, angle, strike, sand, force }) {
  const width = (sand ? (strike ? 0.26 : 0.19) : strike ? 0.14 : 0.13) * (0.68 + 0.32 * force)
  const length = width * (strike ? 2.25 : 1.24)
  const dx = Math.sin(angle),
    dz = -Math.cos(angle)
  const cx = x + (strike ? dx * length * 0.43 : 0)
  const cz = z + (strike ? dz * length * 0.43 : 0)
  const radius = length * 1.6
  const points = [],
    uvs = []
  for (const { geometry } of surfaces) {
    const { position } = geometry.attributes
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox
    if (min.x > cx + radius || max.x < cx - radius || min.z > cz + radius || max.z < cz - radius) continue
    const index = geometry.index.array
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i],
        b = index[i + 1],
        c = index[i + 2]
      const ax = position.getX(a),
        bx = position.getX(b),
        cx2 = position.getX(c)
      const az = position.getZ(a),
        bz = position.getZ(b),
        cz2 = position.getZ(c)
      if (
        Math.min(ax, bx, cx2) > cx + radius ||
        Math.max(ax, bx, cx2) < cx - radius ||
        Math.min(az, bz, cz2) > cz + radius ||
        Math.max(az, bz, cz2) < cz - radius
      )
        continue
      for (const k of [a, b, c]) {
        const u = position.getX(k) - cx,
          v = position.getZ(k) - cz
        points.push(position.getX(k), position.getY(k), position.getZ(k))
        uvs.push((v * dx - u * dz) / width, (u * dx + v * dz) / length)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  return g
}

function markMaterial() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    uniforms: { sand: { value: false }, strike: { value: false }, force: { value: 0 } },
    vertexShader: `varying vec2 v;
      void main() { v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:
      grain +
      `
      varying vec2 v;
      uniform bool sand, strike;
      uniform float force;
      void main(){
        vec2 p=v;
        float fleck=noise(v*26.);
        p.x+=.12*noise(v*5.)-.06;
        float r=length(p)+.13*(fleck-.5)+.21*(noise(v*7.)-.5);
        float edge=max(.055,fwidth(r)*.72);
        if(r>1.5) discard;
        float pit=1.-smoothstep(.61-edge,.61+edge,r);
        float lip=1.-smoothstep(.78,1.13+edge,r);
        float light=clamp(.49+.84*p.y-.48*p.x+.31*(fleck-.5),0.,1.);
        vec3 soil=sand ? vec3(.55,.39,.235) : vec3(.295,.227,.093);
        vec3 rim=sand ? vec3(1.,.94,.75) : vec3(.74,.79,.27);
        vec3 base=soil*(.71+.37*fleck+.35*r)+.27*(.48-light);
        if(!sand && !strike) base=mix(base,vec3(.45,.57,.19),.4*fleck);
        if(strike) base+=.065*sin(p.x*34.+fleck);
        vec3 c=mix(mix(soil,rim,light),base,pit);
        float speck=step(.78,fleck)*(1.-smoothstep(.94,1.48,r));
        float alpha=max(lip,speck)*(.63+.30*force);
        gl_FragColor=vec4(c,alpha);
      }`,
  })
}

// One draw for the soft cloud and individual grains. World-space velocities
// use yards/sec. Dust loses speed and takes more wind than sand or a turf plug.
function spray(world, hit, height, wind) {
  const { point, angle, sand, strike, force } = hit
  const seed = Math.round(point.x * 373 + point.z * 119 + angle * 83)
  const r = random(seed)
  const positions = [],
    velocity = [],
    properties = [],
    colors = []
  const count = sand ? (strike ? 860 : 310) : strike ? 52 : 24
  const scale = (0.57 + 0.43 * force) * (strike ? 1 : 0.62)
  for (let i = 0; i < count; i++) {
    const dust = sand && i < count * 0.15
    const yaw = angle + (r() - 0.5) * (strike ? 1.92 : 4.8)
    const speed = (strike ? 1.5 + 4 * r() : 0.6 + 3.3 * r()) * scale
    const up = (1.1 + (sand ? 5.45 : 3.2) * r()) * scale
    const size = dust ? 0.29 + 0.48 * r() : sand ? 0.009 + 0.038 * r() ** 2 : 0.018 + 0.085 * r() ** 3
    const value = 0.55 + 0.55 * r()
    const tint = sand ? [1, 0.835, 0.575] : r() > 0.45 ? [0.51, 0.66, 0.19] : [0.31, 0.18, 0.08]
    positions.push((r() - 0.5) * 0.16, 0.045, (r() - 0.5) * 0.15)
    velocity.push(Math.sin(yaw) * speed, up, -Math.cos(yaw) * speed)
    properties.push(size * scale, r() * 0.047, dust ? 1 : 0)
    colors.push(...tint.map((c) => c * value))
  }
  const g = new T.BufferGeometry()
  for (const [name, data] of Object.entries({ position: positions, velocity, properties, color: colors }))
    g.setAttribute(name, new T.Float32BufferAttribute(data, 3))
  const breeze = new T.Vector2(Math.sin(wind.heading), -Math.cos(wind.heading)).multiplyScalar(
    wind.mph * 0.12,
  )
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    uniforms: { age: { value: 0 }, pixels: { value: 0 }, breeze: { value: breeze }, sand: { value: sand } },
    vertexShader: `
      attribute vec3 velocity, properties;
      uniform vec2 breeze; uniform float age, pixels;
      varying vec3 tint; varying float dust, opacity, spin;
      void main(){
        float t=max(0.,age-properties.y);
        dust=properties.z;
        float move=mix(t,(1.-exp(-4.*t))*.25,dust);
        vec3 p=position+velocity*move;
        p.y-=mix(5.36,1.8,dust)*t*t;
        p.xz+=breeze*t*t*mix(.13,.85,dust);
        vec4 mv=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        float size=properties.x*(1.+dust*t*2.4);
        gl_PointSize=clamp(size*pixels*.5*projectionMatrix[1][1]/max(1.,-mv.z),1.,175.);
        opacity=step(properties.y,age)*(1.-smoothstep(.33,1.05,t))*mix(.96,.27,dust);
        spin=properties.y*158.+t*(9.+velocity.y*2.);
        tint=color+vec3(.15,.14,.13)*dust*min(1.,p.y);
      }`,
    fragmentShader: `
      varying vec3 tint; varying float dust, opacity, spin;
      uniform bool sand;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        if(!sand) p=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*p*vec2(1.1,1.9);
        float radius=length(p);
        float alpha=mix(1.-smoothstep(.67,1.,radius),pow(max(0.,1.-radius),1.6),dust);
        gl_FragColor=vec4(tint*(1.-.22*p.y),alpha*opacity);
      }`,
  })
  const cloud = new T.Points(g, mat)
  cloud.position.set(point.x, height(point.x, point.z), point.z)
  cloud.frustumCulled = false
  cloud.renderOrder = 2
  world.add(cloud)
  return cloud
}

function remove(obj) {
  obj.removeFromParent()
  obj.geometry.dispose()
  obj.material.dispose()
}

export function surfaceImpacts(world, hole, height) {
  const surfaces = world.children.filter((mesh) => mesh.userData.playingSurface)
  const marks = []
  let lastShot,
    events = [],
    previousReplay
  return (shot, fraction, elapsed, time, wind, replay, pixels) => {
    if (shot && (lastShot !== shot || replay !== previousReplay)) {
      for (const event of events) if (event.cloud) remove(event.cloud)
      // Rewind the current shot's scars for a replay. Reel clips are independent.
      for (const mark of marks.slice()) {
        if (replay === 'reel' || mark.shot === shot) {
          remove(mark.mesh)
          marks.splice(marks.indexOf(mark), 1)
        }
      }
      lastShot = shot
      previousReplay = replay
      events = surfaceContacts(hole, height, shot)
    }
    for (const hit of events) {
      // The chase camera eases launch. Use real swing time there, and the
      // sampled ball clock for contact, including paused or late replays.
      if (shot) {
        hit.age = (hit.strike ? elapsed : fraction * shot.duration - hit.at) / 1000
        hit.updated = time
      } else if (hit.updated !== undefined) {
        // If the last flight frame was skipped, settle its remaining marks
        // immediately. Only clouds already in the air should keep moving.
        hit.age = hit.marked ? hit.age + Math.max(0, time - hit.updated) : 1.1
        hit.updated = time
      }
      if (hit.age < 0) continue
      if (!hit.marked) {
        const mat = markMaterial()
        for (const key of ['sand', 'strike', 'force']) mat.uniforms[key].value = hit[key]
        const mesh = addMesh(world, patch(surfaces, hit), mat)
        marks.push({ shot: lastShot, mesh })
        if (marks.length > 16) remove(marks.shift().mesh)
        hit.marked = true
        if (hit.age < 1.1) hit.cloud = spray(world, hit, height, wind)
      }
      if (hit.cloud && hit.age >= 1.1) {
        remove(hit.cloud)
        hit.cloud = null
      }
      if (hit.cloud) {
        hit.cloud.material.uniforms.age.value = hit.age
        hit.cloud.material.uniforms.pixels.value = pixels
      }
    }
  }
}
