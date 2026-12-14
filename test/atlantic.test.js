import test from 'node:test'
import assert from 'node:assert/strict'
import { bearing, lie, tidelineBack, tidelineFull } from '../src/golf/course.js'
import { takeShot, newRound, nextHole } from '../src/golf/round.js'
import { createTerrain } from '../src/golf/terrain.js'

// Angle relative to the pin, club index and power percent, in an 8 mph crosswind.
const lines = {
  landing: [
    [-11, 0, 84],
    [-4, 3, 97],
    [-9, 5, 5],
  ],
  ebb: [
    [-11, 0, 86],
    [13, 1, 89],
    [-3, 2, 82],
    [-10, 5, 5],
  ],
  cathedral: [
    [-10, 0, 79],
    [-3, 1, 91],
    [-14, 5, 10],
  ],
  whale: [
    [-6, 1, 82],
    [-5, 3, 64],
    [-18, 5, 2],
  ],
  bellows: [[-4, 2, 79]],
  blowdown: [
    [10, 0, 86],
    [-2, 1, 80],
  ],
  staircase: [
    [-12, 0, 66],
    [-18, 2, 91],
    [-4, 2, 65],
    [-18, 5, 3],
  ],
  glass: [
    [-3, 1, 83],
    [-14, 5, 6],
  ],
  lastlight: [
    [-14, 0, 78],
    [-2, 0, 84],
    [-1, 5, 11],
  ],
}
test('Back nine plays through to the final scorecard with a playable line on every hole', () => {
  const c = structuredClone(tidelineBack),
    r = newRound(c)
  assert.equal(tidelineFull.holes.length, 18)
  assert.deepEqual(
    c.holes.map((h) => h.layout),
    Object.keys(lines),
  )
  for (const h of c.holes) {
    assert.equal(c.holes[r.hole], h)
    r.wind = { heading: Math.PI / 2, mph: 8 }
    for (const [angle, club, power] of lines[h.layout]) {
      const aim = bearing(r.players[0].ball, h.pin) + (angle * Math.PI) / 180
      const shot = takeShot(c, r, { aim, club, power: power / 100 })
      assert.ok(shot && !shot.water, h.layout)
    }
    assert.deepEqual(r.players[0].ball, h.pin, h.layout)
    assert.equal(r.stage, 'card')
    assert.ok(nextHole(c, r))
  }
  assert.equal(r.stage, 'finished')
  assert.equal(r.players[0].scores.length, 9)
})

test('The ridge has two ocean boundaries and the short carry into the slot costs a stroke', () => {
  const ridge = tidelineBack.holes[3],
    terrain = createTerrain(ridge)
  for (const x of [-55, 55]) {
    assert.equal(lie(ridge, { x, z: -150 }), 'Water')
    assert.equal(terrain.surface(x, -150), 0)
  }
  const c = { holes: [tidelineBack.holes[4]] },
    r = newRound(c)
  r.wind = { heading: 0, mph: 8 }
  assert.ok(takeShot(c, r, { aim: 0, club: 4, power: 1 }).water)
  assert.equal(r.players[0].strokes, 2)
  assert.deepEqual(r.players[0].ball, c.holes[0].tee)
})
