import { sceneTexture } from './scene-texture.js'
import { buildValley } from './valley.js'
import { eveningSky } from './dusk.js'
import { glacialPond } from './glacial-pond.js'
import { fishingBoat, sounding, sunbeams } from './atlantic-life.js'
import { impactSpray, surfSound } from './bellows.js'
import { landmarks } from './landmarks.js'
import { isNarrows } from './narrows.js'
import { schooner, rescueStation } from './schooner.js'
import * as T from 'three'
import { TAU, V, addMesh, geometry, paint, rod, random } from './geometry.js'
import { buildLand, granite } from './cove-land.js'
import { addOcean, surfChart, seaSpray } from './cove-water.js'
import { spruceGrove, fescue, beachRoses } from './cove-plants.js'

function skyline(world, bay, inland, sunset) {
  const clouds = sceneTexture('/golf/squall.webp', '#93bcd4')
  clouds.colorSpace = T.SRGBColorSpace
  clouds.wrapS = T.MirroredRepeatWrapping
  const sky = addMesh(
    world,
    new T.SphereGeometry(2550, 48, 24),
    new T.MeshBasicMaterial({
      map: clouds,
      side: T.BackSide,
      fog: false,
      toneMapped: false,
      depthWrite: false,
    }),
  )
  const { position, uv } = sky.geometry.attributes
  // Longitude zero faces the flag. Mirror successive panels at the side
  // horizons so the sky continues around the player on the return putt.
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i)
    if (sunset) {
      // The three-to-one cloud painting spans 120 degrees here. Its lower
      // edge sits below the horizon and its rain shaft stays off the tee.
      const elevation = (uv.getY(i) - 0.5) * Math.PI
      uv.setXY(i, 2.605 - (u - 0.75) * 3, 0.069 + 1.72 * elevation)
      continue
    }
    const v = (uv.getY(i) - 0.5) * 9.3
    // Reserve the top of the artwork for the extra elevation in portrait.
    const longitude = 2.46 - (u - 0.75) * 6
    const edge = longitude - Math.round(longitude)
    const blend = 1 - T.MathUtils.smoothstep(Math.abs(edge), 0, 0.32)
    // Bend the cloud bank across panel joins in the side-on swing view.
    const skyU = longitude + blend * (0.084 * Math.sin(4 * v) - 0.026 * Math.cos(8 * v))
    const skyV = v + edge * blend * 0.77
    uv.setXY(i, skyU, skyV < 0.6 ? skyV : 1 - 0.4 * Math.exp(-2.5 * (skyV - 0.6)))
  }
  sky.renderOrder = -2
  const r = random(133)
  for (let layer = 0; layer < 3; layer++) {
    const p = [],
      idx = [],
      radius = (bay ? 760 : 420) + layer * 175
    const steps = 360
    for (let i = 0; i <= steps; i++) {
      const a = (i * TAU) / steps
      const x = Math.sin(a) * radius,
        z = -Math.cos(a) * radius
      const y =
        (inland ? 53 + layer * 20 + 17 * Math.sin(7 * a) : 7) +
        layer * 6 +
        9 * Math.sin(a * 13 - layer * 3) +
        8 * Math.cos(a * 19 + layer * 8) +
        2 * Math.sin(a * 65) +
        r() * 2.6 -
        (a > 0.36 && a < 1.25 ? 15 : 0)
      p.push(x, inland ? -780 : -2, z, x, Math.max(-1, y), z)
      const k = i * 2
      if (i) idx.push(k - 2, k, k - 1, k - 1, k, k + 1)
    }
    addMesh(
      world,
      geometry(p, idx),
      new T.MeshBasicMaterial({
        color: (sunset ? ['#665372', '#946a7b', '#c38c86'] : ['#436777', '#658897', '#9fafb1'])[layer],
        side: T.DoubleSide,
        toneMapped: false,
        fog: false,
      }),
    )
  }
  return sky
}

