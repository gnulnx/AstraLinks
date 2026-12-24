import test from 'node:test'
import assert from 'node:assert/strict'
import {
  track,
  coach,
  trainAt,
  trainPeriod,
  trainPhase,
  flyoverTrainMs,
  trainClock,
} from '../src/golf/rail.js'

test('the entire train stays on the trestle, reaches both buffers and returns continuously', () => {
  const half = coach.roof.width / 2
  const length = (track.count - 1) * track.spacing
  const first = trainAt(0),
    last = trainAt(trainPeriod / 2)
  assert.ok(first.x - half - track.west < 1)
  assert.ok(track.east - (last.x + length + half) < 1)
  assert.equal(Math.abs(first.vx) + Math.abs(last.vx), 0)
  assert.equal(trainAt(flyoverTrainMs(1)).x, last.x)
  assert.equal(trainPhase(-1), trainPeriod - 1)
  let prev = first
  for (let t = 4; t <= trainPeriod * 2; t += 4) {
    const { x, vx } = trainAt(t)
    assert.ok(x - half >= track.west && x + length + half <= track.east)
    assert.ok(Math.abs(x - prev.x) < 0.105)
    assert.ok(Math.abs((x - prev.x) * 250 - (vx + prev.vx) / 2) < 0.0001)
    prev = { x, vx }
  }
  assert.deepEqual(prev, first)
})

import { GolfTable } from '../server/golf-table.js'
import { playbackFraction } from '../src/golf/swing.js'
import { createTerrain } from '../src/golf/terrain.js'
import { survey } from '../src/golf/headland.js'
import { railHit } from '../src/golf/ricochet.js'
import { bearing, distance, timberfallFull, lie } from '../src/golf/course.js'
import {
  newRound,
  takeShot,
  sampleShot,
  setupShot,
  range,
  clubs,
  playingDistance,
} from '../src/golf/round.js'
import { replayRankedProgress } from '../src/golf/progress.js'
import { sanitizeShot, shotsEqual, splitAndReplayRanked } from '../server/hole-rankings.js'

const h = timberfallFull.holes[3],
  course = { holes: [h] }
const wind = { heading: 0, mph: 18 }
const aim = (degrees) => bearing(h.tee, h.pin) + (degrees * Math.PI) / 180
const drive = { club: 0, power: 0.95, aim: aim(10), timing: 0, trainMs: 2500 }
function shoot(input = drive) {
  const round = newRound(course, 1, wind)
  const shot = takeShot(course, round, input)
  return { round, shot }
}

test('swept car volumes distinguish faces, roofs, car gaps, underpasses and the deck', () => {
  const x = trainAt(8050).x
  const cross = (x, y) => railHit({ x, y, z: track.z + 15 }, { x, y, z: track.z - 15 }, 8000, 8100)
  assert.equal(cross(x, 29).part, 'body')
  assert.equal(cross(x, 29).axis, 'z')
  assert.equal(cross(x, 29).sign, 1)
  assert.equal(cross(x, 32), undefined)
  assert.equal(cross(x, 23), undefined)
  assert.equal(cross(x, 24).part, 'girder')
  assert.equal(cross(track.opening[0], 18).part, 'pier')
  assert.equal(cross(0, 18), undefined)
  assert.equal(cross(130, 26).part, 'deck')
  assert.equal(cross(x + 6.5, 29), undefined)
  assert.equal(cross(x + 6.5, 26).part, 'deck')
  const roof = railHit({ x, y: 34, z: track.z }, { x, y: 30, z: track.z }, 8000, 8100)
  assert.equal(roof.part, 'roof')
  assert.equal(roof.axis, 'y')
  assert.equal(roof.sign, 1)
  // A paused ball can be struck by the end of a passing car.
  const p = { x: trainAt(4000).x + 4 * track.spacing + 6, y: 29, z: track.z }
  const front = railHit(p, p, 3970, 4030)
  assert.equal(front.axis, 'x')
  assert.ok(front.vx > 0)
})

