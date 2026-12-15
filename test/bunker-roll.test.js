import test from 'node:test'
import assert from 'node:assert/strict'
import { bearing, lie, tidelineFull } from '../src/golf/course.js'
import { newRound, sampleShot, takeShot } from '../src/golf/round.js'
import { playbackFraction } from '../src/golf/swing.js'

test('a wedge that stops almost immediately in sand still plays through its roll', () => {
  const hole = tidelineFull.holes[1]
  const course = { holes: [hole] }
  const round = newRound(course)
  const from = { x: -43.333333333333336, z: -228.66666666666666 }
  const aim = bearing(from, hole.pin)
  round.players[0].ball = from
  round.players[0].strokes = 1
  round.wind = { mph: 12, heading: aim + Math.PI / 2 }
  const shot = takeShot(course, round, { aim, club: 4, power: 0.26, timing: 0, spin: 'spin' })
  const { air, to, duration } = shot
  assert.equal(lie(hole, air.end), 'Bunker')
  assert.equal(lie(hole, to), 'Bunker')
  // Include a saved shot with only the stop recorded, even if new shots keep both points.
  for (const s of [shot, { ...shot, path: [to] }]) {
    assert.deepEqual(sampleShot(s, air.fraction), air.end)
    const mid = sampleShot(s, (1 + air.fraction) / 2)
    for (const k of ['x', 'z']) assert.ok(Math.abs(mid[k] - (air.end[k] + to[k]) / 2) < 1e-9)
    for (let ms = 0; ms < duration; ms += 1000 / 60) {
      const p = sampleShot(s, playbackFraction(s, ms))
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.z))
    }
    assert.deepEqual(sampleShot(s, 1), to)
  }
})