function station(world, terrain) {
  const beacon = new T.Group()
  if (terrain) {
    beacon.position.set(10, terrain.height(10, -191), -191)
    beacon.rotation.y = Math.PI + 0.57
  } else beacon.position.set(78, 8.7, -216)
  world.add(beacon)
  const chalk = paint('#ffefca'),
    roof = paint('#bd4125'),
    iron = paint('#182730')
  chalk.emissive.set('#9e8d6a')
  roof.emissive.set('#692214')
  function tower(y, h, a, b, mat) {
    rod(beacon, mat, V(0, y, 0), V(0, y + h, 0), a, b, 18)
  }
  tower(-4, 26, 4.7, 2.53, chalk)
  tower(9, 3.7, 3.65, 3.34, roof)
  tower(21, 1.3, 2.7, 3.35, chalk)
  tower(22.3, 0.45, 3.55, 3.55, iron)
  tower(22.75, 1, 2.4, 2.4, iron)
  tower(23.75, 2.45, 1.97, 1.97, new T.MeshBasicMaterial({ color: '#fff5ba', toneMapped: false }))
  tower(26.2, 2.6, 2.7, 0.27, roof)
  tower(28.8, 1.9, 0.12, 0.12, iron)
  for (let i = 0; i < 12; i++) {
    const x = Math.cos((i * TAU) / 12),
      z = Math.sin((i * TAU) / 12)
    rod(beacon, iron, V(2 * x, 23.7, 2 * z), V(2 * x, 26.3, 2 * z), 0.12)
    rod(beacon, iron, V(3.4 * x, 22.7, 3.4 * z), V(3.4 * x, 24, 3.4 * z), 0.064)
  }
  addMesh(beacon, new T.TorusGeometry(3.4, 0.09, 6, 24), iron, 0, 24, 0).rotation.x = Math.PI / 2
  for (let i = 0; i < 3; i++)
    addMesh(beacon, new T.BoxGeometry(0.89, 1.64, 0.45), iron, 0, 5 + i * 6, 3.92 - i * 0.49)
  for (const [x, z] of [
    [-12, 1],
    [-19, 4],
    [11, -3],
  ]) {
    if (terrain) {
      addMesh(beacon, new T.BoxGeometry(8, 9, 6), paint('#796450'), x, -7, z)
      for (const side of [-1, 1]) {
        addMesh(beacon, new T.BoxGeometry(1.1, 1.6, 0.2), iron, x + side * 2.35, 3, z - 3)
        addMesh(beacon, new T.BoxGeometry(1.35, 3, 0.2), roof, x, 1.55, z - 3)
      }
    }
    addMesh(beacon, new T.BoxGeometry(8, 8, 6), chalk, x, 1, z)
    addMesh(beacon, new T.BoxGeometry(1.2, 4, 1.2), roof, x + 2.3, 5, z)
    for (const s of [-1, 1]) {
      addMesh(beacon, new T.BoxGeometry(9, 0.55, 4.5), roof, x, 5.65, z + s * 1.72).rotation.x = s * 0.62
      addMesh(beacon, new T.BoxGeometry(1, 1.55, 0.16), iron, x + s * 2.5, 3.3, z + 3)
    }
  }
}

function gulls(world) {
  const wing = new T.MeshBasicMaterial({ color: '#fff7df', side: T.DoubleSide, toneMapped: false })
  const flock = []
  for (let i = 0; i < 7; i++) {
    const bird = new T.Group()
    world.add(bird)
    for (const s of [-1, 1]) {
      const g = geometry(
        [0, 0, 0.24, 0, 0, -0.22, s * 0.58, 0.17, 0, s * 0.64, 0.18, -0.24, s * 1.3, 0, 0.19],
        [0, 1, 2, 1, 3, 2, 2, 3, 4],
      )
      addMesh(bird, g, wing)
    }
    flock.push(bird)
  }
  return (time) =>
    flock.forEach((bird, i) => {
      const t = time * 0.073 + i * 0.068 + (i < 4 ? 0.14 : 2.6)
      bird.position.set(
        22 + 46 * Math.sin(t),
        21 + 2 * Math.sin(i * 5 + t * 3),
        -91 + 27 * Math.cos(t) + i * 2,
      )
      bird.rotation.y = -Math.PI / 2 + t
      bird.rotation.z = 0.22 * Math.cos(2 * t)
      bird.children.forEach(
        (w, j) => (w.rotation.z = (j ? 1 : -1) * (0.06 + 0.29 * Math.sin(time * 5 + i) ** 3)),
      )
    })
}

