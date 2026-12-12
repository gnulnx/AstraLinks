import * as T from 'three'

const TAU = 2 * Math.PI
const V = (x, y, z) => new T.Vector3(x, y, z)
const clamp = T.MathUtils.clamp
function random(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'))
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  return texture
}
function addMesh(group, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  group.add(mesh)
  return mesh
}
const paint = color => new T.MeshStandardMaterial({ color, roughness: 0.83 })
function ellipsoid(group, material, x, y, z, sx, sy, sz) {
  const mesh = addMesh(group, new T.SphereGeometry(1, 20, 14), material, x, y, z)
  mesh.scale.set(sx, sy, sz)
  return mesh
}
function rod(group, material, a, b, r1, r2 = r1, sides = 12) {
  const delta = b.clone().sub(a)
  const mesh = addMesh(group, new T.CylinderGeometry(r2, r1, delta.length(), sides), material)
  mesh.position.copy(a).lerp(b, 0.5)
  mesh.quaternion.setFromUnitVectors(V(0, 1, 0), delta.normalize())
  return mesh
}
function geometry(points, indices, colors, uvs) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  g.setIndex(indices)
  if (colors) g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  if (uvs) g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2))
  g.computeVertexNormals()
  return g
}
export { TAU, V, clamp, random, canvasTexture, addMesh, paint, ellipsoid, rod, geometry }
