import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { tideline, narrows, distance, bearing, lie, validCourse } from '../src/golf/course.js'
import { createTerrain } from '../src/golf/terrain.js'
import { newRound, nextHole, setupShot, takeShot } from '../src/golf/round.js'
import { swingTiming } from '../src/golf/swing.js'
import { courseCamera } from '../src/golf/camera.js'

const course = JSON.parse(JSON.stringify(tideline))
const wind = { mph: 10, heading: Math.PI / 2 }
function play(round, degrees, ms) {
  const hole = course.holes[round.hole]
  const { ball } = round.players[0]
  const { height } = createTerrain(hole)
  const rise = height(hole.pin.x, hole.pin.z) - height(ball.x, ball.z)
  const { club, aim } = setupShot(hole, ball, rise)
  const { power } = swingTiming({ phase: 'power', start: 0 }, ms)
  return takeShot(course, round, { aim: aim + (degrees * Math.PI) / 180, club, power, timing: 0 })
}

test('Tideline plays the opening pair in order, with both lines through to the cup', () => {
  assert.ok(validCourse(course))
  assert.deepEqual(
    course.holes.slice(0, 2).map((h) => h.name),
    ['Stormbreak Cove', 'The Narrows'],
  )
  for (const [angle, yards, iron, offset, approach, read, putt] of [
    [-5, 105, 3, -3, 1080, 0, 823],
    [-26, 154, 2, -6, 1150, 5, 279],
  ]) {
    const round = newRound(course)
    round.wind = wind
    play(round, -9, 1180)
    play(round, -11, 1242)
    assert.equal(round.stage, 'card')
    nextHole(course, round)
    assert.equal(round.hole, 1)
    round.wind = wind
    const drive = play(round, angle, 1310)
    assert.equal(drive.club, 0)
    assert.equal(lie(narrows, drive.to), 'Fairway')
    assert.equal(Math.round(distance(drive.to, narrows.pin)), yards)
    const second = play(round, offset, approach)
    assert.equal(second.club, iron)
    assert.equal(lie(narrows, second.to), 'Green')
    assert.equal(play(round, read, putt).club, 5)
    assert.deepEqual(round.players[0].scores, [2, 3])
    nextHole(course, round)
    assert.equal(round.hole, 2)
  }
})

test('underhit drive clears the inland ridge but the same swing misses the outer shelf', () => {
  for (const angle of [-32, -5]) {
    const round = newRound(course)
    round.hole = 1
    round.wind = wind
    const shot = play(round, angle, 1200)
    if (angle === -32) assert.equal(lie(narrows, shot.to), 'Fairway')
    else {
      assert.ok(shot.water)
      assert.equal(round.players[0].strokes, 2)
      assert.deepEqual(round.players[0].ball, narrows.tee)
    }
  }
})

test('the scouting pass frames both fairways on either side of the sand cut', () => {
  const { height } = createTerrain(narrows)
  for (const aspect of [0.5, 1.6]) {
    const camera = new PerspectiveCamera(45, aspect, 0.045, 3200)
    const look = new Vector3()
    for (const f of [0.38, 0.45, 0.5]) {
      camera.fov = courseCamera(
        camera.position,
        look,
        aspect,
        height,
        narrows.tee,
        0,
        'flyover',
        f,
        null,
        narrows.tee,
        true,
      )
      camera.lookAt(look)
      camera.updateMatrixWorld()
      camera.updateProjectionMatrix()
      let previous = -1
      for (const [x, z] of [
        [-77, -238],
        [-22, -244],
        [24, -261],
      ]) {
        const p = new Vector3(x, height(x, z), z).project(camera)
        assert.ok(previous < p.x && p.x < 1 && Math.abs(p.y) < 1 && p.z < 1)
        previous = p.x
      }
    }
  }
})

// Angles relative to the pin, with the same 8 mph crosswind on every tee.
const lines = {
  home: [
    [-9, 100],
    [-3, 92],
    [0, 12],
  ],
  keeper: [
    [-18, 83],
    [-4, 82],
    [-1, 25],
  ],
  breakwater: [
    [-12, 94],
    [-5, 81],
    [-4, 40],
  ],
  hayfield: [
    [-7, 100],
    [-4, 94],
    [0, 29],
  ],
  kettle: [
    [-3, 84],
    [2, 44],
  ],
  bog: [
    [-11, 93],
    [1, 92, 1],
    [-5, 85],
    [2, 12],
  ],
  quarry: [
    [11, 100],
    [-3, 100],
    [3, 25],
  ],
}
test('each headland survey plays through to the next tee or final card', () => {
  const r = newRound(course)
  r.hole = 2
  r.players[0].ball = { ...course.holes[2].tee }
  for (const h of course.holes.slice(2)) {
    assert.equal(course.holes[r.hole], h)
    assert.equal(lie(h, h.tee), 'Tee')
    assert.equal(lie(h, h.pin), 'Green')
    r.wind = { heading: Math.PI / 2, mph: 8 }
    const { height } = createTerrain(h)
    for (const [angle, power, override] of lines[h.layout]) {
      const p = r.players[0].ball
      const rise = height(h.pin.x, h.pin.z) - height(p.x, p.z)
      const club = override ?? setupShot(h, p, rise).club
      const shot = takeShot(course, r, {
        aim: bearing(p, h.pin) + (angle * Math.PI) / 180,
        power: power / 100,
        club,
      })
      assert.ok(shot && !shot.water, h.name)
    }
    assert.deepEqual(r.players[0].ball, h.pin, h.name)
    assert.ok(nextHole(course, r))
  }
  assert.equal(r.stage, 'finished')
})

test('Home Sound supports a layup and punishes a missed carry', () => {
  const h = course.holes[8]
  assert.equal(course.holes.length, 9)
  assert.equal(
    course.holes.reduce((a, h) => a + h.par, 0),
    36,
  )
  assert.equal(
    course.holes.reduce((a, h) => a + Math.round(distance(h.tee, h.pin)), 0),
    3240,
  )
  for (const layup of [true, false]) {
    const r = newRound(course)
    r.hole = 8
    r.wind = { heading: Math.PI / 2, mph: 8 }
    const hit = (angle, club, power) =>
      takeShot(course, r, { aim: bearing(r.players[0].ball, h.pin) + (angle * Math.PI) / 180, club, power })
    const first = hit(-9, 0, 1)
    if (layup) {
      const second = hit(-36, 2, 0.94)
      assert.equal(lie(h, second.to), 'Fairway')
      assert.equal(Math.round(distance(second.to, h.pin)), 140)
      hit(-3, 2, 0.76)
      hit(-10, 5, 0.38)
      assert.deepEqual(r.players[0].scores, [4])
    } else {
      assert.ok(hit(-3, 0, 0.74).water)
      assert.deepEqual(r.players[0].ball, first.to)
    }
  }
})
