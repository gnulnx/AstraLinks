import test from 'node:test'
import assert from 'node:assert/strict'
import { blankHole, coastalNine, distance, stormbreak } from '../src/golf/course.js'
import { newRound, sampleShot, setupShot, takeShot } from '../src/golf/round.js'
import { playbackFraction } from '../src/golf/swing.js'
import { createTerrain } from '../src/golf/terrain.js'

const east = Math.PI / 2
function strike(hole, input, mph = 10, heading = east) {
  const course = { holes: [hole] }
  const round = newRound(course)
  round.wind = { mph, heading }
  return takeShot(course, round, { club: 2, power: 0.86, aim: 0, timing: 0, ...input })
}

// Measure in the actual strike frame, independent of launch slow motion and camera timing.
function offsets(shot, point) {
  const x = point.x - shot.from.x, z = point.z - shot.from.z
  const sin = Math.sin(shot.aim), cos = Math.cos(shot.aim)
  return { along: x * sin - z * cos, right: x * cos + z * sin }
}
function close(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' vs ' + expected)
}

test('Stormbreak crosswind starts on the strike line and bends into the original landing and roll', () => {
  const shot = strike(stormbreak.holes[0], { aim: -Math.PI / 30 })
  const end = offsets(shot, shot.air.end)
  // PR #8 baseline for this clean 5 iron, aimed six degrees left.
  close(end.right, 12.64657, 0.00001)
  close(end.along, 140.59300, 0.00001)
  close(shot.duration, 6197.65343, 0.00001)
  close(shot.to.x, -2.02020, 0.00001)
  close(shot.to.z, -151.10368, 0.00001)
  const wire = JSON.parse(JSON.stringify(shot))
  for (const ms of [16, 100, 500, 1200, 2300, 3500, 4600]) {
    const f = playbackFraction(shot, ms)
    const ball = sampleShot(shot, f)
    const { along, right } = offsets(shot, ball)
    const u = along / end.along
    assert.ok(u > 0 && u < 1)
    close(right, end.right * u ** 2 * (2 - u))
    assert.deepEqual(sampleShot(wire, f), ball)
  }
  close(distance(sampleShot(shot, shot.air.fraction), shot.air.end), 0)
  assert.deepEqual(sampleShot(shot, 1), shot.to)
})

test('wind bends both ways relative to a mistimed strike, including short, non-chase shots', () => {
  for (const timing of [-0.6, 0.6]) {
    for (const side of [-1, 1]) {
      const shot = strike(blankHole(1), { aim: 0.4, power: 0.55, club: 4, timing }, 18, side * east)
      assert.equal(shot.air.chase, false)
      assert.notEqual(shot.aim, shot.address)
      const end = offsets(shot, shot.air.end)
      assert.ok(side * end.right > 1)
      for (const [u, drift] of [[0.25, 0.109375], [0.5, 0.375], [0.75, 0.703125]]) {
        const p = offsets(shot, sampleShot(shot, u * shot.air.fraction))
        close(p.along, end.along * u)
        close(p.right, end.right * drift)
      }
    }
  }
})

test('straight winds, putts and old highlight paths retain their original playback', () => {
  const hole = blankHole(1)
  for (const [mph, heading] of [[0, east], [16, 0], [16, Math.PI]]) {
    const shot = strike(hole, {}, mph, heading)
    assert.equal(shot.air.bend, undefined)
    close(sampleShot(shot, shot.air.fraction / 2).x, 0)
  }
  assert.deepEqual(strike(hole, { club: 5 }), strike(hole, { club: 5 }, 0))
  const shot = strike(hole, { club: 4, power: 0.4 })
  const legacy = structuredClone(shot)
  delete legacy.air.bend
  const impact = shot.air.fraction
  close(sampleShot(legacy, impact / 2).x, shot.air.end.x / 2)
  for (const f of [0, impact, (1 + impact) / 2, 1])
    assert.deepEqual(sampleShot(shot, f), sampleShot(legacy, f))
})

test('a bend cannot introduce a ridge or tree hit before the recorded contact', () => {
  const ridge = coastalNine.holes.find((h) => h.name === 'Switchback Quarry')
  const { height } = createTerrain(ridge)
  const aim = setupShot(ridge, ridge.tee, height(ridge.pin.x, ridge.pin.z) - height(ridge.tee.x, ridge.tee.z)).aim
  const drive = { club: 0, power: 1, aim }
  const shot = strike(ridge, drive, 10, aim + east)
  assert.ok(distance(shot.from, shot.air.end) > 230)
  for (let i = 1; i < 200; i++) {
    const p = sampleShot(shot, (i / 200) * shot.air.fraction)
    assert.ok(p.y > height(p.x, p.z))
  }
  const hole = blankHole(1)
  const clear = strike(hole, { club: 0, power: 1 }, 18)
  const tree = { x: -1, z: -9 }
  hole.trees.push(tree)
  const guarded = strike(hole, { club: 0, power: 1 }, 18)
  assert.deepEqual(guarded.air.end, clear.air.end)
  assert.deepEqual(guarded.to, clear.to)
  const nearTree = (s) => sampleShot(s, 0.07 * s.air.fraction)
  assert.ok(distance(nearTree(clear), tree) < 1.45)
  assert.ok(distance(nearTree(guarded), tree) > 1.45)
})
