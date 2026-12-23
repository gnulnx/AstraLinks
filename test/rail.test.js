import test from 'node:test'
import assert from 'node:assert/strict'
import { track, coach, trainAt, trainPeriod, trainPhase, flyoverTrainMs } from '../src/golf/rail.js'

test('the entire train stays on the trestle, reaches both buffers and returns continuously', () => {
  const half = coach.roof.width / 2
  const length = (track.count - 1) * track.spacing
  const first = trainAt(0),
    last = trainAt(trainPeriod / 2)
  assert.ok(first.x - half - track.west < 1)
  assert.ok(track.east - (last.x + length + half) < 1)
  assert.equal(Math.abs(first.vx) + Math.abs(last.vx), 0)
  assert.equal(trainAt(flyoverTrainMs(0.6)).x, last.x)
  assert.equal(trainPhase(-1), trainPeriod - 1)
  let prev = first
  for (let t = 4; t <= trainPeriod * 2; t += 4) {
    const { x, vx } = trainAt(t)
    assert.ok(x - half >= track.west && x + length + half <= track.east)
    assert.ok(Math.abs(x - prev.x) < 0.081)
    assert.ok(Math.abs((x - prev.x) * 250 - (vx + prev.vx) / 2) < 0.0001)
    prev = { x, vx }
  }
  assert.deepEqual(prev, first)
})
