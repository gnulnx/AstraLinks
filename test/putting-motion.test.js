import assert from 'node:assert/strict'
import test from 'node:test'
import { arrowMotion, arrowOpacity } from '../src/golf/map.js'

test('moving arrows run at 70% speed over a second at common refresh rates', () => {
  for (const hz of [30, 60, 90, 120]) {
    const motion = arrowMotion()
    let time, draws = 0
    for (let frame = 0; frame <= hz; frame++) {
      const now = 200000 + frame * 1000 / hz
      if (motion.due(now)) {
        time = motion.advance(now)
        draws++
      }
    }
    assert.equal(draws, 31, hz + ' Hz including the initial paint')
    assert.ok(Math.abs(time - .7) < 1e-10)
  }
})

test('a stall or hidden tab advances by at most 50ms without catch-up or rewind', () => {
  const motion = arrowMotion()
  assert.equal(motion.advance(0), 0)
  const afterStall = motion.advance(350)
  assert.ok(Math.abs(afterStall - .035) < 1e-10)
  assert.equal(motion.advance(350), afterStall)
  assert.equal(motion.advance(349), afterStall)
  assert.ok(Math.abs(motion.advance(390) - .063) < 1e-10)
  assert.ok(Math.abs(motion.advance(60000) - .098) < 1e-10)
  assert.equal(motion.due(60001), false)
})

test('arrows fade symmetrically to invisible at the wrap and stay solid mid-travel', () => {
  assert.equal(arrowOpacity(0), 0)
  assert.equal(arrowOpacity(1), 0)
  assert.ok(arrowOpacity(.01) < .01)
  assert.equal(arrowOpacity(.1), .5)
  assert.equal(arrowOpacity(.5), 1)
  for (let i = 1; i <= 50; i++) {
    const t = i / 100
    assert.ok(arrowOpacity(t) >= arrowOpacity(t - .01))
    assert.ok(Math.abs(arrowOpacity(t) - arrowOpacity(1 - t)) < 1e-12)
  }
})
