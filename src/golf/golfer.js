import {
  Float32BufferAttribute,
  Group,
  Quaternion,
  Vector3,
  MeshStandardMaterial,
  BoxGeometry,
  MathUtils,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { addMesh, ellipsoid, rod, geometry, V, TAU, paint } from './geometry.js'
import { loadPlayer } from './players.js'
import { golfPose, strokePhase, clubsAtAddress } from './pose.js'

function group(parent) {
  const g = new Group()
  parent.add(g)
  return g
}

// Cross sections run from hem to crown. The opening and closing rings
// tuck under the next garment, so no ball joints show in silhouette.
function shape(parent, mat, rings, tailor) {
  const points = [],
    triangles = [],
    n = 24
  rings.forEach(([y, x, rx, rz, z = 0], j) => {
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n
      const p = V(x + Math.cos(a) * rx, y, z + Math.sin(a) * rz)
      if (tailor) tailor(p, a, j)
      points.push(p.x, p.y, p.z)
      if (j) {
        const k = j * n + i,
          next = j * n + ((i + 1) % n)
        triangles.push(k - n, k, next - n, next - n, k, next)
      }
    }
  })
  return addMesh(parent, geometry(points, triangles), mat)
}
function band(g, mat, y, x, rx, rz, h) {
  return shape(g, mat, [
    [y, x, rx, rz],
    [y + h, x, rx, rz],
  ])
}

// Batch small details (stitches, fingers, shoe panels) per rigid part.
// All the painted surfaces can share a single vertex-coloured material.
function bake(g, material) {
  const parts = g.children.filter((o) => o.isMesh)
  if (!parts.length) return
  const geometries = parts.map((o) => {
    o.updateMatrix()
    const geo = o.geometry.applyMatrix4(o.matrix)
    geo.deleteAttribute('uv')
    const colors = []
    for (let i = 0; i < geo.attributes.position.count; i++) colors.push(...o.material.color.toArray())
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
    g.remove(o)
    return geo
  })
  addMesh(g, mergeGeometries(geometries), material)
  geometries.forEach((geo) => geo.dispose())
}

function portrait(g, { skin, hair, shade, cream, navy, cloth, gold, white }) {
  shape(g, skin, [
    [-0.025, 0.055, 0.038, 0.052],
    [-0.014, 0.022, 0.092, 0.071],
    [0.018, 0.01, 0.113, 0.087],
    [0.057, 0.005, 0.114, 0.098],
    [0.098, 0, 0.116, 0.101],
    [0.15, -0.008, 0.115, 0.102],
    [0.21, -0.013, 0.072, 0.071],
  ])
  // Brow, cheek, nose, shadow under the jaw and short hair at the nape.
  shape(
    g,
    shade,
    [
      [-0.029, 0.061, 0.032, 0.053],
      [-0.017, 0.04, 0.076, 0.07],
      [0.012, 0.009, 0.113, 0.088],
      [0.034, 0.009, 0.11, 0.088],
    ],
    (p, a) => (p.y -= 0.016 * Math.cos(a)),
  )
  shape(g, skin, [
    [0.05, 0.117, 0.016, 0.022],
    [0.065, 0.127, 0.023, 0.019],
    [0.104, 0.106, 0.012, 0.012],
  ])
  ellipsoid(g, hair, 0.119, 0.032, 0, 0.005, 0.004, 0.033)
  ellipsoid(g, hair, -0.053, 0.111, 0, 0.082, 0.121, 0.104)
  for (const s of [-1, 1]) {
    ellipsoid(g, hair, -0.048, 0.046, 0.065 * s, 0.065, 0.046, 0.031)
    ellipsoid(g, hair, 0.01, 0.112, s * 0.097, 0.026, 0.057, 0.013)
    ellipsoid(g, skin, -0.006, 0.069, s * 0.101, 0.021, 0.035, 0.015)
    ellipsoid(g, shade, -0.004, 0.069, s * 0.115, 0.01, 0.021, 0.003)
    // Polarised glasses with a slim brass temple.
    ellipsoid(g, navy, 0.096, 0.096, s * 0.063, 0.027, 0.026, 0.047).rotation.y = -s * 0.46
    rod(g, navy, V(0.102, 0.105, s * 0.088), V(-0.015, 0.107, s * 0.112), 0.006)
    rod(g, gold, V(0.075, 0.106, s * 0.097), V(0.047, 0.107, s * 0.103), 0.0038)
  }
  // Six-panel cap, curved peak, underbill and embroidered sun.
  shape(
    g,
    cream,
    [
      [0.127, -0.005, 0.135, 0.119],
      [0.17, -0.006, 0.137, 0.118],
      [0.207, -0.008, 0.123, 0.111],
      [0.233, -0.013, 0.098, 0.092],
      [0.248, -0.016, 0.054, 0.059],
      [0.255, -0.016, 0, 0],
    ],
    (p, a) => (p.y += Math.cos(6 * a) * 0.002),
  )
  band(g, navy, 0.123, -0.005, 0.135, 0.119, 0.009)
  for (const [color, h] of [
    [navy, 0.125],
    [cream, 0.134],
  ]) {
    shape(
      g,
      color,
      [
        [h - 0.005, 0.117, 0, 0],
        [h, 0.118, 0.124, 0.112],
        [h + 0.009, 0.113, 0.115, 0.11],
        [h + 0.009, 0.113, 0, 0],
      ],
      (p) => {
        p.y -= 1.6 * p.z * p.z + 0.17 * (p.x - 0.12)
      },
    )
  }
  ellipsoid(g, cloth, -0.015, 0.256, 0, 0.017, 0.009, 0.017)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4
    rod(
      g,
      cloth,
      V(0.134, 0.182 - 0.025 * Math.cos(a), -0.025 * Math.sin(a)),
      V(0.134, 0.182 + 0.025 * Math.cos(a), 0.025 * Math.sin(a)),
      0.004,
    )
  }
  for (const s of [-1, 1]) rod(g, white, V(-0.04, 0.156, s * 0.116), V(0.006, 0.156, s * 0.118), 0.0035)
}

