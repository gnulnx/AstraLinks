import { BufferAttribute, BufferGeometry } from 'three'
import { addMesh, geometry } from './geometry.js'

// Share normals along the seams, then split the grid so the renderer can
// cull distant bands and update only the ground touched by a shot.
export function addGround(world, material, columns, positions, indices, { bank, cut, uv }) {
  const grid = geometry(positions, indices, null, uv)
  const { position, normal } = grid.attributes
  const stride = columns + 1
  const rows = position.count / stride - 1
  const band = 40
  for (let start = 0; start < rows; start += band) {
    const length = Math.min(rows - start, band)
    const first = start * stride
    const end = first + (length + 1) * stride
    const g = new BufferGeometry()
    // Keep positions in full precision. A 16-bit normal has 1/32767 resolution.
    const normals = new Int16Array((end - first) * 3)
    for (let i = 0; i < normals.length; i++) normals[i] = Math.round(normal.array[first * 3 + i] * 32767)
    g.setAttribute('position', new BufferAttribute(position.array.slice(first * 3, end * 3), 3))
    g.setAttribute('normal', new BufferAttribute(normals, 3, true))
    if (uv) g.setAttribute('uv', new BufferAttribute(grid.attributes.uv.array.slice(first * 2, end * 2), 2))
    if (bank?.length)
      g.setAttribute('bank', new BufferAttribute(new Float32Array(bank.slice(first * 2, end * 2)), 2))
    if (cut)
      g.setAttribute('cut', new BufferAttribute(new Uint16Array(cut.slice(first * 4, end * 4)), 4, true))
    const Index = end - first >= 65535 ? Uint32Array : Uint16Array
    const local = new Index(length * columns * 6)
    const offset = start * columns * 6
    for (let i = 0; i < local.length; i++) local[i] = indices[offset + i] - first
    g.setIndex(new BufferAttribute(local, 1))
    g.computeBoundingSphere()
    g.computeBoundingBox()
    const mesh = addMesh(world, g, material)
    mesh.userData.playingSurface = true
    mesh.receiveShadow = !!cut
  }
  grid.dispose()
}

export function linksBounds(hole) {
  const bounds = [
    hole.tee,
    ...(hole.fairway ?? []),
    hole.pin,
    ...hole.water,
    ...hole.bunkers,
    ...hole.trees,
    ...(hole.terrain ?? []),
  ]
  return {
    xmin: Math.min(-222, ...bounds.map((p) => p.x - (p.rx || 0) - 135)),
    xmax: Math.max(222, ...bounds.map((p) => p.x + (p.rx || 0) + 135)),
    zmin: Math.min(...bounds.map((p) => p.z - (p.rz || 0))) - 175,
    zmax: Math.max(88, ...bounds.map((p) => p.z + 100)),
  }
}

export function buildLinksGround(world, terrain, material, { xmin, xmax, zmin, zmax }) {
  const nx = Math.ceil((xmax - xmin) / 2.75),
    nz = Math.ceil((zmax - zmin) / 2.75)
  const points = [],
    uv = [],
    indices = []
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = xmin + (i / nx) * (xmax - xmin),
        z = zmin + (j / nz) * (zmax - zmin)
      points.push(x, terrain.height(x, z), z)
      uv.push(i / nx, 1 - j / nz)
      if (i < nx && j < nz) {
        const a = j * (nx + 1) + i
        indices.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2)
      }
    }
  }
  addGround(world, material, nx, points, indices, { uv })
}
