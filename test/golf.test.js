import test from 'node:test'
import assert from 'node:assert/strict'
import { GolfTable } from '../server/golf-table.js'
import { blankHole, coastalNine, validCourse, lie } from '../src/golf/course.js'
import { newRound, nextHole, takeShot, sampleShot, windAt } from '../src/golf/round.js'
import { createTerrain } from '../src/golf/terrain.js'

test('a custom putting hole completes on both LAN scorecards, once per turn', () => {
  const table = new GolfTable()
  const h = blankHole(1)
  h.pin = { x: 0, z: -12 }
  table.course = { name: 'Short game', holes: [h] }
  assert.ok(validCourse(table.course))
  assert.ok(validCourse(coastalNine))
  table.start()
  const swing = {
    type: 'swing',
    match: table.match,
    turn: 0,
    club: 5,
    aim: 0,
    power: 0.5,
  }
  assert.equal(table.command(1, swing), false)
  assert.ok(table.command(0, swing))
  assert.deepEqual(table.round.players[0].scores, [1])
  assert.equal(table.command(0, swing), false)
  table.settle(Infinity)
  assert.equal(table.command(1, swing), false)
  assert.ok(table.command(1, { ...swing, turn: 1 }))
  table.settle(Infinity)
  assert.equal(table.round.stage, 'card')
  assert.ok(table.command(0, { type: 'next', turn: 2, match: table.match }))
  assert.equal(table.phase, 'finished')
})
test('water costs a stroke, restores the preceding lie and respects the pickup limit', () => {
  const h = blankHole(1),
    c = { name: 'Pond', holes: [h] },
    r = newRound(c)
  h.water = [{ x: 0, z: -10, rx: 7, rz: 4 }]
  assert.equal(lie(h, { x: 0, z: -10 }), 'Water')
  assert.ok(validCourse(c))
  const shot = takeShot(c, r, { club: 5, power: 1, aim: 0 })
  assert.equal(sampleShot(shot, 1).z, shot.to.z)
  assert.deepEqual(r.players[0].ball, h.tee)
  assert.equal(r.players[0].strokes, 2)
  r.players[0].strokes = 11
  takeShot(c, r, { club: 5, power: 1, aim: 0 })
  assert.deepEqual(r.players[0].scores, [12])
})

test('center timing preserves power, while early and late strikes send the ball opposite ways', () => {
  const course = { holes: [blankHole(1)] }
  const hit = (timing) => takeShot(course, newRound(course), { aim: 0, club: 5, power: .3, timing })
  const clean = hit(0), early = hit(-.65), late = hit(.65)
  assert.ok(early.to.x < clean.to.x && clean.to.x < late.to.x)
  assert.ok(early.to.z > clean.to.z && late.to.z > clean.to.z)
  assert.deepEqual(hit(.1).to, clean.to)
  assert.equal(hit(1.1), null)
})

test('LAN players share the hole wind, which changes carry and drift while leaving putts alone', () => {
  const table = new GolfTable()
  const course = { holes: [blankHole(1), blankHole(2)] }
  table.course = course
  table.start()
  const firstWind = windAt(table.round)
  assert.ok(firstWind.mph >= 5 && firstWind.mph <= 18)
  assert.deepEqual(table.snapshot([true, true]).round.wind, firstWind)
  assert.deepEqual(table.snapshot([true, false]).round.wind, firstWind)
  table.round.stage = 'card'
  assert.ok(nextHole(course, table.round))
  assert.notStrictEqual(windAt(table.round), firstWind)

  function land(club, heading, mph = 16) {
    const round = newRound(course)
    round.wind = { heading, mph }
    return takeShot(course, round, { aim: 0, club, power: 0.5 }).to
  }
  const calm = land(0, 0, 0)
  const crosswind = land(0, Math.PI / 2)
  assert.ok(crosswind.x - calm.x > 10)
  assert.ok(land(0, 0).z < calm.z)
  assert.ok(land(0, Math.PI).z > calm.z)
  assert.deepEqual(land(5, Math.PI / 2), land(5, 0, 0))
})

test('the Coastal Nine advances through all nine holes before finishing', () => {
  assert.ok(validCourse(coastalNine))
  assert.equal(coastalNine.holes.length, 9)
  assert.equal(coastalNine.holes.reduce((par, hole) => par + hole.par, 0), 36)
  const round = newRound(coastalNine)
  for (const [index, hole] of coastalNine.holes.entries()) {
    assert.equal(round.hole, index)
    assert.deepEqual(round.players[0].ball, hole.tee)
    const terrain = createTerrain(hole)
    assert.ok(hole.terrain.length > 0)
    assert.ok(Number.isFinite(terrain.height(hole.pin.x, hole.pin.z)))
    round.stage = 'card'
    assert.ok(nextHole(coastalNine, round))
  }
  assert.equal(round.stage, 'finished')
})

test('saved contours shape shared terrain and an uphill ridge stops a low drive', () => {
  const hole = blankHole(1)
  delete hole.terrain
  const legacy = { name: 'Legacy nine', holes: [hole] }
  assert.ok(validCourse(legacy))
  const baseline = createTerrain(hole)
  const ridge = { kind: 'hill', x: 0, z: -85, rx: 43, rz: 53, height: 48 }
  const sculpted = JSON.parse(JSON.stringify({
    name: 'Ridge',
    holes: [{ ...hole, terrain: [ridge, { ...ridge, kind: 'valley', x: -60, z: -195 }] }],
  }))
  assert.ok(validCourse(sculpted))
  const terrain = createTerrain(sculpted.holes[0])
  assert.ok(terrain.height(0, -85) > baseline.height(0, -85) + 40)
  assert.ok(terrain.height(-60, -195) < baseline.height(-60, -195) - 40)

  const swing = { aim: 0, club: 0, power: 0.6 }
  const solo = newRound(legacy)
  solo.wind = { mph: 0, heading: 0 }
  const clear = takeShot(legacy, solo, swing)
  const table = new GolfTable()
  table.course = sculpted
  table.start()
  table.round.wind = solo.wind
  assert.ok(table.command(0, { ...swing, type: 'swing', match: table.match, turn: 0 }))
  const blocked = table.snapshot([true, true]).shot
  assert.ok(blocked.to.z > clear.to.z + 50)
  const beforeImpact = sampleShot(blocked, blocked.air.fraction - 0.01)
  assert.ok(beforeImpact.y > terrain.height(beforeImpact.x, beforeImpact.z))
  assert.deepEqual(sampleShot(blocked, 1), table.round.players[0].ball)

  sculpted.holes[0].terrain[0].height = 800
  assert.equal(validCourse(sculpted), false)
})

test('the same putt rolls farther down an authored slope than up it', () => {
  const hole = blankHole(1)
  hole.terrain.push({ kind: 'hill', x: 0, z: -320, rx: 72, rz: 68, height: 42 })
  const course = { holes: [hole] }
  const putt = (aim) => {
    const round = newRound(course)
    round.players[0].ball = { x: 0, z: -285 }
    const shot = takeShot(course, round, { aim, club: 5, power: .42 })
    return Math.abs(shot.to.z - shot.from.z)
  }
  assert.ok(putt(Math.PI) > putt(0) + 1)
})