function trainer(g, { cream, navy, white, cloth, leather }) {
  // Shoe space is measured from the planted toe back to the heel.
  shape(g, navy, [
    [0.002, -0.15, 0, 0],
    [0.005, -0.15, 0.153, 0.074],
    [0.029, -0.15, 0.158, 0.079],
  ])
  shape(g, white, [
    [0.024, -0.15, 0.16, 0.079],
    [0.052, -0.15, 0.159, 0.079],
    [0.06, -0.15, 0.156, 0.074],
  ])
  shape(g, cream, [
    [0.051, -0.15, 0.158, 0.078],
    [0.078, -0.153, 0.151, 0.074],
    [0.099, -0.17, 0.125, 0.071],
    [0.129, -0.205, 0.086, 0.067],
    [0.156, -0.21, 0.074, 0.062],
    [0.157, -0.21, 0.03, 0.034],
  ])
  for (const s of [-1, 1]) {
    rod(g, leather, V(-0.246, 0.077, 0.063 * s), V(-0.123, 0.076, 0.077 * s), 0.009)
    rod(g, leather, V(-0.123, 0.076, 0.077 * s), V(-0.165, 0.124, 0.062 * s), 0.012)
  }
  for (let i = 0; i < 4; i++)
    rod(
      g,
      white,
      V(-0.073 - 0.017 * i, 0.101 + 0.009 * i, -0.032),
      V(-0.076 - 0.017 * i, 0.103 + 0.009 * i, 0.032),
      0.005,
    )
  ellipsoid(g, cloth, -0.288, 0.086, 0, 0.013, 0.022, 0.042)
}

function equipment(g, spec, index, { navy, chrome, white, leather, cloth }) {
  const dir = spec.shaft.clone().normalize()
  const end = spec.head.clone().sub(spec.grip)
  const hosel = end.clone().add(V(-0.07, 0, 0))
  const along = (t) => dir.clone().multiplyScalar(t)
  rod(g, chrome, along(0.12), hosel, 0.013, 0.009)
  rod(g, navy, along(-0.145), along(0.164), 0.023, 0.016)
  rod(g, white, along(-0.144), along(-0.126), 0.024)
  rod(g, cloth, along(0.124), along(0.14), 0.018)
  rod(g, chrome, hosel.clone().addScaledVector(dir, -0.097), hosel, 0.016)
  const { x, y, z } = end
  if (index < 2) {
    ellipsoid(g, navy, x, y, z, 0.118, 0.069, 0.084)
    ellipsoid(g, leather, x, y, z - 0.054, 0.102, 0.049, 0.016)
    ellipsoid(g, cloth, x, y + 0.063, z, 0.053, 0.006, 0.014)
  } else if (index === 5) {
    addMesh(g, new BoxGeometry(0.218, 0.078, 0.048), navy, x, y - 0.017, z)
    addMesh(g, new BoxGeometry(0.21, 0.057, 0.005), chrome, x, y - 0.015, z - 0.024)
    addMesh(g, new BoxGeometry(0.009, 0.002, 0.05), white, x, y + 0.023, z)
  } else {
    const iron = shape(g, chrome, [
      [-0.05, 0, 0, 0],
      [-0.046, 0.006, 0.108, 0.023],
      [-0.017, 0.012, 0.103, 0.026],
      [0.038, 0.033, 0.079, 0.016],
      [0.048, 0.05, 0.059, 0.014],
      [0.05, 0.05, 0, 0],
    ])
    iron.position.copy(end)
    iron.rotation.x = 0.27
    ellipsoid(g, navy, x + 0.032, y - 0.003, z + 0.023, 0.062, 0.02, 0.008)
  }
}

