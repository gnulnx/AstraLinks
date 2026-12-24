import { BufferAttribute, BufferGeometry } from 'three'
import { teeRadius, sandRadius } from './cove.js'

// The grass shader only compares these four distances near 1. Reserve plenty
// of interpolation range while storing them as normalized unsigned shorts.
export const CUT_RANGE = 16
const pack = (value) => Math.round(Math.min(CUT_RANGE, value) * (65535 / CUT_RANGE))

export function writeCuts(out, offset, hole, terrain, x, z) {
  let sand = 3
  for (const bunker of hole.bunkers) sand = Math.min(sand, sandRadius(x, z, bunker))
  out[offset] = pack(teeRadius(x, z))
  out[offset + 1] = pack(terrain.apronRadius(x, z))
  out[offset + 2] = pack(terrain.greenRadius(x, z))
  out[offset + 3] = pack(sand)
}

// Resolve the full roll before the first bounce. The coarse mesh is for the
// distance. Up close, sample the same height field as the ball and both feet.
// Each shared edge is divided identically by its two faces, even across chunks.
function refine(mesh, hole, terrain, bounds) {
  const source = mesh.geometry
  if (!source.boundingBox) source.computeBoundingBox()
  const { min, max } = source.boundingBox
  const { left, right, near, far } = bounds
  if (min.x > right || max.x < left || min.z > far || max.z < near) return
  const { height, plan } = terrain
  const { position, normal, cut, bank, uv } = source.attributes
  const indices = source.index.array
  const faces = [],
    replaced = [],
    edges = new Map()
  let p = position.array,
    count = position.count
  const texture = []
  function split(a, b) {
    const i = a * 3,
      j = b * 3
    const dx = Math.abs(p[i] - p[j]),
      dz = Math.abs(p[i + 2] - p[j + 2])
    const span = Math.max(dx, dz)
    if (span <= 0.25) return 0
    const x = (p[i] + p[j]) / 2,
      z = (p[i + 2] + p[j + 2]) / 2
    // Ease back to the coarse grid in the outer six yards.
    let d = Math.max(left - x - dx / 2, x - right - dx / 2, near - z - dz / 2, z - far - dz / 2)
    if (d <= 0 && bounds.sections) {
      // A long diagonal on a downhill hole can travel a hundred yards.
      // Detail its path without filling the entire enclosing rectangle.
      d = Infinity
      for (const s of bounds.sections) {
        d = Math.min(
          d,
          Math.max(s.left - x - dx / 2, x - s.right - dx / 2, s.near - z - dz / 2, z - s.far - dz / 2),
        )
        if (d <= -6) break
      }
    }
    if (d > 0 || span <= 0.25 + Math.max(0, 6 + d) * 0.8) return 0
    const key = Math.min(a, b) * 0x1000000 + Math.max(a, b)
    const cached = edges.get(key)
    if (cached !== undefined) return cached
    const y = height(x, z)
    // A short, nearly planar edge already follows the survey within 0.18 in.
    if (span <= 1.5 && Math.abs(y - (p[i + 1] + p[j + 1]) / 2) < 0.005) {
      edges.set(key, 0)
      return 0
    }
    const k = count++
    edges.set(key, k)
    if (p.length < 3 * count) {
      const next = new Float32Array(p.length + Math.max(1536, 3 * (k - position.count)))
      next.set(p)
      p = next
    }
    p[3 * k] = x
    p[3 * k + 1] = y
    p[3 * k + 2] = z
    if (uv) {
      const component = (v, c) =>
        v < position.count ? uv.array[2 * v + c] : texture[2 * (v - position.count) + c]
      for (let c = 0; c < 2; c++) texture.push((component(a, c) + component(b, c)) / 2)
    }
    return k
  }
  function distanceSq(a, b) {
    return (p[3 * a] - p[3 * b]) ** 2 + (p[3 * a + 2] - p[3 * b + 2]) ** 2
  }
  // Two split edges leave a quadrilateral. Use its shorter diagonal.
  function pair(a, b, c, ab, bc, level) {
    triangle(b, bc, ab, level)
    if (distanceSq(a, bc) < distanceSq(ab, c)) {
      triangle(a, ab, bc, level)
      triangle(a, bc, c, level)
    } else {
      triangle(a, ab, c, level)
      triangle(c, ab, bc, level)
    }
  }
  function triangle(a, b, c, depth) {
    if (depth >= 9) {
      faces.push(a, b, c)
      return false
    }
    const level = depth + 1
    const ab = split(a, b),
      bc = split(b, c),
      ca = split(c, a)
    if (!ab && !bc && !ca) {
      if (depth) faces.push(a, b, c)
      return false
    }
    if (ab && bc && ca) {
      triangle(a, ab, ca, level)
      triangle(b, bc, ab, level)
      triangle(c, ca, bc, level)
      triangle(ab, bc, ca, level)
    } else if (ab && bc) pair(a, b, c, ab, bc, level)
    else if (bc && ca) pair(b, c, a, bc, ca, level)
    else if (ca && ab) pair(c, a, b, ca, ab, level)
    else if (ab) {
      triangle(a, ab, c, level)
      triangle(ab, b, c, level)
    } else if (bc) {
      triangle(b, bc, a, level)
      triangle(bc, c, a, level)
    } else {
      triangle(c, ca, b, level)
      triangle(ca, a, b, level)
    }
    return true
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3
    if (
      Math.max(p[a], p[b], p[c]) < left ||
      Math.min(p[a], p[b], p[c]) > right ||
      Math.max(p[a + 2], p[b + 2], p[c + 2]) < near ||
      Math.min(p[a + 2], p[b + 2], p[c + 2]) > far
    )
      continue
    if (triangle(indices[i], indices[i + 1], indices[i + 2], 0)) replaced.push(i)
  }
  if (!replaced.length) return
  const next = new BufferGeometry()
  const Index = count >= 65535 ? Uint32Array : Uint16Array
  const index = new Index(indices.length - replaced.length * 3 + faces.length)
  let dst = 0
  for (let i = 0, j = 0; i < indices.length; i += 3) {
    if (replaced[j] === i) {
      j++
      continue
    }
    index[dst++] = indices[i]
    index[dst++] = indices[i + 1]
    index[dst++] = indices[i + 2]
  }
  index.set(faces, dst)
  next.setIndex(new BufferAttribute(index, 1))
  next.setAttribute('position', new BufferAttribute(p.slice(0, 3 * count), 3))
  function extend(name, attr) {
    if (!attr) return
    const data = new attr.array.constructor(count * attr.itemSize)
    data.set(attr.array)
    next.setAttribute(name, new BufferAttribute(data, attr.itemSize, attr.normalized))
    return data
  }
  const normals = extend('normal', normal)
  const masks = extend('cut', cut)
  const banks = extend('bank', bank)
  if (uv) extend('uv', uv).set(texture, 2 * position.count)
  for (let k = position.count; k < count; k++) {
    const x = p[3 * k],
      y = p[3 * k + 1],
      z = p[3 * k + 2]
    if (masks) writeCuts(masks, 4 * k, hole, terrain, x, z)
    if (banks) {
      banks[2 * k] = plan.margin?.(x, -z) ?? 100
      banks[2 * k + 1] = y - (plan.level?.(x, -z) ?? 0)
    }
    const nx = height(x - 0.1, z) - height(x + 0.1, z),
      nz = height(x, z - 0.1) - height(x, z + 0.1)
    const scale = (normal.normalized ? 32767 : 1) / Math.hypot(nx, 0.2, nz)
    normals[3 * k] = nx * scale
    normals[3 * k + 1] = 0.2 * scale
    normals[3 * k + 2] = nz * scale
  }
  next.computeBoundingSphere()
  next.computeBoundingBox()
  mesh.geometry = next
  source.dispose()
}

