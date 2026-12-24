import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Ray, Triangle, Vector3 } from 'three'
import { buildLand } from '../src/golf/cove-land.js'
import { greenRead, practiceGreen, starts } from '../src/golf/green-read.js'
import { timberfallFull, tidelineFull, lie } from '../src/golf/course.js'
import { createTerrain } from '../src/golf/terrain.js'
import { puttYards, traceRoll } from '../src/golf/roll.js'

// Read the same triangles the GPU interpolates, independently of the height
// function used by the HUD and ball. Only keep faces near the hole pin.
function meshHeight(hole, terrain, puttingLab = false, radius = 22) {
  const world = new Group()
  buildLand(world, hole, terrain, null, { value: 0 }, puttingLab)
  const { pin } = hole
  const cell = 2
  const buckets = new Map()
  for (const mesh of world.children.filter((m) => m.geometry?.hasAttribute('cut'))) {
    const { index, attributes } = mesh.geometry
    const vertex = (i) => new Vector3().fromBufferAttribute(attributes.position, index.getX(i))
    for (let i = 0; i < index.count; i += 3) {
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2)
      const cx = (a.x + b.x + c.x) / 3, cz = (a.z + b.z + c.z) / 3
      if (Math.hypot(cx - pin.x, cz - pin.z) >= radius) continue
      const tri = new Triangle(a, b, c)
      const minX = Math.floor(Math.min(a.x, b.x, c.x) / cell)
      const maxX = Math.floor(Math.max(a.x, b.x, c.x) / cell)
      const minZ = Math.floor(Math.min(a.z, b.z, c.z) / cell)
      const maxZ = Math.floor(Math.max(a.z, b.z, c.z) / cell)
      for (let gx = minX; gx <= maxX; gx++) {
        for (let gz = minZ; gz <= maxZ; gz++) {
          const k = gx + ',' + gz
          let list = buckets.get(k)
          if (!list) {
            list = []
            buckets.set(k, list)
          }
          list.push(tri)
        }
      }
    }
  }
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0)), hit = new Vector3()
  return (x, z) => {
    ray.origin.set(x, 80, z)
    const list = buckets.get(Math.floor(x / cell) + ',' + Math.floor(z / cell)) || []
    for (const { a, b, c } of list) if (ray.intersectTriangle(a, b, c, true, hit)) return hit.y
    assert.fail('No visible turf at ' + x + ', ' + z)
  }
}

test('the six visible putting lines agree with the physics and the HUD', () => {
  const terrain = createTerrain(practiceGreen)
  const visible = meshHeight(practiceGreen, terrain, true, 16)
  const { pin } = practiceGreen
  for (const { name, ball, feet } of starts) {
    const read = greenRead(ball, pin, terrain.height)
    const mesh = greenRead(ball, pin, visible)
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(read.breaks[i] - mesh.breaks[i]) < .4, name)
    const d = feet / 3
    const dx = (pin.x - ball.x) / d, dz = (pin.z - ball.z) / d
    for (let i = 0; i <= 40; i++) {
      const x = ball.x + dx * d * i / 40, z = ball.z + dz * d * i / 40
      assert.ok(Math.abs(terrain.height(x, z) - visible(x, z)) * 36 < .25, name)
    }
    if (name === 'Sweeper') {
      const reach = puttYards(d, read.inches / 36)
      const drift = height => {
        const { to } = traceRoll(practiceGreen, { ...terrain, height }, ball, ball, { x: dx, z: dz }, reach)
        return ((to.z - pin.z) * dx - (to.x - pin.x) * dz) * 36
      }
      assert.ok(drift(terrain.height) < 0)
      assert.ok(Math.abs(drift(terrain.height) - drift(visible)) < 1)
    }
  }
})

test('all 36 Tideline and Timberfall green footprints and perimeter fixtures match physics within 0.85 inches', () => {
  // H10: Scan the complete playable green footprint (including offset greens like Stormbreak Cove)
  // plus all 7 Review 2 regression perimeter coordinates across the two eighteen-hole courses.
  const regressionFixtures = {
    'Stormbreak Cove': [[-27.8, -150]],
    'The Looking Glass': [
      [21.85, -198.65],
      [21.9, -198.4],
      [21.95, -198.2],
    ],
    'The Kettle': [[2.3, -178.4]],
    'Quarry Road': [[-31, -390.25]],
    'Keeper’s Back': [[45.65, -337]],
    'Home Sound': [[5.85, -519.6]],
    'The Narrows': [[44.15, -378.2]],
  }
  for (const hole of [...tidelineFull.holes, ...timberfallFull.holes]) {
    const terrain = createTerrain(hole)
    const visible = meshHeight(hole, terrain, false, 52)
    const { pin } = hole
    let maxErrIn = 0
    let worst = null
    let samples = 0
    for (let dx = -44; dx <= 44; dx += 0.5) {
      for (let dz = -44; dz <= 44; dz += 0.5) {
        const x = pin.x + dx, z = pin.z + dz
        if (lie(hole, { x, z }) !== 'Green' || terrain.landEdge(x, z) <= 0.1) continue
        const errIn = Math.abs(terrain.height(x, z) - visible(x, z)) * 36
        if (errIn > maxErrIn) {
          maxErrIn = errIn
          worst = { x, z }
        }
        samples++
      }
    }
    assert.ok(samples > 2500, hole.name + ' sampled too few green points: ' + samples)
    assert.ok(
      maxErrIn < 0.85,
      `${hole.name}: max green mesh height error ${maxErrIn.toFixed(3)} in at (${worst.x}, ${worst.z}) exceeded 0.85 in`,
    )
    for (const [fx, fz] of regressionFixtures[hole.name] || []) {
      assert.equal(lie(hole, { x: fx, z: fz }), 'Green', `${hole.name} fixture (${fx}, ${fz}) should be on Green`)
      const errIn = Math.abs(terrain.height(fx, fz) - visible(fx, fz)) * 36
      assert.ok(
        errIn < 0.85,
        `${hole.name} fixture (${fx}, ${fz}) error ${errIn.toFixed(3)} in exceeded 0.85 in`,
      )
    }
  }
})

test('ocean vertex shader fades displacement cleanly to 0 at near/skirt seam boundaries (M4)', () => {
  // Mirror the exact GLSL seamFade formula from src/golf/cove-water.js
  const smoothstep = (e0, e1, x) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)
  }
  const seamFade = (x, z) =>
    (1 - smoothstep(205, 246, Math.abs(x))) * (1 - smoothstep(315, 354, Math.abs(z + 268)))
  for (const z of [-626, -450, -268, -100, 90]) {
    assert.equal(seamFade(250, z), 0)
    assert.equal(seamFade(-250, z), 0)
  }
  for (const x of [-250, -120, 0, 120, 250]) {
    assert.equal(seamFade(x, -626), 0)
    assert.equal(seamFade(x, 90), 0)
  }
  // Full wave amplitude preserved across playable coastal waters
  assert.equal(seamFade(0, -200), 1)
  assert.equal(seamFade(100, -400), 1)
})
