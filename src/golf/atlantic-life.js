import * as T from 'three'
import { V, rod, paint, addMesh, geometry } from './geometry.js'

export function fishingBoat(world, x, z, beached = false) {
  const boat = new T.Group()
  world.add(boat)
  boat.position.set(x, 0.3, z)
  const blue = paint('#114157'),
    white = paint('#ffebc7'),
    red = paint('#bf4927'),
    glass = paint('#172a35')
  const hull = addMesh(boat, new T.CylinderGeometry(1, 0.76, 2.6, 12), blue)
  hull.scale.set(10.8, 1, 3.4)
  addMesh(boat, new T.CylinderGeometry(1, 1, 0.38, 12), red, 0, 1.26, 0).scale.set(10.9, 1, 3.5)
  addMesh(boat, new T.BoxGeometry(6, 3.6, 4.7), white, 2, 3, 0)
  addMesh(boat, new T.BoxGeometry(6.1, 1.57, 4.8), glass, 2, 3.89, 0)
  addMesh(boat, new T.BoxGeometry(7, 0.42, 5.6), white, 2, 4.96, 0)
  for (const s of [-1, 1])
    for (const i of [-0.87, 1, 3, 4.87]) rod(boat, white, V(i, 3, s * 2.4), V(i, 5, s * 2.4), 0.11)
  rod(boat, white, V(0, 4, 0), V(0, 11, 0), 0.13)
  rod(boat, white, V(-3, 8, 0), V(3, 8, 0), 0.13)
  if (beached) {
    boat.rotation.set(0.41, -0.74, -0.09)
    return
  }
  for (const s of [-1, 1]) {
    addMesh(
      boat,
      geometry([6, 0.1, 0, -36, 0.1, s * 12, -34, 0.1, s * 8, -8, 0.1, s * 2], [0, 1, 2, 0, 2, 3]),
      new T.MeshBasicMaterial({ color: '#d3faff', side: T.DoubleSide, transparent: true, opacity: 0.54 }),
    )
  }
  return (t) => {
    boat.position.set(
      x + 36 * Math.sin(0.038 * t),
      0.35 + 0.18 * Math.sin(t * 1.5),
      z + 23 * Math.cos(0.038 * t),
    )
    boat.rotation.set(0.08 * Math.cos(t), 0.038 * t, 0.026 * Math.cos(t * 0.8))
  }
}

// Only the arcing back, fin and flukes break the surface on a sounding dive.
export function sounding(world) {
  const animal = new T.Group(),
    slate = paint('#22343f')
  world.add(animal)
  addMesh(animal, new T.SphereGeometry(1, 24, 14), slate).scale.set(17, 3.1, 3.5)
  const fin = addMesh(animal, new T.ConeGeometry(1.3, 3.8, 6), slate, -5, 3.4, 0)
  fin.rotation.z = 0.61
  rod(animal, slate, V(-9, 0, 0), V(-21, 0, 0), 2.6, 0.72)
  for (const s of [-1, 1]) {
    const tail = addMesh(animal, new T.SphereGeometry(1, 14, 8), slate, -22, 0, s * 3.7)
    tail.scale.set(2.1, 0.48, 5.2)
    tail.rotation.y = -s * 0.52
  }
  return (time) => {
    const t = time % 24
    animal.position.set(-100 + 4 * t, -1.7 - 0.42 * (t - 4) ** 2, -224)
    animal.rotation.set(0.12, 0.46, -Math.min(1.24, Math.max(0, (t - 3) * 0.31)))
  }
}

export function sunbeams(world, clock) {
  const glow = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { t: clock },
    vertexShader: `
      varying vec2 v;
      void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec2 v; uniform float t;
      void main(){
        float beam=pow(max(0.,sin(v.x*3.1416)),3.)*sin(v.y*3.1416);
        gl_FragColor=vec4(1.,.93,.63,beam*(.063+.023*sin(v.x*29.+t*.32)));
      }`,
  })
  for (const [x, n] of [
    [-61, 399],
    [-37, 369],
    [-49, 383],
    [3, 184],
    [19, 213],
    [-11, 280],
  ]) {
    const light = addMesh(world, new T.CylinderGeometry(2, 11, 76, 36, 1, true), glow, x + 27, 18, -n - 12)
    light.quaternion.setFromUnitVectors(V(0, 1, 0), V(1, 0.48, -0.5).normalize())
  }
  const mist = new T.Group()
  world.add(mist)
  const mat = new T.SpriteMaterial({ transparent: true, opacity: 0.05, depthWrite: false, color: '#caebde' })
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
        diffuseColor.a*=1.-smoothstep(.03,.49,length(vUv-.5));
        #include <opaque_fragment>`,
    )
  }
  mat.defines = { USE_UV: '' }
  for (let j = 0; j < 20; j++) {
    const puff = new T.Sprite(mat)
    puff.position.set(-21 + Math.sin(j) * 3, 4, -354 - 3 * j)
    puff.scale.set(14, 6, 1)
    mist.add(puff)
  }
  return (t) => {
    mist.position.x = Math.sin(t * 0.5) * 1.6
    mist.position.z = Math.sin(t * 0.23) * 3
  }
}
