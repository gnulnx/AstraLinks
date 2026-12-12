import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { stormbreak, distance, bearing, lie, validCourse } from '../src/golf/course.js'
import { createTerrain } from '../src/golf/terrain.js'
import { clubs, playingDistance, sampleShot, setupShot, takeShot, newRound } from '../src/golf/round.js'
import { courseCamera } from '../src/golf/camera.js'
import { GolfTable } from '../server/golf-table.js'

const course = JSON.parse(JSON.stringify(stormbreak))
const [hole] = course.holes
const { tee, pin } = hole
const { height, surface } = createTerrain(hole)
function strike(degrees, power, wind = { heading: 0, mph: 0 }) {
  const round = newRound(course)
  round.wind = wind
  const shot = takeShot(course, round, { club: 2, aim: (degrees * Math.PI) / 180, power })
  return { shot, round, player: round.players[0] }
}

test('Stormbreak survives LAN serialization and plays across a 40-foot granite cut', () => {
  assert.ok(validCourse(course))
  assert.equal(course.holes.length, 1)
  assert.equal(hole.par, 3)
  assert.equal(distance(tee, pin), 155)
  assert.equal(lie(hole, tee), 'Tee')
  assert.equal(lie(hole, pin), 'Green')
  assert.ok(Math.abs(3 * (height(0, -16) - surface(0, -18)) - 40) < 0.01)
  assert.ok(height(-19, -151) > height(0, -155) + 1)
  assert.equal(lie(hole, { x: 0, z: -94 }), 'Water')
  assert.equal(lie(hole, { x: 12, z: -155 }), 'Water')
  assert.equal(lie(hole, { x: -27, z: -163 }), 'Bunker')
  assert.equal(setupShot(hole, tee, height(0, -155) - height(0, 0)).club, 2)
})

test('the left apron catches a short shot that misses on the pin line', () => {
  const safe = strike(-9, 0.77)
  assert.equal(safe.player.strokes, 1)
  assert.equal(lie(hole, safe.shot.air.end), 'Fairway')
  assert.equal(lie(hole, safe.player.ball), 'Fairway')
  for (const [degrees, power] of [
    [0, 0.77],
    [0, 0.81],
    [4, 0.86],
  ]) {
    const { shot, player } = strike(degrees, power)
    assert.equal(player.strokes, 2)
    assert.deepEqual(player.ball, tee)
    assert.ok(shot.water)
    assert.equal(lie(hole, shot.to), 'Water')
    if (power === 0.81) assert.ok(shot.air.wall && shot.water.drop > 0)
  }
})

test('a clean crosswind carry bounces, rolls and leaves a makeable birdie putt', () => {
  const { shot, round, player } = strike(-6, 0.86, { heading: Math.PI / 2, mph: 10 })
  const impact = shot.air.fraction
  assert.ok(sampleShot(shot, impact + 0.14 * (1 - impact)).hop > 0.3)
  assert.equal(sampleShot(shot, impact + 0.6 * (1 - impact)).hop, undefined)
  assert.deepEqual(sampleShot(shot, 1), player.ball)
  assert.equal(lie(hole, player.ball), 'Green')
  const { x, z } = player.ball
  const yards = playingDistance(distance(player.ball, pin), height(pin.x, pin.z) - height(x, z), clubs[5])
  takeShot(course, round, { club: 5, aim: bearing(player.ball, pin) - 7*Math.PI/180, power: yards / clubs[5].yards + .02 })
  assert.equal(round.stage, 'card')
  assert.deepEqual(player.scores, [2])
})

test('the existing flyover frames the shelf and the chase keeps the ball in frame', () => {
  const eye = new Vector3(),
    look = new Vector3()
  for (const aspect of [0.5, 16 / 9]) {
    const camera = new PerspectiveCamera(32, aspect, 0.045, 3200)
    function project(ball, progress, shot) {
      camera.fov = courseCamera(eye, look, aspect, height, ball, 0, shot ? 'flight' : 'flyover', progress, shot, tee)
      camera.position.copy(eye)
      camera.lookAt(look)
      camera.updateMatrixWorld()
      camera.updateProjectionMatrix()
      return ({ x, z, y, hop }) => new Vector3(x, (y ?? height(x, z)) + (hop ?? 0) + 0.089, z).project(camera)
    }
    for (const t of [0.36, 0.85, 0.97]) {
      const view = project(tee, t)
      const left = view({ x: -24, z: -141 }),
        right = view(pin)
      assert.ok(left.x < right.x && left.x > -1 && right.x < 1)
      assert.ok(Math.abs(left.y) < 1 && Math.abs(right.y) < 1)
    }
    const { shot } = strike(0, 0.86)
    for (let i = 0; i <= 120; i++) {
      const ball = sampleShot(shot, i / 120)
      const p = project(ball, null, shot)(ball)
      assert.ok(Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9 && p.z < 1)
    }
  }
})

test('two LAN players finish the showcase and score just one hole', () => {
  const table = new GolfTable()
  table.course = course
  table.start()
  table.round.wind.mph = 0
  for (let seat = 0; seat < 2; seat++) {
    assert.ok(
      table.command(seat, { type: 'swing', match: table.match, turn: seat, club: 2, power: 0.898, aim: -0.25*Math.PI/180 }),
    )
    const { shot } = table.snapshot([true, true])
    assert.deepEqual(sampleShot(shot, 1), pin)
    assert.ok(table.settle(Infinity))
  }
  assert.deepEqual(
    table.round.players.map((p) => p.scores),
    [[1], [1]],
  )
  assert.ok(table.command(0, { type: 'next', match: table.match, turn: 2 }))
  assert.equal(table.phase, 'finished')
})