function clothes(body, c) {
  const { cloth, shadeRed, cream, navy, slacks, leather, gold, white, skin } = c
  const pelvis = group(body)
  shape(pelvis, slacks, [
    [-0.138, 0, 0.067, 0.124],
    [-0.098, -0.019, 0.148, 0.202],
    [-0.042, -0.018, 0.167, 0.214],
    [0.048, 0, 0.142, 0.184],
    [0.059, 0, 0.134, 0.17],
  ])
  band(pelvis, leather, 0.009, 0, 0.158, 0.199, 0.048)
  addMesh(pelvis, new BoxGeometry(0.016, 0.041, 0.072), gold, 0.159, 0.032)
  for (const side of [-1, 1]) {
    addMesh(pelvis, new BoxGeometry(0.025, 0.062, 0.016), slacks, 0.014, 0.031, side * 0.193)
    rod(pelvis, navy, V(-0.164, -0.036, 0.066 * side), V(-0.112, -0.033, 0.167 * side), 0.006)
  }
  const shirt = group(body)
  // The knit blouses above the belt. A contrasting yoke and sleeve trims
  // let the viewer see the shoulders turn from behind the ball.
  shape(
    shirt,
    cloth,
    [
      [-0.536, 0, 0.13, 0.153],
      [-0.49, 0, 0.138, 0.179],
      [-0.477, -0.007, 0.161, 0.19],
      [-0.449, -0.008, 0.163, 0.196],
      [-0.43, -0.008, 0.151, 0.184],
      [-0.39, 0, 0.158, 0.191],
      [-0.334, 0, 0.14, 0.181],
      [-0.29, 0, 0.139, 0.188],
      [-0.21, 0.002, 0.146, 0.204],
      [-0.11, 0.006, 0.165, 0.228],
      [-0.041, 0, 0.154, 0.253],
      [0.015, -0.002, 0.129, 0.26],
      [0.059, 0.002, 0.12, 0.212],
      [0.092, 0.014, 0.109, 0.113],
      [0.094, 0.02, 0.067, 0.071],
    ],
    (p, a, i) => {
      if (i > 1 && i < 7) p.y += Math.sin(a * 3 + i * 0.25) * 0.016
    },
  )
  shape(shirt, shadeRed, [
    [-0.025, -0.009, 0.153, 0.254],
    [0.017, -0.009, 0.135, 0.256],
    [0.06, 0, 0.126, 0.216],
    [0.089, 0.013, 0.107, 0.121],
  ])
  shape(
    shirt,
    cream,
    [
      [0.045, 0.029, 0.144, 0.145],
      [0.079, 0.028, 0.113, 0.117],
      [0.115, 0.026, 0.097, 0.105],
    ],
    (p, a, i) => {
      if (i === 0) p.y -= 0.082 * Math.pow(Math.max(0, Math.cos(a)), 5)
    },
  )
  band(shirt, navy, 0.099, 0.026, 0.099, 0.107, 0.009)
  rod(shirt, shadeRed, V(0.161, -0.162, 0), V(0.154, 0.014, 0), 0.013)
  for (let i = 0; i < 2; i++) ellipsoid(shirt, white, 0.171, -0.06 - i * 0.057, 0, 0.005, 0.009, 0.009)
  shape(shirt, skin, [
    [0.082, 0.028, 0.081, 0.086],
    [0.176, 0.05, 0.074, 0.076],
    [0.209, 0.071, 0.058, 0.067],
  ])
  return { pelvis, shirt }
}

