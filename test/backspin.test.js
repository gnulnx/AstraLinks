import test from 'node:test'
import assert from 'node:assert/strict'
import { distance, stormbreak } from '../src/golf/course.js'
import { newRound, takeShot, sampleShot } from '../src/golf/round.js'
import { traceRoll } from '../src/golf/roll.js'
import { GolfTable } from '../server/golf-table.js'

function shot(spin) {
  const round = newRound(stormbreak)
  round.wind.mph = 0
  return takeShot(stormbreak, round, { club: 2, power: 0.92, aim: 0, spin })
}
test('Stop checks a hop and Spin reverses it with identical carry', () => {
  const normal = shot(),
    stop = shot('stop'),
    spin = shot('spin')
  assert.deepEqual(normal.air.end, stop.air.end)
  assert.deepEqual(normal.air.end, spin.air.end)
  assert.ok(normal.to.z < normal.air.end.z - 5)
  assert.ok(distance(stop.to, stop.air.end) < 1)
  assert.ok(spin.to.z > spin.air.end.z + 2)
  const at = (ms) => sampleShot(spin, spin.air.fraction + ms / spin.duration)
  assert.ok(at(165).hop > 0.15)
  assert.ok(at(330).z < spin.air.end.z)
  assert.ok(at(580).z > at(330).z)
  assert.deepEqual(sampleShot(spin, 1), spin.to)
})
test('soft lies absorb spin and the water penalty remains in force', () => {
  const h = stormbreak.holes[0]
  for (const p of [
    { x: -27, z: -163 },
    { x: -43, z: -152 },
    { x: 0, z: -61 },
  ]) {
    const hit = (spin) =>
      traceRoll(h, { height: () => 1 }, h.tee, p, { x: 0, z: -1 }, 90, { peak: 29, travel: 1 }, spin)
    assert.deepEqual(hit('spin'), hit('none'))
    assert.deepEqual(hit('stop'), hit('none'))
  }
})
test('LAN validates the option before consuming a stroke and shares the path', () => {
  const table = new GolfTable()
  table.course = stormbreak
  table.start()
  table.round.wind.mph = 0
  const input = { type: 'swing', match: table.match, turn: 0, club: 2, power: 0.92, aim: 0, spin: 'spin' }
  assert.equal(table.command(0, { ...input, spin: 'invalid' }), false)
  assert.equal(table.command(0, { ...input, club: 5 }), false)
  assert.ok(table.command(0, input))
  assert.deepEqual(table.snapshot([true, true]).shot, shot('spin'))
})