test('the same real drive hits a coach or the deck depending on the launch time', () => {
  const { round, shot } = shoot()
  const rail = shot.air.rail,
    hit = rail.hits[0]
  assert.equal(hit.car, 3)
  assert.equal(hit.part, 'body')
  assert.ok(hit.velocity.z > 0)
  assert.match(round.last, /Train ricochet/)
  assert.equal(lie(h, shot.to), 'Fairway')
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
  assert.ok(deck.to.z > track.z && distance(deck.to, shot.to) > 15)
  const { shot: wet, round: penalty } = shoot({ ...drive, aim: aim(6) })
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

test('a tailwind lets a real drive clear the roof or stay under an occupied span', () => {
  for (const power of [0.9, 1]) {
    const { shot } = shoot({ ...drive, aim: aim(6), power })
    assert.ok(!shot.air.rail && !shot.water)
    assert.equal(lie(h, shot.to), 'Fairway')
    let samples = 0
    for (let ms = 0; ms < shot.air.fraction * shot.duration; ms += 2) {
      const p = sampleShot(shot, ms / shot.duration)
      if (Math.abs(p.z - track.z) > coach.roof.depth / 2 + 0.082) continue
      samples++
      const offset = p.x - trainAt(shot.trainMs + ms).x
      assert.ok(offset > 0 && offset < (track.count - 1) * track.spacing)
      if (power === 1) assert.ok(p.y > track.rail + coach.roof.y + coach.roof.height / 2)
      else assert.ok(p.y + 0.089 + 0.082 < track.underside)
    }
    assert.ok(samples > 40)
    assert.equal(Math.round(distance(shot.to, h.pin)), power === 1 ? 92 : 124)
  }
  const roof = shoot({ ...drive, power: 0.98 }).shot.air.rail.hits[0]
  assert.equal(roof.part, 'roof')
  assert.ok(roof.velocity.y > 0 && roof.velocity.x > 0)
})

test('a delayed two-player acknowledgement and replay show the same coach at contact', () => {
  const live = trainClock()
  const first = live.frame(100, undefined, 0, false)
  const now = 100 + trainPeriod + drive.trainMs - first
  const phase = live.contact(now)
  assert.equal(phase, drive.trainMs)
  assert.equal(live.frame(now + 1300, undefined, 0, true), phase)
  const table = new GolfTable()
  table.course = course
  table.start()
  table.round.wind = wind
  const message = { ...drive, trainMs: phase, type: 'swing', turn: 0, match: table.match }
  assert.equal(table.command(0, message), true)
  assert.equal(table.command(0, message), false)
  const { shot, round } = JSON.parse(JSON.stringify(table.snapshot([true, true])))
  assert.equal(shot.trainMs, phase)
  assert.equal(round.turn, 1)
  assert.deepEqual(round.players[0].ball, shoot().shot.to)
  const other = trainClock()
  const hit = shot.air.rail.hits[0]
  let nearest = Infinity
  for (let elapsed = 0; elapsed < shot.duration; elapsed += 11) {
    const fraction = playbackFraction(shot, elapsed)
    const ms = live.frame(now + 1300 + elapsed, shot, fraction, false)
    const remote = other.frame(99999 + elapsed, shot, fraction, false)
    assert.ok(Math.abs(ms - remote) < 1e-6)
    const delta = Math.abs(hit.at - fraction * shot.duration)
    if (delta < nearest) {
      const x = trainAt(ms).x + hit.car * track.spacing
      if (delta < 8) assert.ok(Math.abs(x - hit.position.x) < coach.body.width / 2)
      nearest = delta
    }
  }
  assert.ok(nearest < 8)
  const end = now + 1300 + shot.duration
  const finish = live.frame(end, shot, 1, false)
  assert.ok(Math.abs(live.frame(end + 16, undefined, 0, false) - finish - 16) < 1e-6)
  assert.deepEqual(shoot({ ...drive, trainMs: undefined }).shot, shoot({ ...drive, trainMs: 0 }).shot)
})

test('the recommended layup leaves room for the approach at every wind speed and 16 headings', () => {
  const { height } = createTerrain(h)
  const plan = survey(h)
  for (let mph = 5; mph <= 18; mph++)
    for (let i = 0; i < 16; i++) {
      const round = newRound(course, 1, { mph, heading: (i * Math.PI) / 8 })
      const shot = takeShot(course, round, {
        ...setupShot(h, h.tee),
        power: plan.teePower,
        timing: 0,
        trainMs: 8200,
      })
      assert.ok(!shot.water && !shot.air.rail)
      assert.equal(lie(h, shot.to), 'Fairway')
      const p = shot.to
      const rise = height(h.pin.x, h.pin.z) - height(p.x, p.z)
      const { aim, club } = setupShot(h, p, rise)
      const yards = playingDistance(distance(p, h.pin), rise, clubs[club])
      const power = Math.min(1, yards / range(h, p, clubs[club]))
      const approach = takeShot(course, round, { aim, club, power, timing: 0, trainMs: 7350 })
      assert.equal(approach.air.rail, undefined, mph + ' mph heading ' + i)
      assert.ok(approach.air.end.z < track.z - 3)
    }
})