export function buildCove(world, hole, terrain, grass, puttingLab) {
  if (terrain.plan?.alpine) return buildValley(world, hole, terrain, grass)
  const bay = isNarrows(hole)
  const dusk = hole.layout === 'lastlight'
  const sunOffset = { value: new T.Vector2(0.24, 0.057) }
  const sky = skyline(world, bay || terrain.plan, terrain.plan && !terrain.plan.shore, dusk)
  const plan = terrain.plan
  if (plan?.storm) sky.material.color.lerp(new T.Color('#8796ac'), plan.storm)
  if (dusk) eveningSky(sky.material, sunOffset)
  else if (plan?.gold) {
    sky.material.onBeforeCompile = (shader) => {
      shader.uniforms.warm = { value: plan.gold }
      shader.fragmentShader =
        'uniform float warm;\n' +
        shader.fragmentShader.replace(
          '#include <colorspace_fragment>',
          `
        #include <colorspace_fragment>
        float light=dot(gl_FragColor.rgb,vec3(.25,.55,.2));
        vec3 dusk=mix(vec3(.25,.16,.38),vec3(1.,.53,.27),smoothstep(.14,.78,light));
        dusk+=vec3(.29,.31,.21)*smoothstep(.73,1.,light);
        gl_FragColor.rgb=mix(gl_FragColor.rgb,dusk,warm);
      `,
        )
    }
  }
  const chart = surfChart()
  const uniforms = { t: { value: 0 }, breeze: { value: new T.Vector2() }, ball: { value: V() } }
  const rim = buildLand(world, hole, terrain, grass, uniforms.t, puttingLab)
  if (hole.layout === 'glass') granite(world, [], chart, [], plan, uniforms.t)
  if (!terrain.plan || terrain.plan.shore)
    granite(
      world,
      rim,
      chart,
      terrain.plan
        ? (terrain.plan.stacks ?? [])
        : bay
          ? [
              [9, -29, 7, 8],
              [14, -40, 5, 4],
              [-9, -72, 10, 8],
              [-21, -113, 7, 5],
              [2, -176, 12, 7],
              [17, -186, 8, 4],
              [36, -211, 6, 3],
              [49, -224, 10, 6],
              [92, -160, 23, 16],
              [117, -170, 14, 8],
              [140, -207, 11, 6],
              [70, -289, 11, 6],
              [88, -341, 16, 10],
              [96, -329, 7, 5],
              [123, -391, 12, 7],
              [245, -412, 54, 20],
            ]
          : undefined,
      plan,
      uniforms.t,
    )
  const dispose =
    terrain.plan && !terrain.plan.shore
      ? () => chart.texture.dispose()
      : addOcean(world, chart, uniforms.t, plan, sunOffset)
  if (terrain.plan?.shore)
    seaSpray(
      world,
      uniforms,
      random(407),
      terrain.plan.stacks.map(([x, z, w]) => [x - w * 0.63, z, 4.7]),
    )
  if (!terrain.plan)
    seaSpray(
      world,
      uniforms,
      random(912),
      bay
        ? [
            [8, -34, 5],
            [-8, -77, 4],
            [-17, -109, 4],
            [10, -172, 4],
            [32, -213, 5],
            [39, -225, 5],
            [63, -292, 5],
            [84, -333, 5],
          ]
        : undefined,
    )
  if (plan?.impact) impactSpray(world, uniforms, plan.impact)
  const sound = hole.layout === 'bellows' ? surfSound() : null
  let start
  spruceGrove(world, terrain, hole, uniforms)
  fescue(world, terrain, hole, uniforms)
  beachRoses(world, terrain, uniforms, hole)
  if (hole.layout === 'keeper') station(world, terrain)
  if (terrain.plan) landmarks(world, terrain)
  else if (!bay) station(world)
  else rescueStation(world, terrain)
  if (dusk) {
    // Distant turf and rock receive the same evening air as the horizon.
    world.traverse(({ material }) => {
      if (material?.isShaderMaterial) {
        material.defines.DUSK = 1
      }
    })
  }
  const pond = hole.layout === 'glass' ? glacialPond(world, uniforms.t) : null
  const beams = hole.layout === 'blowdown' ? sunbeams(world, uniforms.t) : null
  const whale = hole.layout === 'whale' ? sounding(world) : null
  const boat = hole.layout === 'landing' ? fishingBoat(world, 114, -258) : null
  const sunset = dusk ? lastLight(world, sunOffset) : null
  const sail = sunset
    ? schooner(world, 112, -383, true)
    : bay
      ? schooner(world)
      : hole.layout === 'breakwater'
        ? schooner(world, 44, -240)
        : null
  const animateBirds = terrain.plan && !terrain.plan.shore ? () => {} : gulls(world)
  return {
    dispose() {
      dispose()
      sound?.dispose()
      pond?.()
    },
    update(time, wind, camera, ball, finish) {
      uniforms.ball.value.copy(ball)
      sky.position.copy(camera.position)
      // Keep the disc and its reflection together inside a narrow tee view.
      if (dusk) sunOffset.value.x = 0.24 * T.MathUtils.smoothstep(camera.aspect, 0.54, 1.65)
      start ??= time
      time -= start
      uniforms.t.value = time
      sound?.update(time)
      uniforms.breeze.value.set(Math.sin(wind.heading), -Math.cos(wind.heading)).multiplyScalar(wind.mph / 15)
      animateBirds(time)
      sail?.(time)
      sunset?.(time, finish)
      boat?.(time)
      whale?.(time)
      beams?.(time)
    },
  }
}

// The lamp and its narrow cone revolve together over the sound. The
// sun follows the camera translation like the cloud dome behind it.
function lastLight(world, sunOffset) {
  const head = new T.Group()
  world.add(head)
  head.position.set(45, 0, -250)
  station(head)
  const lantern = new T.Group()
  head.add(lantern)
  lantern.position.set(78, 33.7, -216)
  const light = new T.MeshBasicMaterial({
    color: '#ffeda8',
    transparent: true,
    opacity: 0.105,
    depthWrite: false,
  })
  addMesh(lantern, new T.ConeGeometry(7, 112, 22, 1, true), light, 56, 0, 0).rotation.z = Math.PI / 2
  return (time, finish = 0) => {
    lantern.rotation.y = time * 0.74
    sunOffset.value.y = 0.057 - finish * 0.2
  }
}
