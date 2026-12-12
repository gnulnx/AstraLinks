import assert from 'node:assert/strict'
import test from 'node:test'
import { blankHole } from '../src/golf/course.js'
import { newRound, takeShot } from '../src/golf/round.js'
import { CENTER, puttMeter, swingTiming } from '../src/golf/swing.js'

function stroke(yards, elapsed) {
  const meter = puttMeter(yards, 24)
  return swingTiming({ phase: 'power', start: 0, meter }, elapsed)
}

test('half of the putter backswing delivers the requested pace and preserves the return position', () => {
  for (const yards of [0.24, 0.72, 5, 12, 18, 23]) {
    const meter = puttMeter(yards, 24)
    const { power, pull, position } = stroke(yards, 675)
    assert.equal(pull, meter.suggested)
    assert.equal(position, CENTER + (1 - CENTER) / 2)
    assert.equal(power, yards / 24)
    assert.equal(stroke(yards, 1350).power, meter.maximum)
    const down = swingTiming({ phase: 'strike', start: 675, power, pull, meter }, 675)
    assert.equal(down.position, position)
  }
  assert.equal(puttMeter(28, 24).suggested, 1)
  assert.equal(stroke(28, 1350).power, 1)
  assert.equal(swingTiming({ phase: 'power', start: 0 }, 675).power, 0.5 ** 1.4)
})

test('the same early release sinks a tap-in but leaves a long putt short', () => {
  const hole = blankHole(1)
  hole.pin.z = -12
  const course = { holes: [hole] }
  function play(yards, ms) {
    const r = newRound(course)
    r.players[0].ball = { x: 0, z: hole.pin.z + yards }
    takeShot(course, r, { aim: 0, club: 5, power: stroke(yards, ms).power })
    return r.stage
  }
  assert.equal(play(0.72, 600), 'card')
  assert.equal(play(12, 600), 'play')
  assert.equal(play(12, 675), 'card')
  assert.equal(play(0.72, 810), 'card')
  assert.equal(play(12, 810), 'play')
})
