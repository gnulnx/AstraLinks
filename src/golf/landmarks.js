import { fishingBoat } from './atlantic-life.js'
import * as T from 'three'
import { V, paint, rod, addMesh, random } from './geometry.js'

export function landmarks(world, terrain) {
  const { plan, height } = terrain
  const r = random(391)
  const wood = paint('#804329'),
    iron = paint('#233338'),
    stone = paint('#948473')
  const cube = new T.BoxGeometry()
  const batchedBoxes = []
  function box(parent, m, x, y, z, w, h, d) {
    const mesh = addMesh(parent, cube, m, x, y, z)
    mesh.scale.set(w, h, d)
    mesh.castShadow = true
    batchedBoxes.push(mesh)
    return mesh
  }
  function site(x, n) {
    const g = new T.Group()
    g.position.set(x, height(x, -n), -n)
    world.add(g)
    return g
  }
  const cream = paint('#ffe4ae'),
    red = paint('#bd3b20'),
    glass = paint('#203b45')
  function cottage(x, n, scale, angle, wall = red, roof = iron) {
    const g = site(x, n)
    g.scale.setScalar(scale)
    g.rotation.y = angle
    box(g, stone, 0, -2.1, 0, 13, 5, 8)
    box(g, wall, 0, 3, 0, 13, 6, 8)
    for (const s of [-1, 1]) {
      box(g, roof, 0, 7.23, s * 2.28, 14.5, 0.52, 5.7).rotation.x = s * 0.55
      box(g, cream, s * 6.42, 6, 0, 0.31, 5.6, 5.6).rotation.x = 0.785
      box(g, cream, s * 6.46, 3, 4, 0.36, 6, 0.36)
      for (let i = -2; i <= 2; i++) {
        const xx = i * 2.5
        box(g, cream, xx, 3, s * 4.02, 1.74, 2.83, 0.16)
        box(g, glass, xx, 3, s * 4.12, 1.42, 2.48, 0.1)
        box(g, cream, xx, 3, s * 4.2, 0.1, 2.5, 0.08)
        box(g, cream, xx, 3, s * 4.2, 1.5, 0.1, 0.08)
      }
    }
    box(g, red, 4, 8, 1, 1.1, 5, 1.3)
    return g
  }
  // Clusters of autumn birch, with broken white bark and gold leaf crowns.
  function birches(groups) {
    const leaves = new T.IcosahedronGeometry(1, 1)
    const vertices = leaves.attributes.position
    for (let i = 0; i < vertices.count; i++) {
      const v = new T.Vector3().fromBufferAttribute(vertices, i)
      const k = 0.93 + 0.17 * Math.sin(42 * v.x + 17 * v.y) * Math.cos(32 * v.z)
      vertices.setXYZ(i, v.x * k, v.y * k, v.z * k)
    }
    leaves.computeVertexNormals()
    const palette = ['#d67822', '#dca82b', '#edbd48', '#b9471e', '#9c6421'].map((c) => new T.Color(c))
    const crowns = new T.InstancedMesh(leaves, paint('#ffffff'), groups.length * 40)
    const dummy = new T.Object3D()
    let index = 0
    for (const [cx, n] of groups)
      for (let i = 0; i < 5; i++) {
        const x = cx + r() * 10 - 5,
          z = -n + r() * 10 - 5,
          y = height(x, z),
          h = 9 + r() * 7
        rod(world, cream, V(x, y - 1, z), V(x + 0.5, y + h, z), 0.24, 0.07, 6)
        const color = palette[Math.floor(r() * palette.length)]
        for (let j = 0; j < 8; j++) {
          const a = j * 2.4,
            s = 1.4 + r() * 1.6
          dummy.position.set(x + 0.5 + Math.sin(a) * 1.9, y + h - 4 + j * 0.7, z + Math.cos(a) * 1.8)
          dummy.scale.set(s, s * 1.37, s)
          dummy.rotation.y = a
          dummy.updateMatrix()
          crowns.setMatrixAt(index, dummy.matrix)
          crowns.setColorAt(index++, color.clone().multiplyScalar(0.64 + r() * 0.54))
        }
      }
    crowns.castShadow = true
    world.add(crowns)
  }
  if (plan.layout === 'kettle')
    birches([
      [-21, 50],
      [32, 76],
      [27, 89],
      [-38, 148],
      [-43, 164],
      [23, 190],
      [-28, 202],
      [-52, 194],
    ])
  if (plan.layout === 'breakwater') {
    // The outer mole bends toward the channel light.
    for (let i = 0; i < 59; i++) {
      const x = -45 + 2.7 * i,
        n = 444 - 1.65 * i - 0.009 * i * i
      box(world, stone, x, 0.6, -n, 4 + r(), 4 + r(), 9).rotation.y = -0.56
      for (const s of [-1, 1]) {
        const rock = box(world, iron, x, 0, -n + s * 5, 3 + r() * 2, 3 + r(), 3 + r() * 3)
        rock.rotation.set(r(), r(), r())
      }
    }
    const x = 111,
      z = -318
    rod(world, stone, V(x, -2, z), V(x, 4, z), 8, 6)
    rod(world, red, V(x, 4, z), V(x, 16, z), 3.6, 2.4)
    rod(world, cream, V(x, 9, z), V(x, 12, z), 3.32, 2.94)
    rod(world, iron, V(x, 16, z), V(x, 17, z), 3.8)
    rod(world, cream, V(x, 17, z), V(x, 20, z), 2.1)
    rod(world, red, V(x, 20, z), V(x, 22, z), 3, 0.18)
    for (const [x, n] of [
      [-67, 311],
      [-48, 342],
      [-27, 364],
    ])
      cottage(x, n, 0.86, 0.72)
  }
  if (plan.layout === 'home' || plan.layout === 'lastlight') {
    const dusk = plan.layout === 'lastlight'
    if (dusk) glass.emissive.set('#ffad4b')
    // Two shingled wings, a glazed upper story and an open veranda.
    const g = dusk ? cottage(24, 476, 1.45, -0.18, cream, iron) : cottage(19, 560, 1.45, -0.18, cream, iron)
    if (dusk) {
      // The ninth green lies across the porch from the finishing flag.
      const green = addMesh(world, new T.SphereGeometry(1, 40, 14), paint('#92b943'), -12, 20, -455)
      green.scale.set(19, 2.25, 15)
      rod(world, cream, V(-14, 22, -456), V(-14, 27, -456), 0.085)
      box(world, red, -13, 26.45, -456, 2, 1, 0.15)
    }
    for (const s of [-1, 1]) {
      box(g, cream, s * 9, 1, 0, 6.4, 9, 9)
      box(g, iron, s * 9, 6, 0, 7, 5, 5).rotation.x = Math.PI / 4
      for (const a of [-1, 1]) {
        box(g, red, s * 9, 6.5, a * 2.48, 7.5, 0.47, 6.2).rotation.x = a * 0.62
        box(g, glass, s * 9 + a * 1.4, 3, 4.53, 1.84, 2.69, 0.21)
      }
    }
    box(g, stone, 0, -2, 6, 25, 4.7, 4)
    for (let j = 0; j < 9; j++) box(g, stone, 0, -0.21 - j * 0.44, 8 + j * 0.48, 5.3, 1.08, 0.68)
    for (const s of [-1, 1])
      for (let j = 0; j < 8; j++)
        addMesh(g, new T.IcosahedronGeometry(1.43, 1), paint('#305332'), s * (4 + j * 1.2), -1.5, 8.43)
    box(g, red, 0, 4.6, 6, 25, 0.38, 4.5).rotation.x = 0.19
    for (let i = -6; i <= 6; i++) box(g, cream, i * 2, 0.85, 7.7, 0.25, 6.7, 0.31)
    for (let i = 0; i < 3; i++) box(g, cream, 0, 0.54 + i * 0.37, 7.7, 24, 0.11, 0.13)
    box(g, cream, 0, 9, 0, 3, 5, 3)
    box(g, glass, 0, 10.5, 0, 3.1, 1.3, 3.1)
    addMesh(g, new T.ConeGeometry(3.1, 3, 4), red, 0, 12.8, 0).rotation.y = Math.PI / 4
    rod(g, iron, V(0, 14, 0), V(0, 18, 0), 0.09)
    box(g, red, 1.2, 17.25, 0, 2.4, 1.35, 0.07)
    if (dusk)
      birches([
        [-36, 458],
        [-7, 484],
        [51, 485],
        [67, 456],
        [-58, 295],
        [-68, 201],
      ])
    else
      birches([
        [-17, 550],
        [50, 556],
        [-29, 532],
        [-116, 368],
      ])
  }
  if (plan.layout === 'hayfield') {
    cottage(41, 177, 1.12, -0.38)
    cottage(71, 194, 0.86, -0.57, cream)
    const silo = site(55, 181)
    rod(silo, stone, V(0, -6, 0), V(0, 17, 0), 4, 4, 20)
    addMesh(silo, new T.SphereGeometry(4.02, 18, 12), iron, 0, 17, 0)
    for (let j = 1; j < 6; j++) rod(silo, iron, V(0, j * 3, 0), V(0, j * 3 + 0.16, 0), 4.06, 4.06, 20)
    birches([
      [-72, 175],
      [-59, 197],
      [92, 169],
      [88, 320],
      [-6, 355],
      [22, 438],
    ])
    const hay = paint('#dc973c')
    for (let i = 0; i < 46; i++) {
      const n = 33 + r() * 288,
        x = plan.at(n).x + (i % 2 ? 1 : -1) * (40 + r() * 49)
      const g = site(x, n)
      g.rotation.y = r() * 3
      rod(g, hay, V(-1.7, 1.28, 0), V(1.7, 1.28, 0), 1.58, 1.58, 18).castShadow = true
      for (const s of [-1, 1]) rod(g, wood, V(s, 1.28, 0), V(s + 0.08, 1.28, 0), 1.6, 1.6, 18)
    }
    const wall = new T.InstancedMesh(cube, stone, 320)
    const obj = new T.Object3D()
    for (let i = 0; i < 160; i++) {
      const x = (i - 80) * 1.47,
        n = 185 + 0.14 * x
      for (let k = 0; k < 2; k++) {
        obj.position.set(x + 0.53 * k, height(x, -n) - 1.4 + 1.08 * k, -n)
        obj.scale.set(1.5, 1.42 + r() * 0.28, 2.8 + r() * 0.45)
        obj.rotation.set(r() * 0.18, 0.12 + r() * 0.15, r() * 0.12)
        obj.updateMatrix()
        wall.setMatrixAt(i * 2 + k, obj.matrix)
      }
    }
    wall.castShadow = true
    world.add(wall)
  }
  if (plan.layout === 'bog') {
    cottage(34, 194, 1.45, -0.52)
    cottage(-85, 268, 1, 0.4)
    cottage(-26, 489, 0.85, 0.27)
    for (const [x, n] of [
      [-27, 101],
      [26, 101],
      [-30, 354],
      [42, 348],
    ]) {
      for (let i = -6; i <= 6; i++) {
        box(world, wood, x, 0.44, -n + i * 2, 2.4, 0.29, 1.96)
        if (!(i % 2)) for (const s of [-1, 1]) box(world, iron, x + s, 1, -n + i * 2, 0.22, 3, 0.22)
      }
      box(world, red, x, 1.9, -n, 2, 3, 3)
      box(world, cream, x, 3.43, -n, 2.6, 0.29, 3.6)
    }
  }
  if (plan.layout === 'quarry') {
    // Abandoned stiff-leg derrick and a stack of split paving blocks.
    const g = site(-12, 110)
    g.scale.setScalar(0.68)
    for (const s of [-1, 1]) {
      rod(g, wood, V(-9, -14, 8 * s), V(0, 21, 0), 0.52, 0.35)
      rod(g, iron, V(-13, -14, 11 * s), V(0, 23, 0), 0.09)
    }
    rod(g, wood, V(0, -9, 0), V(0, 24, 0), 0.72, 0.5)
    rod(g, wood, V(0, 2, 0), V(13, 15, -3), 0.57, 0.33)
    rod(g, iron, V(0, 23, 0), V(13, 15, -3), 0.12)
    rod(g, iron, V(13, 15, -3), V(13, 8, -3), 0.075)
    addMesh(g, new T.TorusGeometry(0.51, 0.13, 6, 16, 5), iron, 13, 7.55, -3)
    for (let i = 0; i < 6; i++) box(g, iron, 0, 2 + 4 * i, 0, 1.55, 0.45, 1.55)
    for (const side of [-1, 1])
      for (let j = 0; j < 49; j++) {
        const n = 23 + j * 3.2,
          x = n * 0.16 + side * (29 + r() * 4)
        box(world, stone, x, height(x, -n) - 5, -n, 3 + r() * 3, 10 + r() * 4, 3 + r()).rotation.y = r() * 0.3
      }
  }
  if (plan.layout === 'landing' || plan.layout === 'lastlight') {
    const distant = plan.layout === 'lastlight'
    const dx = distant ? 103 : 0,
      dz = distant ? -120 : 0
    // Fishing stages sit above high water, with their own pilings.
    for (const [u, v, a] of [
      [83, 333, 0.2],
      [98, 351, -0.38],
      [88, 372, 0.15],
      [115, 367, -0.42],
    ]) {
      const x = u + dx,
        z = dz - v
      const dock = cottage(x, -z, 1.06, a, u === 98 ? cream : red)
      dock.position.y = 4.5
      box(dock, wood, 0, -0.32, 0, 19, 0.65, 13)
      for (const i of [-8, -4, 0, 4, 8]) for (const k of [-5, 5]) box(dock, wood, i, -2.9, k, 0.54, 7, 0.54)
      for (let j = 0; j < 4; j++) {
        box(dock, wood, -6 + 1.6 * j, 0.58, 5.3, 1.46, 1.15, 1.43)
        box(dock, iron, -6 + 1.6 * j, 0.6, 5.3, 0.21, 1.2, 1.48)
      }
    }
    box(world, wood, 94 + dx, 3.6, dz - 319, 44, 0.73, 4)
    for (let j = 0; j < 12; j++)
      for (const s of [-1, 1]) box(world, iron, 73 + dx + j * 3.8, 2, dz - 319 + s * 1.85, 0.41, 5.3, 0.41)
    for (let j = 0; j < 25; j++) {
      const x = 68 + dx + r() * 76,
        z = dz - 245 - r() * 62
      rod(world, j % 2 ? cream : red, V(x, -0.2, z), V(x, 1.1, z), 0.61, 0.33)
      rod(world, iron, V(x, 1, z), V(x, 2, z), 0.08)
    }
  }
  if (plan.layout === 'ebb') {
    fishingBoat(world, 74, -227, true)
    for (let i = 0; i < 33; i++) {
      const x = -145 + 9 * i,
        z = -580 - 0.1 * x
      box(world, wood, x, 8, z, 9.2, 1, 4.2).rotation.y = 0.1
      for (const k of [-1, 1]) {
        box(world, wood, x, 3, z + k * 1.45, 0.58, 11, 0.62)
        box(world, iron, x, 8.7, z + k * 1.4, 9.2, 0.31, 0.26).rotation.y = 0.1
        rod(world, wood, V(x, 1, z + k), V(x + 9, 7, z + k - 0.9), 0.27)
      }
    }
    cottage(-113, 245, 1.1, 0.56)
  }

  if (plan.layout === 'blowdown') {
    const bark = paint('#53341f'),
      end = paint('#d59651'),
      moss = paint('#5e742c')
    for (const [x, n, dx, dz] of [
      [-4, 210, -17, -11],
      [49, 242, 22, -12],
      [-66, 335, -23, 4],
      [-1, 173, -19, -18],
      [-72, 408, -22, -10],
    ]) {
      const a = V(x, height(x, -n) + 1, -n),
        b = V(x + dx, height(x + dx, -n + dz) + 0.36, -n + dz)
      rod(world, bark, a, b, 1.23, 0.28, 9).castShadow = true
      rod(world, end, b, b.clone().lerp(a, 0.035), 0.31, 0.34)
      for (let j = 0; j < 16; j++) {
        const stem = a.clone().lerp(b, r() * 0.15)
        const tip = a.clone().add(V(r() * 6 - 3, r() * 5, r() * 7 - 3))
        rod(world, bark, stem, tip, 0.52, 0.085, 6)
        const branch = a.clone().lerp(b, 0.22 + 0.76 * r())
        rod(world, bark, branch, branch.clone().add(V(-2, r() * 3, 4 * r() - 2)), 0.21, 0.036)
      }
    }
    const rock = new T.DodecahedronGeometry(1)
    for (let i = 0; i < 150; i++) {
      const n = 293 + r() * 152,
        x = (n < 351 ? -12 : -21) + 7 * (r() > 0.5 ? 1 : -1) + 4 * Math.sin(n * 0.12) + r() * 3 - 1.5
      const size = 0.44 + r() * 1.7,
        y = height(x, -n)
      addMesh(world, rock, i % 3 ? stone : moss, x, y, -n).scale.set(size, 0.84 * size, 1.3 * size)
    }
    birches([
      [-87, 400],
      [-8, 411],
      [58, 235],
    ])
  }
  if (plan.layout === 'staircase') {
    // The other side of the chasm, seen from the bluff above.
    const chip = paint('#91be4d'),
      dune = paint('#94833e'),
      spruce = paint('#163d35')
    for (const [x, z, w, h, m] of [
      [83, -360, 29, 21, dune],
      [74, -358, 19, 15, chip],
      [91, -363, 12, 11, chip],
      [62, -365, 6, 4, cream],
    ]) {
      const y = m === dune ? 10 : 11
      addMesh(world, new T.SphereGeometry(1, 26, 12), m, x, y, z).scale.set(w, m === dune ? 1.7 : 1.1, h)
    }
    for (let i = 0; i < 23; i++) {
      const x = 48 + r() * 64,
        z = -374 - r() * 9
      const y = 10 + r() * 6
      rod(world, wood, V(x, 7, z), V(x, y + 8, z), 0.42)
      for (let j = 0; j < 3; j++)
        rod(world, spruce, V(x, y + 2 * j, z), V(x, y + 9 + 3 * j, z), 3.2 - 0.59 * j, 0.1, 7)
    }
    rod(world, cream, V(86, 11, -358), V(86, 16, -358), 0.095)
    box(world, red, 87, 15.5, -358, 2, 1.14, 0.13)
  }
  if (plan.layout === 'glass') {
    birches([
      [-42, 175],
      [-55, 181],
      [-24, 213],
      [4, 224],
      [23, 222],
      [44, 213],
      [57, 204],
      [75, 185],
      [86, 137],
      [-92, 119],
      [62, 50],
      [-81, 67],
    ])
  }
  // Collapse static landmark boxes by material into instanced draws.
  if (batchedBoxes.length) {
    world.updateMatrixWorld(true)
    const byMaterial = new Map()
    for (const mesh of batchedBoxes) {
      let list = byMaterial.get(mesh.material)
      if (!list) {
        list = []
        byMaterial.set(mesh.material, list)
      }
      list.push(mesh)
    }
    for (const [material, list] of byMaterial) {
      const instanced = new T.InstancedMesh(cube, material, list.length)
      instanced.castShadow = true
      for (let i = 0; i < list.length; i++) {
        instanced.setMatrixAt(i, list[i].matrixWorld)
        list[i].parent?.remove(list[i])
      }
      instanced.instanceMatrix.needsUpdate = true
      instanced.computeBoundingSphere()
      world.add(instanced)
    }
  }
}
