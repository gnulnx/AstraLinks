import assert from 'node:assert/strict'
import test from 'node:test'
import { bearing, lie } from '../src/golf/course.js'
import { greenRead, offsetInches, practiceGreen, starts } from '../src/golf/green-read.js'
import { createTerrain } from '../src/golf/terrain.js'
import { clubs, newRound, playingDistance, takeShot } from '../src/golf/round.js'

test('green read uses the golfer’s left and right, and separates rise from cross slope', () => {
  const a = { x: 0, z: 0 }, b = { x: 0, z: -10 }
  const height = (x, z) => -.025 * x - .05 * z
  const up = greenRead(a, b, height)
  assert.equal(up.feet, 30)
  assert.equal(up.inches, 18)
  assert.equal(up.grade, 5)
  assert.ok(up.breaks.every(n => Math.abs(n - 2.5) < 1e-8))
  const down = greenRead(b, a, height)
  assert.equal(down.grade, -5)
  assert.ok(down.breaks.every(n => Math.abs(n + 2.5) < 1e-8))
  assert.deepEqual(greenRead(a, a, height).breaks, [0, 0, 0])
})

test('aim offset is a straight projection at the cup, with no value facing away', () => {
  assert.equal(Math.round(offsetInches(24, Math.PI / 60)), 15)
  assert.equal(Math.round(offsetInches(24, -Math.PI / 60)), -15)
  assert.equal(offsetInches(24, Math.PI / 2), null)
  assert.equal(offsetInches(24, Math.PI), null)
})

test('all six starting putts are on one green and makeable at suggested pace', () => {
  const course = { holes: [practiceGreen] }
  const { height } = createTerrain(practiceGreen)
  const pin = practiceGreen.pin
  assert.equal(starts.length, 6)
  assert.equal(new Set(starts.map(s => JSON.stringify(s.ball))).size, starts.length)
  for (const { name, ball, feet } of starts) {
    assert.equal(lie(practiceGreen, ball), 'Green')
    const read = greenRead(ball, pin, height)
    assert.ok(Math.abs(read.feet - feet) < 1e-6)
    if (name === 'Double break') assert.ok(read.breaks[0] < -2 && read.breaks[2] > 2)
    const power = playingDistance(feet / 3, read.inches / 36, clubs[5]) / clubs[5].yards
    let sunk = false
    for (let half = -30; half <= 30 && !sunk; half++) {
      const round = newRound(course)
      round.players[0].ball = { ...ball }
      takeShot(course, round, { club: 5, power, aim: bearing(ball, pin) + half * Math.PI / 360 })
      sunk = round.players[0].done
    }
    assert.ok(sunk, name)
  }
})
