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

import { railHit } from '../src/golf/ricochet.js'
import { timberfallFull, lie } from '../src/golf/course.js'
import { newRound, takeShot, sampleShot } from '../src/golf/round.js'
import { replayRankedProgress } from '../src/golf/progress.js'
import { sanitizeShot, shotsEqual, splitAndReplayRanked } from '../server/hole-rankings.js'

const h = timberfallFull.holes[3],
  course = { holes: [h] }
const wind = { heading: (-10 * Math.PI) / 180, mph: 18 }
const drive = { club: 0, power: 1, aim: (-11 * Math.PI) / 180, timing: 0, trainMs: 2100 }
function shoot(input = drive) {
  const round = newRound(course, 1, wind)
  const shot = takeShot(course, round, input)
  return { round, shot }
}

test('swept car volumes distinguish faces, roofs, car gaps, underpasses and the deck', () => {
  const x = trainAt(8000).x
  const cross = (x, y) => railHit({ x, y, z: -225 }, { x, y, z: -255 }, 8000, 8100)
  assert.equal(cross(x, 29).part, 'body')
  assert.equal(cross(x, 29).axis, 'z')
  assert.equal(cross(x, 29).sign, 1)
  assert.equal(cross(x, 32), undefined)
  assert.equal(cross(x, 24), undefined)
  assert.equal(cross(x + 6.5, 29), undefined)
  assert.equal(cross(x + 6.5, 26).part, 'deck')
  const roof = railHit({ x, y: 34, z: -240 }, { x, y: 30, z: -240 }, 8000, 8100)
  assert.equal(roof.part, 'roof')
  assert.equal(roof.axis, 'y')
  assert.equal(roof.sign, 1)
  // A paused ball can be struck by the end of a passing car.
  const p = { x: trainAt(4000).x + 4 * track.spacing + 6, y: 29, z: -240 }
  const front = railHit(p, p, 3970, 4030)
  assert.equal(front.axis, 'x')
  assert.ok(front.vx > 0)
})

test('the same real drive hits a coach or the deck depending on the launch time', () => {
  const { round, shot } = shoot()
  const rail = shot.air.rail,
    hit = rail.hits[0]
  assert.equal(hit.car, 4)
  assert.equal(hit.part, 'body')
  assert.ok(hit.velocity.z > 0)
  assert.match(round.last, /Train ricochet/)
  assert.equal(lie(h, shot.to), 'Rough')
  assert.deepEqual(round.players[0].ball, shot.to)
  const sample = (ms) => sampleShot(shot, ms / shot.duration)
  assert.ok(sample(hit.at - 10).z > hit.position.z)
  assert.ok(sample(hit.at + 10).z > hit.position.z)
  assert.ok(Math.abs(sample(hit.at).z - hit.position.z) < 0.001)
  assert.ok(Math.abs(sample(rail.duration - 0.01).z - shot.air.end.z) < 0.002)
  const replay = JSON.parse(JSON.stringify(shot))
  for (let i = 0; i <= 100; i++) assert.deepEqual(sampleShot(replay, i / 100), sampleShot(shot, i / 100))
  const { shot: deck } = shoot({ ...drive, trainMs: 0 })
  assert.equal(deck.air.rail.hits[0].part, 'deck')
  assert.ok(deck.to.z < -300)
  const { shot: wet, round: penalty } = shoot({ ...drive, aim: (-10 * Math.PI) / 180 })
  assert.ok(wet.water)
  assert.equal(penalty.players[0].strokes, 2)
  assert.deepEqual(penalty.players[0].ball, h.tee)
})

test('ranked shot logs preserve train timing and reject invalid phases before scoring', () => {
  const { round } = shoot()
  const saved = sanitizeShot({ ...drive, ignored: 1 })
  assert.deepEqual(saved, { ...drive, spin: 'none' })
  assert.equal(shotsEqual([drive], [{ ...drive, trainMs: 0 }]), false)
  assert.deepEqual(replayRankedProgress(course, [wind], [saved]).round.players, round.players)
  const shots = [saved]
  while (round.stage === 'play') {
    const putt = { aim: 0, club: 5, power: 0.01, timing: 0, trainMs: 9742 }
    takeShot(course, round, putt)
    shots.push(putt)
  }
  const result = splitAndReplayRanked(course, [wind], shots)
  assert.equal(result.score, round.players[0].scores[0])
  assert.equal(result.holeShots[0][0].trainMs, drive.trainMs)
  for (const trainMs of [-1, 1.25, NaN, trainPeriod, null, '9420']) {
    const { round, shot } = shoot({ ...drive, trainMs })
    assert.equal(shot, null)
    assert.equal(round.turn, 0)
  }
})
