import * as T from 'three'
import { sampleShot } from './round.js'
import { V, addMesh, random, TAU } from './geometry.js'

// Screen-sized ink rim keeps the white ball distinct over whitecaps and sand.
// The short ribbon samples the same arc as the LAN replay, even at low fps.
export function shotEffects(world, height) {
  const rim = addMesh(
    world,
    new T.SphereGeometry(1, 24, 12),
    new T.MeshBasicMaterial({
      color: '#112d39',
      side: T.BackSide,
      transparent: true,
      opacity: 0.79,
      depthWrite: false,
    }),
  )
  const segments = 20
  const ribbon = new T.PlaneGeometry(1, 1, 1, segments)
  const trail = addMesh(
    world,
    ribbon,
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: `varying float a;void main(){a=uv.y;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying float a;void main(){gl_FragColor=vec4(1.,.905,.62,.77*a*a);}`,
    }),
  )
  trail.frustumCulled = false
  const splash = new T.Group()
  const r = random(416),
    drops = new T.BufferGeometry(),
    droplets = []
  for (let i = 0; i < 96; i++) {
    const a = r() * TAU,
      v = 1.3 + r() * 5
    droplets.push(V(v * Math.cos(a), 2 + r() * 8, v * Math.sin(a)))
  }
  const spray = new T.Float32BufferAttribute(new Float32Array(droplets.length * 3), 3)
  drops.setAttribute('position', spray)
  const mist = new T.Points(drops, new T.PointsMaterial({ color: '#f3fff6', size: 0.18, transparent: true }))
  splash.add(mist)
  const ripple = addMesh(
    splash,
    new T.RingGeometry(0.89, 1, 40),
    new T.MeshBasicMaterial({ color: '#fffbeb', side: T.DoubleSide, transparent: true, depthWrite: false }),
  )
  ripple.rotation.x = -Math.PI / 2
  world.add(splash)
  const p = V(),
    prev = V(),
    right = V(),
    view = V()
  return (camera, ball, shot, f) => {
    const seconds = shot?.water ? (f * shot.duration - shot.water.contact) / 1000 : -1
    splash.visible = seconds >= 0
    if (splash.visible) {
      splash.position.set(shot.to.x, height(shot.to.x,shot.to.z) + 0.46, shot.to.z)
      droplets.forEach(({ x, y, z }, i) =>
        spray.setXYZ(i, x * seconds, (y - 13 * seconds) * seconds, z * seconds),
      )
      spray.needsUpdate = true
      ripple.scale.setScalar(0.15 + seconds * 5.4)
      ripple.material.opacity = mist.material.opacity = Math.max(0, 1 - seconds / 0.64)
    }
    ball.visible = !splash.visible
    rim.visible = !!shot && ball.visible && !((shot.reaction?.sunk || shot.highlight?.sunk) && f * shot.duration > (shot.reaction?.at ?? shot.duration) - 45)
    rim.scale.setScalar(0.082 * ball.scale.x * 1.24)
    rim.position.copy(ball.position)
    trail.visible =
      !!shot?.air && f * shot.duration < (shot.water?.contact ?? shot.reaction?.roll ?? shot.duration) * shot.air.fraction
    if (!trail.visible) return
    const pos = ribbon.attributes.position
    prev.copy(ball.position)
    view.subVectors(camera.position, prev)
    for (let i = 0; i <= segments; i++) {
      const u = i / segments
      const b = sampleShot(shot, f - (u * 235) / shot.duration)
      p.set(b.x, (b.y ?? height(b.x, b.z)) + 0.089, b.z)
      if (i === 0) right.setFromMatrixColumn(camera.matrixWorld, 0)
      else right.subVectors(p, prev).cross(view).normalize()
      right.multiplyScalar(0.046 * ball.scale.x * (1 - u))
      pos.setXYZ(2 * i, p.x - right.x, p.y - right.y, p.z - right.z)
      pos.setXYZ(2 * i + 1, p.x + right.x, p.y + right.y, p.z + right.z)
      prev.copy(p)
    }
    pos.needsUpdate = true
  }
}