function limbs(body, c, side) {
  const thigh = group(body),
    shin = group(body),
    shoe = group(body)
  const sleeve = group(body),
    forearm = group(body),
    hand = group(body)
  const { slacks, cloth, navy, cream, skin, white } = c
  // These profiles use unit bone length along +Y from the distal end.
  shape(thigh, slacks, [
    [-0.12, 0, 0, 0],
    [-0.05, 0, 0.087, 0.082],
    [0.07, 0.007, 0.102, 0.098],
    [0.15, 0.002, 0.095, 0.092],
    [0.3, 0.004, 0.107, 0.1],
    [0.58, 0.007, 0.123, 0.115],
    [0.88, -0.005, 0.135, 0.119],
    [1.12, -0.007, 0.115, 0.101],
  ])
  shape(
    shin,
    slacks,
    [
      [0.013, 0, 0.068, 0.066],
      [0.052, 0, 0.09, 0.085],
      [0.09, 0, 0.091, 0.086],
      [0.144, 0, 0.08, 0.078],
      [0.17, -0.007, 0.086, 0.079],
      [0.26, -0.003, 0.076, 0.078],
      [0.57, -0.005, 0.089, 0.083],
      [0.79, 0, 0.087, 0.086],
      [0.84, 0.001, 0.095, 0.094],
      [0.91, 0, 0.09, 0.089],
      [1.018, 0, 0.096, 0.092],
      [1.122, 0, 0, 0],
    ],
    (p, a, i) => {
      if ([3, 4, 8, 9].includes(i)) p.y += 0.036 * Math.sin(a * 2)
    },
  )
  trainer(shoe, c)
  shape(sleeve, skin, [
    [-0.136, 0, 0.028, 0.034],
    [-0.04, 0, 0.057, 0.056],
    [0.07, 0, 0.061, 0.058],
    [0.35, 0, 0.079, 0.074],
    [0.58, 0, 0.076, 0.073],
    [0.77, 0, 0.054, 0.054],
  ])
  shape(sleeve, cloth, [
    [0.395, 0, 0.074, 0.073],
    [0.4, 0, 0.091, 0.088],
    [0.52, 0, 0.091, 0.088],
    [0.62, 0, 0.101, 0.096],
    [0.68, 0, 0.096, 0.092],
    [0.98, 0, 0.111, 0.107],
    [1.13, 0, 0.1, 0.098],
    [1.22, 0, 0.063, 0.06],
    [1.27, 0, 0, 0],
  ])
  band(sleeve, cream, 0.413, 0, 0.093, 0.09, 0.043)
  band(sleeve, navy, 0.482, 0, 0.093, 0.09, 0.019)
  shape(forearm, skin, [
    [0.055, 0, 0.034, 0.031],
    [0.22, 0, 0.038, 0.036],
    [0.37, 0, 0.041, 0.042],
    [0.67, 0, 0.06, 0.059],
    [0.81, 0, 0.065, 0.062],
    [0.98, 0, 0.058, 0.056],
    [1.124, 0, 0.021, 0.024],
  ])
  if (side < 0) {
    band(forearm, white, 0.081, 0, 0.046, 0.045, 0.159)
    band(forearm, navy, 0.191, 0, 0.047, 0.046, 0.023)
  }
  const palm = side < 0 ? white : skin
  ellipsoid(hand, palm, 0, 0, side * 0.014, 0.051, 0.062, 0.04)
  for (let i = 0; i < 4; i++)
    ellipsoid(hand, palm, 0.007, -0.034 + i * 0.022, -side * 0.019, 0.043, 0.014, 0.024)
  ellipsoid(hand, palm, -0.037, 0.018, 0, 0.019, 0.042, 0.023).rotation.z = 0.45
  return { thigh, shin, shoe, sleeve, forearm, hand }
}

const up = V(0, 1, 0)
function segment(part, a, b) {
  const dir = new Vector3().subVectors(b, a)
  part.position.copy(a)
  part.scale.y = dir.length()
  part.quaternion.setFromUnitVectors(up, dir.normalize())
}
function place(part, position, rotation) {
  part.position.copy(position)
  part.quaternion.copy(rotation)
}

export function displayDriver() {
  const club = new Group()
  const palette = { navy: '#132c40', chrome: '#c4d7df', white: '#fffbea', leather: '#4b3029', cloth: '#fa5539' }
  const colors = Object.fromEntries(Object.entries(palette).map(([name, value]) => [name, paint(value)]))
  equipment(club, clubsAtAddress[0], 0, colors)
  bake(club, new MeshStandardMaterial({ vertexColors: true, roughness: 0.48 }))
  Object.values(colors).forEach((mat) => mat.dispose())
  return club
}