function around({ x, z }) {
  return { left: x - 9, right: x + 9, near: z - 9, far: z + 9 }
}

function include(bounds, { x, z }) {
  bounds.left = Math.min(bounds.left, x - 9)
  bounds.right = Math.max(bounds.right, x + 9)
  bounds.near = Math.min(bounds.near, z - 9)
  bounds.far = Math.max(bounds.far, z + 9)
}

function rollBounds(shot) {
  const bounds = around(shot.to)
  const landing = shot.air?.end ?? shot.from
  include(bounds, landing)
  for (const p of shot.path) include(bounds, p)
  if (bounds.right - bounds.left > 24 && bounds.far - bounds.near > 24) {
    let section = around(landing)
    bounds.sections = [section]
    for (const p of shot.path) {
      include(section, p)
      if (section.right - section.left > 24 || section.far - section.near > 24) {
        section = around(p)
        bounds.sections.push(section)
      }
    }
    include(section, shot.to)
  }
  return bounds
}

export function surfaceDetail(world, hole, terrain) {
  const meshes = world.children.filter((m) => m.userData.playingSurface)
  let previous, lastX, lastZ
  return (ball, shot) => {
    const point = shot?.to ?? ball
    if ((!shot || shot === previous) && point.x === lastX && point.z === lastZ) return
    // A replay or a reconnect can open directly in flight, with no tee frame.
    if (shot && (ball.x !== lastX || ball.z !== lastZ)) {
      const origin = around(ball)
      for (const mesh of meshes) refine(mesh, hole, terrain, origin)
    }
    previous = shot
    lastX = point.x
    lastZ = point.z
    const bounds = shot ? rollBounds(shot) : around(point)
    for (const mesh of meshes) refine(mesh, hole, terrain, bounds)
  }
}
