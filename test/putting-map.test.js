import assert from 'node:assert/strict'
import test from 'node:test'
import { cupUpView } from '../src/golf/map.js'

const pin = { x: 21, z: -394 }
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≠ ${expected}`)

test('Cup up centers the hole above the ball from every side of the green', () => {
  for (const yards of [0.2, 6, 18]) {
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8
      const ball = { x: pin.x + yards * Math.sin(angle), z: pin.z + yards * Math.cos(angle) }
      const view = cupUpView(ball, pin, 190, 246)
      near(view.x(pin), 95)
      near(view.x(ball), 95)
      near(view.y(pin), 33)
      near(view.y(ball), 213)

      // A point to the golfer's right must land on the same pixel as the rotated terrain.
      const right = { x: pin.x + Math.cos(angle), z: pin.z - Math.sin(angle) }
      const x = right.x * view.scale + view.ox - view.size / 2
      const y = right.z * view.scale + view.oz - view.size / 2
      near(view.x(right), 95 + x * Math.cos(view.rotation) - y * Math.sin(view.rotation))
      near(view.y(right), 123 + x * Math.sin(view.rotation) + y * Math.cos(view.rotation))
      assert.ok(view.x(right) > view.x(pin))
    }
  }
})

test('A long miss stays on the map without flipping the view during the roll', () => {
  const ball = { x: pin.x + 6, z: pin.z }
  const miss = { x: pin.x - 10, z: pin.z + 4 }
  const view = cupUpView(ball, pin, 190, 246, miss)
  assert.equal(view.rotation, cupUpView(ball, pin, 190, 246).rotation)
  assert.ok(view.y(miss) > 0 && view.y(miss) < view.y(pin))
  assert.ok(view.y(pin) < view.y(ball) && view.y(ball) < 246)
  assert.ok(view.x(miss) > 0 && view.x(miss) < 190)
})