export function createGolfer(scene, contactShadow) {
  const body = group(scene)
  const colors = {
    cream: '#fceac5',
    white: '#fffbee',
    navy: '#192e39',
    slacks: '#415362',
    leather: '#543627',
    gold: '#e2a259',
    chrome: '#cedadb',
    cloth: '#d75230',
    shadeRed: '#a63b25',
    skin: '#d49268',
    shade: '#8b543a',
    hair: '#442e25',
  }
  const c = Object.fromEntries(Object.entries(colors).map(([key, value]) => [key, paint(value)]))
  // Remain playable on a slow connection or if an optional GLB fails.
  const fallback = group(body)
  const { pelvis, shirt } = clothes(fallback, c)
  const face = group(fallback)
  portrait(face, c)
  const parts = [limbs(fallback, c, -1), limbs(fallback, c, 1)]
  const bag = clubsAtAddress.map((spec, i) => {
    const club = group(body)
    equipment(club, spec, i, c)
    return club
  })
  const shadows = parts.map(() => contactShadow(body, 0, 0, 0, 0.5, 0.34))
  const finish = new MeshStandardMaterial({ vertexColors: true, roughness: 0.79 })
  for (const g of [...fallback.children, ...bag]) bake(g, finish)
  Object.values(c).forEach((mat) => mat.dispose())
  let current, ready, request = 0, loading
  async function select(id) {
    if (id === loading || id === ready?.id) return
    const version = ++request
    ready?.dispose()
    ready = null
    loading = null
    if (id === current?.id) return
    // Never show the previous player's golfer on another account.
    current?.dispose()
    current = null
    fallback.visible = true
    loading = id
    try {
      const next = await loadPlayer(id)
      if (version !== request) return next.dispose()
      ready = next
    } catch {
      // A later visit to the tee will retry the download.
    } finally {
      if (request === version) loading = null
    }
  }
  function dispose() {
    request++
    current?.dispose()
    ready?.dispose()
  }
  let idle = 1,
    lastPhase = 0
  function update(time, dt, club, swing, shot, elapsed, ground, replay) {
    idle = MathUtils.damp(idle, swing || shot ? 0 : 1, 14, dt)
    const target = strokePhase(time * 1000, swing, shot, elapsed, club, replay)
    const phase = shot || swing ? target : MathUtils.damp(lastPhase, 0, 13, dt)
    lastPhase = shot ? 0 : phase
    const p = golfPose(club, phase, { time, idle: shot ? 0 : idle, elapsed, shot, ground })
    // No uploads or appearance changes mid-stroke.
    if (ready && !swing && !shot) {
      current?.dispose()
      current = ready
      ready = null
      body.add(current.scene)
      fallback.visible = false
    }
    if (current) current.pose(p, club)
    else {
      place(pelvis, p.pelvis, p.hips)
      place(shirt, p.shoulder, p.chest)
      place(face, p.neck, p.head)
    }
    bag.forEach((part, i) => (part.visible = i === club))
    place(bag[club], p.grip, p.clubRotation)
    const hold = !current && new Quaternion().setFromUnitVectors(
      up, clubsAtAddress[club].shaft.clone().normalize().applyQuaternion(p.clubRotation),
    )
    for (const [i, part] of parts.entries()) {
      const { hip, knee, ankle, toe, q } = p.legs[i]
      const shadow = shadows[i]
      shadow.position.copy(toe).lerp(ankle, 0.63)
      shadow.position.y = ground(shadow.position.x, shadow.position.z) + 0.032
      const lift = toe.y - ground(toe.x, toe.z)
      shadow.scale.setScalar(Math.max(0, 1 - 4 * lift))
      shadow.rotation.z = Math.atan2(ankle.z - toe.z, toe.x - ankle.x)
      if (current) continue
      const { socket, elbow, hand } = p.arms[i]
      segment(part.thigh, knee, hip)
      segment(part.shin, ankle, knee)
      place(part.shoe, toe, q)
      segment(part.sleeve, elbow, socket)
      segment(part.forearm, hand, elbow)
      place(part.hand, hand, hold)
      if (i === 1 && p.release) part.hand.quaternion.slerp(part.forearm.quaternion, p.release)
    }
  }
  return { body, update, select, dispose, selected: () => current?.id }
}
