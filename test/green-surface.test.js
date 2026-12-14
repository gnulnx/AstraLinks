import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Ray, Triangle, Vector3 } from 'three'
import { buildLand } from '../src/golf/cove-land.js'
import { greenRead, practiceGreen, starts } from '../src/golf/green-read.js'
import { createTerrain } from '../src/golf/terrain.js'
import { puttYards, traceRoll } from '../src/golf/roll.js'

// Read the same triangles the GPU interpolates, independently of the height
// function used by the HUD and ball. Only keep faces near the practice pin.
function meshHeight(terrain) {
  const world = new Group()
  buildLand(world, practiceGreen, terrain, null, { value: 0 }, true)
  const { pin } = practiceGreen
  const faces = []
  for (const mesh of world.children.filter((m) => m.geometry?.hasAttribute('cut'))) {
    const { index, attributes } = mesh.geometry
    const vertex = (i) => new Vector3().fromBufferAttribute(attributes.position, index.getX(i))
    for (let i = 0; i < index.count; i += 3) {
      const a = vertex(i)
      if (Math.hypot(a.x - pin.x, a.z - pin.z) < 16)
        faces.push(new Triangle(a, vertex(i + 1), vertex(i + 2)))
    }
  }
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0)), hit = new Vector3()
  return (x, z) => {
    ray.origin.set(x, 50, z)
    for (const { a, b, c } of faces) if (ray.intersectTriangle(a, b, c, true, hit)) return hit.y
    assert.fail('No visible turf at ' + x + ', ' + z)
  }
}

test('the six visible putting lines agree with the physics and the HUD', () => {
  const terrain = createTerrain(practiceGreen)
  const visible = meshHeight(terrain)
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
