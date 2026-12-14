import * as T from 'three'
import { V, geometry, addMesh, paint, rod } from './geometry.js'

// A two-masted fishing schooner riding at anchor off the outer shelf.
export function schooner(world,x=55,z=-160,returning=false) {
  const ship = new T.Group()
  world.add(ship)
  const tar = paint('#152735'),
    oak = paint('#583329'),
    rope = paint('#472f25')
  const line = (a, b, w = 0.045, m = rope) => rod(ship, m, V(...a), V(...b), w, w, 6)
  function sail(corners, color) {
    const m = new T.MeshBasicMaterial({ color, side: T.DoubleSide })
    const [x, y] = corners.reduce(
      ([x, y], [a, b]) => [x + a / corners.length, y + b / corners.length],
      [0, 0],
    )
    const pts = [x, y, 1.26],
      idx = [],
      colors = [1, 1, 0.94]
    corners.forEach(([x, y], i) => {
      pts.push(x, y, 0)
      colors.push(
        0.72 + (0.25 * i) / corners.length,
        0.59 + (0.29 * i) / corners.length,
        0.52 + (0.34 * i) / corners.length,
      )
      idx.push(0, i + 1, 1 + ((i + 1) % corners.length))
      line([x, y, 0], [...corners[(i + 1) % corners.length], 0], 0.06)
    })
    m.vertexColors = true
    addMesh(ship, geometry(pts, idx, colors), m)
  }
  const cream = paint('#ffdd97')
  for (const side of [-1, 1]) {
    const pts = [],
      faces = []
    for (let i = 0; i <= 20; i++) {
      const t = i / 10 - 1,
        x = t * 15,
        y = 2.3 + t * t * 1.5,
        z = side * (1 - t * t) * 3
      pts.push(x * 0.83, -1, z * 0.58, x, y, z)
      const k = i * 2
      if (i) {
        faces.push(k - 2, k, k + 1, k - 2, k + 1, k - 1)
        line(pts.slice(-9, -6), [x, y, z], 0.14, cream)
      }
    }
    tar.side = T.DoubleSide
    addMesh(ship, geometry(pts, faces), tar)
  }
  line([-6, 1, 0], [-6, 27, 0], 0.19, oak)
  line([5, 1, 0], [5, 23, 0], 0.17, oak)
  line([10, 3, 0], [20, 5, 0], 0.14, oak)
  line([-15, 4, 0], [-6, 27, 0])
  line([-6, 27, 0], [5, 23, 0])
  line([5, 23, 0], [20, 5, 0])
  sail(
    [
      [-6.5, 5],
      [-17, 6],
      [-14, 23],
      [-6.5, 19],
    ],
    '#cb4727',
  )
  sail(
    [
      [-6.5, 20],
      [-13, 24],
      [-6.5, 26],
    ],
    '#f8c586',
  )
  sail(
    [
      [4.5, 5],
      [-5, 6],
      [-4, 20],
      [4.5, 17],
    ],
    '#ffdda0',
  )
  sail(
    [
      [5.6, 5],
      [18, 5],
      [5.6, 21],
    ],
    '#f9eac5',
  )
  sail(
    [
      [-6, 27],
      [-6, 28],
      [-11, 27.7],
    ],
    '#ea4c25',
  )
  ship.position.set(x, 0, z)
  ship.scale.setScalar(0.79)
  for (const x of [-6, 5]) {
    for (const side of [-1, 1]) line([x, 20, 0], [x + side * 3.5, 2.4, 2.6], 0.065)
  }
  addMesh(ship, new T.BoxGeometry(9, 1.5, 4), cream, -0.5, 2.7, 0)
  addMesh(ship, new T.BoxGeometry(10, 0.36, 4.3), oak, -0.5, 3.53, 0)
  for (let x = -4; x <= 3; x += 1.6) addMesh(ship, new T.BoxGeometry(0.94, 0.56, 0.15), tar, x, 3, 2)
  for (const [a, b] of [
    [
      [-17, 6, 0.12],
      [-6, 5, 0.12],
    ],
    [
      [-14, 23, 0.12],
      [-6, 19, 0.12],
    ],
    [
      [-5, 6, 0.12],
      [5, 5, 0.12],
    ],
  ])
    line(a, b, 0.18, oak)
  ship.rotation.y = -0.34
  return (t) => {
    if(returning){
      ship.position.x=x+23*Math.sin(t*.043)
      ship.position.z=z-13*Math.cos(t*.043)
      ship.rotation.y=-.043*t
    }
    ship.position.y = 0.24 * Math.sin(t * 1.16)
    ship.rotation.z = 0.028 * Math.sin(t * 1.24)
    ship.rotation.x = 0.065 * Math.cos(t * 0.97)
  }
}

// The old rescue station marks the turn inland, above the left bunkers.
export function rescueStation(world, terrain) {
  const house = new T.Group()
  house.position.set(-3, terrain.height(-3, -365) + 1.3, -365)
  house.rotation.y = 0.21
  world.add(house)
  const clapboard = paint('#cc4225'),
    trim = paint('#fff0c4'),
    slate = paint('#22373a')
  clapboard.emissive.set('#802215')
  trim.emissive.set('#997753')
  function box(x, y, z, w, h, d, m) {
    const o = addMesh(house, new T.BoxGeometry(w, h, d), m, x, y, z)
    o.castShadow = true
    return o
  }
  box(0, 1, 0, 15, 10, 9, clapboard)
  box(0, 6, 0, 15, 4.5, 4.5, clapboard).rotation.x = Math.PI / 4
  box(-4, 8, -1, 1.25, 5, 1.25, trim)
  for (const s of [-1, 1]) {
    box(0, 7.35, s * 2.48, 16.7, 0.54, 6.28, slate).rotation.x = s * 0.55
    box(0, 5.69, s * 5.09, 16.7, 0.38, 0.32, trim)
    box(s * 7.38, 1.7, 4.5, 0.33, 8.6, 0.29, trim)
    for (const x of [-5.4, -2.5, 0.45, 3.45, 6]) {
      box(x, 3.3, s * 4.52, 1.62, 2.6, 0.22, trim)
      box(x, 3.3, s * 4.66, 1.27, 2.22, 0.17, slate)
      box(x, 3.3, s * 4.77, 1.33, 0.14, 0.12, trim)
    }
  }
  box(4.25, 7, 0, 4, 10, 4, clapboard)
  box(4.25, 11, 0, 4.6, 2.4, 4.6, trim)
  box(4.25, 11, 0, 4.7, 1.67, 4.7, slate)
  for (const x of [2.02, 4.25, 6.48]) for (const z of [-2.23, 0, 2.23]) box(x, 11, z, 0.36, 2.24, 0.36, trim)
  addMesh(house, new T.ConeGeometry(4.13, 2.85, 4), slate, 4.25, 13.64, 0).rotation.y = Math.PI / 4
  rod(house, slate, V(4.25, 14, 0), V(4.25, 17, 0), 0.08)
}
