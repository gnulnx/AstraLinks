import test from 'node:test'
import assert from 'node:assert/strict'
import { blankHole, distance, bearing, stormbreak, tideline, lie } from '../src/golf/course.js'
import { clubs, range, newRound, sampleShot, takeShot } from '../src/golf/round.js'
import { traceRoll } from '../src/golf/roll.js'

const h = blankHole(1)
const flat = { height: () => 0 }
const forward = { x: 0, z: -1 }
const center = { x: 0, z: -100 }
function roll(hole, point, peak, height = flat.height) {
  return traceRoll(hole, { height }, hole.tee, point, forward, 100, { travel: 1, peak })
}
test('equal carries bury a steep shot, release a shallow one and slow on entering sand', () => {
  const sand = { ...h, bunkers: [{ ...center, rx: 10, rz: 10 }] }
  const steep = distance(center, roll(sand, center, 42).to)
  const shallow = distance(center, roll(sand, center, 18).to)
  const fair = distance(center, roll(h, center, 18).to)
  const entry = { x: 0, z: -87 }
  const through = distance(entry, roll(sand, entry, 18).to)
  assert.ok(steep < 0.15)
  assert.ok(shallow > 1 && shallow < fair * 0.4)
  assert.ok(through > 3 && through < 5)
  assert.ok(fair > 8)
})
test('rough grabs a landing ball and penalizes woods more than wedges', () => {
  const rough = { x: -32, z: -100 }
  assert.equal(lie(h, rough), 'Rough')
  assert.ok(distance(rough, roll(h, rough, 18).to) < distance(center, roll(h, center, 18).to) * 0.35)
  assert.ok(range(h, rough, clubs[0]) < 0.8 * range(h, center, clubs[0]))
  assert.ok(range(h, rough, clubs[4]) > 0.8 * range(h, center, clubs[4]))
})
test('a ball can slow on a rise, reverse and settle below the crest', () => {
  const result = roll(h, center, 18, (_x, z) => Math.max(0, -z - 94) * 0.4)
  assert.ok(Math.min(...result.path.map((p) => p.z)) < -102)
  assert.ok(result.to.z > -94)
})
test('a sidehill green breaks a straight putt and replays the same curve over LAN', () => {
  const hole = stormbreak.holes[0],
    r = newRound(stormbreak)
  r.wind = { heading: Math.PI / 2, mph: 10 }
  takeShot(stormbreak, r, { club: 2, aim: (-6 * Math.PI) / 180, power: 0.86 })
  const from = r.players[0].ball
  const shot = takeShot(stormbreak, r, { club: 5, aim: bearing(from, hole.pin), power: 0.27 })
  assert.equal(r.stage, 'play')
  const wire = JSON.parse(JSON.stringify(shot))
  const mid = sampleShot(wire, 0.5)
  const { x, z } = shot.to
  const offset =
    Math.abs((x - from.x) * (mid.z - from.z) - (z - from.z) * (mid.x - from.x)) / distance(from, shot.to)
  assert.ok(offset > 0.1)
  assert.deepEqual(mid, sampleShot(shot, 0.5))
  assert.deepEqual(sampleShot(wire, 1), r.players[0].ball)
})
test('pace matters even on a perfectly straight putt', () => {
  const from = { x: 0, z: -290 }
  const hit = (yards) => traceRoll(h, flat, from, from, forward, yards, null)
  assert.ok(hit(10.4).sunk)
  assert.ok(!hit(9).sunk)
  assert.ok(!hit(14).sunk)
})
test('Hayfield gives a running drive a long downslope ride', () => {
  const c = { holes: [tideline.holes[5]] },
    r = newRound(c)
  r.wind = { heading: Math.PI / 2, mph: 8 }
  const s = takeShot(c, r, {
    club: 0,
    aim: bearing(c.holes[0].tee, c.holes[0].pin) - (7 * Math.PI) / 180,
    power: 1,
  })
  assert.ok(distance(s.air.end, s.to) > 45)
  assert.ok(distance(s.air.end, s.to) < 95)
})
