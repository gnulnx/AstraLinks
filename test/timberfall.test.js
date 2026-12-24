import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGolfHost } from '../server/host.js'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  bearing,
  distance,
  holeNumber,
  lie,
  rankedCourses,
  timberfallFull,
  validCourse,
} from '../src/golf/course.js'
import { sandRadius } from '../src/golf/cove.js'
import { newRound, nextHole, sampleShot, setupShot, takeShot } from '../src/golf/round.js'
import { courseCamera, frameTee } from '../src/golf/camera.js'
import { ballCenter, hudBounds } from '../src/golf/greenside.js'
import { createTerrain } from '../src/golf/terrain.js'
import { playbackFraction } from '../src/golf/swing.js'
import { scoreLink, sharedWind } from '../src/golf/share.js'
import { savedSolo, saveSolo } from '../src/golf/progress.js'
import { replay } from '../src/golf/verification.js'
import { rankedHole, replayHole } from '../server/hole-rankings.js'

const wind = { heading: Math.PI / 2, mph: 8 }
const yards = [375, 410, 160, 390, 525, 515, 405, 350, 145, 365, 175, 495, 185, 425, 285, 435, 390, 545]
const origin = 'http://127.0.0.1'
const holes = timberfallFull.holes
// Each row contains a conservative line, aggressive line and miss with recovery.
// Each shot is [degrees relative to the pin, club index, power percent].
const lines = {
  firstcar: [
    [
      [-12, 0, 89],
      [-4, 2, 82],
      [-18, 5, 2],
    ],
    [
      [-6, 0, 100],
      [-6, 4, 100],
      [-18, 5, 2],
    ],
    [
      [-2, 0, 86],
      [-3, 0, 100],
      [-6, 4, 37],
    ],
  ],
  moraine: [
    [
      [6, 0, 96],
      [0, 2, 100],
    ],
    [
      [-6, 0, 93],
      [-2, 1, 83],
      [-18, 5, 1],
    ],
    [
      [13, 0, 95],
      [-6, 0, 100],
      [-6, 4, 51],
    ],
  ],
  meadow: [
    [
      [1, 2, 87],
      [6, 4, 17],
    ],
    [
      [-4, 2, 89],
      [-8, 5, 19],
    ],
    [
      [-7, 2, 85],
      [-6, 4, 30],
    ],
  ],
  trestle: [
    [
      [11, 0, 84],
      [-3, 1, 81],
      [-2, 5, 7],
    ],
    [
      [6, 0, 100],
      [-5, 3, 95],
      [-4, 5, 6],
    ],
    [
      [0, 0, 87],
      [5, 0, 100],
      [-5, 3, 94],
      [-4, 5, 11],
    ],
  ],
  logjam: [
    [
      [-1, 0, 96],
      [1, 4, 60],
      [-4, 1, 87],
      [-6, 5, 42],
    ],
    [
      [-3, 0, 100],
      [-3, 0, 96],
      [-16, 5, 49],
    ],
    [
      [4, 0, 97],
      [-2, 4, 100],
      [-3, 0, 100],
      [-5, 4, 55],
    ],
  ],
  fork: [
    [
      [-13, 0, 100],
      [-11, 3, 100],
      [-4, 3, 93],
      [-6, 5, 7],
    ],
    [
      [2, 0, 100],
      [-3, 0, 97],
      [-12, 5, 11],
    ],
    [
      [-5, 0, 100],
      [-13, 0, 100],
      [-11, 3, 100],
      [-4, 3, 93],
      [-6, 5, 7],
    ],
  ],
  spillway: [
    [
      [1, 0, 100],
      [-3, 1, 84],
      [-6, 5, 7],
    ],
    [
      [-8, 0, 100],
      [-4, 2, 100],
      [-4, 5, 7],
    ],
    [
      [-14, 0, 96],
      [-1, 0, 100],
      [-6, 4, 43],
    ],
  ],
  boathouse: [
    [
      [-20, 2, 95],
      [-1, 1, 86],
      [-18, 5, 3],
    ],
    [
      [-9, 0, 100],
      [-4, 3, 68],
      [-18, 5, 1],
    ],
    [
      [-9, 0, 80],
      [-9, 0, 100],
      [-4, 3, 68],
      [-18, 5, 1],
    ],
  ],
  veil: [
    [
      [-9, 2, 75],
      [-14, 5, 23],
    ],
    [
      [-5, 3, 100],
      [-12, 5, 14],
    ],
    [
      [-5, 3, 82],
      [-8, 3, 100],
      [-18, 5, 1],
    ],
  ],
  midstation: [
    [
      [-17, 1, 92],
      [-4, 1, 94],
      [-18, 5, 2],
    ],
    [
      [-8, 0, 100],
      [-4, 2, 81],
      [-8, 5, 4],
    ],
    [
      [-8, 0, 94],
      [-3, 0, 100],
      [-6, 4, 59],
    ],
  ],
  needle: [
    [
      [-1, 2, 90],
      [12, 5, 88],
    ],
    [
      [-4, 2, 97],
      [0, 5, 21],
    ],
    [
      [7, 2, 95],
      [-1, 4, 55],
    ],
  ],
  snowmelt: [
    [
      [0, 0, 94],
      [9, 2, 98],
      [-5, 3, 99],
    ],
    [
      [-2, 0, 100],
      [-3, 0, 100],
      [-2, 5, 67],
    ],
    [
      [1, 0, 90],
      [1, 3, 98],
      [0, 0, 100],
      [-6, 4, 81],
    ],
  ],
  plunge: [
    [
      [-7, 3, 100],
      [0, 5, 17],
    ],
    [
      [-5, 3, 100],
      [-2, 5, 9],
    ],
    [
      [0, 3, 100],
      [-5, 4, 33],
    ],
  ],
  cloudbreak: [
    [
      [-13, 0, 95],
      [-7, 2, 95],
      [-2, 5, 10],
    ],
    [
      [-4, 0, 100],
      [-5, 2, 84],
    ],
    [
      [-1, 0, 95],
      [-1, 0, 100],
      [-7, 4, 59],
    ],
  ],
  spine: [
    [
      [-4, 2, 91],
      [-5, 3, 82],
    ],
    [
      [-3, 0, 100],
      [14, 5, 49],
    ],
    [
      [10, 0, 100],
      [-3, 0, 90],
      [16, 5, 39],
    ],
  ],
  switchback: [
    [
      [16, 1, 84],
      [-2, 1, 100],
      [8, 5, 51],
    ],
    [
      [7, 0, 99],
      [-2, 2, 92],
      [-18, 5, 2],
    ],
    [
      [1, 0, 100],
      [-3, 0, 100],
      [2, 5, 41],
    ],
  ],
  stillwater: [
    [
      [8, 0, 94],
      [-3, 2, 93],
      [-18, 5, 3],
    ],
    [
      [-4, 0, 97],
      [-4, 2, 81],
      [-18, 5, 4],
    ],
    [
      [-9, 0, 97],
      [3, 0, 100],
      [-4, 3, 100],
      [-2, 5, 11],
    ],
  ],
  homeward: [
    [
      [6, 0, 94],
      [16, 2, 94],
      [-2, 3, 74],
      [-8, 5, 15],
    ],
    [
      [-3, 0, 100],
      [-3, 0, 96],
      [-8, 5, 52],
    ],
    [
      [6, 0, 94],
      [-3, 2, 85],
      [-1, 0, 91],
      [-18, 5, 3],
    ],
  ],
}
function stroke(h, ball, [angle, club, power]) {
  return { aim: bearing(ball, h.pin) + (angle * Math.PI) / 180, club, power: power / 100, timing: 0 }
}
function teeShot(number, line, heading = wind.heading) {
  const h = holes[number - 1],
    c = { holes: [h] },
    r = newRound(c, 1, { ...wind, heading })
  const shot = takeShot(c, r, stroke(h, h.tee, line))
  return { h, shot, player: r.players[0] }
}

test('Timberfall routes share physical holes, with separate round IDs, saves and practice links', () => {
  assert.deepEqual(
    holes.map((h) => h.layout),
    Object.keys(lines),
  )
  assert.deepEqual(
    holes.map((h) => Math.round(distance(h.tee, h.pin))),
    yards,
  )
  for (const [id, start, length] of [
    ['timberfall', 0, 9],
    ['timberback', 9, 9],
    ['timberfull', 0, 18],
  ]) {
    const c = structuredClone(rankedCourses.get(id))
    assert.ok(validCourse(c))
    assert.deepEqual(c.holes, holes.slice(start, start + length))
    assert.equal(
      c.holes.reduce((s, h) => s + h.par, 0),
      length * 4,
    )
    const r = newRound(c, 1, wind)
    r.winds = c.holes.map(() => wind)
    let data
    const storage = {
      getItem: () => data,
      setItem: (_, value) => {
        data = value
      },
    }
    takeShot(c, r, stroke(c.holes[0], c.holes[0].tee, lines[c.holes[0].layout][0][0]))
    assert.ok(saveSolo(c, r, storage))
    assert.deepEqual(savedSolo(storage).round, r)
    for (const [i, h] of c.holes.entries()) {
      const n = start + i
      assert.equal(holeNumber(c, i), n + 1)
      assert.equal(rankedHole(id, i).key, (n < 9 ? 'timberfall:' : 'timberback:') + (n % 9))
      assert.notEqual(rankedHole(id, i).key, rankedHole('full', n).key)
      assert.equal(lie(h, h.tee), 'Tee')
      assert.equal(lie(h, h.pin), 'Green')
      for (const tree of h.trees) assert.notEqual(lie(h, tree), 'Water')
      const practice = { practice: n + 1, holes: [h] }
      const link = new URL(scoreLink(practice, { wind, players: [{ scores: [h.par] }] }, null, origin))
      assert.equal(link.searchParams.get('practice'), h.layout)
      assert.deepEqual(sharedWind(link.searchParams), [wind])
      assert.ok(
        readFileSync(new URL('../public/golf/holes/' + h.layout + '.webp', import.meta.url)).length > 1000,
      )
    }
  }
})

for (const [index, name] of ['conservative', 'aggressive', 'recovery'].entries()) {
  test('8 mph crosswind through all 18 cups and ranked replay · ' + name, () => {
    const c = structuredClone(timberfallFull)
    const r = newRound(c),
      inputs = [],
      winds = []
    for (const [n, h] of c.holes.entries()) {
      assert.equal(r.hole, n)
      winds.push(wind)
      r.wind = wind
      const player = r.players[0],
        shots = []
      let missed = false
      for (const line of lines[h.layout][index]) {
        const input = stroke(h, player.ball, line)
        inputs.push(input)
        shots.push(input)
        const shot = takeShot(c, r, input)
        assert.ok(shot, h.name)
        if (shot.water) assert.deepEqual(player.ball, shot.from)
        if (shot.water || ['Rough', 'Bunker'].includes(lie(h, shot.to))) missed = true
        if (index < 2) assert.ok(!shot.water, h.name)
        // A player following either dry route need never carry water, even on approach.
        if (index === 0 && ['fork', 'homeward'].includes(h.layout)) {
          for (let i = 0; i <= 500; i++) {
            assert.notEqual(lie(h, sampleShot(shot, i / 500)), 'Water', h.name)
          }
        }
      }
      if (index === 2) assert.ok(missed, h.name)
      assert.deepEqual(player.ball, h.pin, h.name)
      assert.equal(r.stage, 'card')
      assert.equal(replayHole(h, wind, shots).score, player.strokes)
      assert.ok(nextHole(c, r))
    }
    assert.equal(r.stage, 'finished')
    for (const [id, start, end] of [
      ['timberfall', 0, 9],
      ['timberback', 9, 18],
      ['timberfull', 0, 18],
    ]) {
      const route = rankedCourses.get(id)
      const count = holes.slice(0, start).reduce((s, h) => s + lines[h.layout][index].length, 0)
      const size = route.holes.reduce((s, h) => s + lines[h.layout][index].length, 0)
      const total = r.players[0].scores.slice(start, end).reduce((a, b) => a + b)
      assert.equal(replay(route, winds.slice(start, end), inputs.slice(count, count + size)), total)
    }
  })
}

test('Fork map, automatic aim, bailout and stroke-and-distance relief agree on both channels', () => {
  const h = holes[5],
    t = createTerrain(h)
  for (const [x, expected] of [
    [-38, 'Fairway'],
    [0, 'Water'],
    [37, 'Fairway'],
    [77, 'Water'],
  ]) {
    assert.equal(lie(h, { x, z: -250 }), expected)
    assert.equal(t.surface(x, -250) === 0, expected === 'Water')
  }
  for (const [a, side] of [
    [-13, -1],
    [2, 1],
  ]) {
    const { player } = teeShot(6, [a, 0, 100])
    assert.equal(Math.sign(player.ball.x), side)
    const { aim, club } = setupShot(
      h,
      player.ball,
      t.height(h.pin.x, h.pin.z) - t.height(player.ball.x, player.ball.z),
    )
    if (side < 0) assert.ok(aim < bearing(player.ball, h.pin) && club === 3)
    else assert.equal(aim, bearing(player.ball, h.pin))
    const c = { holes: [h] },
      r = newRound(c, 1, wind)
    r.players[0].ball = player.ball
    const miss = takeShot(c, r, { aim: side < 0 ? 0.52 : 0, club: 3, power: 0.82 })
    assert.ok(miss.water)
    assert.deepEqual(r.players[0].ball, player.ball)
    assert.equal(r.players[0].strokes, 2)
    assert.deepEqual(setupShot(h, r.players[0].ball), setupShot(h, player.ball))
    if (side > 0) {
      const bailout = takeShot(c, r, stroke(h, player.ball, [-33, 3, 100]))
      assert.ok(!bailout.water && bailout.to.x < 0)
      assert.equal(lie(h, bailout.to), 'Fairway')
    }
  }
})

test('All 18 tees clear the phone controls and keep the original view when there is room', () => {
  for (const hole of holes) {
    const { tee, pin, layout } = hole
    const { height } = createTerrain(hole)
    const ball = ballCenter(new Vector3(), tee, height(tee.x, tee.z))
    for (const [width, screen, top, controls] of [
      [390, 844, 62, 665],
      [390, 664, 0, 494],
      [320, 568, 0, 401],
      [780, 360, 0, 253],
      [750, 340, 0, 233],
    ]) {
      const canvas = { width, top, height: screen - top }
      const { minY } = hudBounds(canvas, [], { top: controls }, 16)
      const camera = new PerspectiveCamera(45, width / canvas.height)
      const look = new Vector3()
      camera.fov = courseCamera(
        camera.position, look, camera.aspect, height, tee, bearing(tee, pin), 'aim', 0, null, tee, false, pin, true,
      )
      const project = () => {
        camera.lookAt(look)
        camera.updateMatrixWorld()
        camera.updateProjectionMatrix()
        return ball.clone().project(camera).y
      }
      const original = project()
      const fov = camera.fov
      camera.fov = frameTee(camera.position, look, fov, ball, minY)
      const y = project()
      assert.ok(y >= minY - 1e-6 && y < 0, layout + ' at ' + width + 'x' + screen)
      if (original >= minY) {
        assert.equal(camera.fov, fov)
        assert.equal(y, original)
      }
    }
  }
})

test('Exposed ridge has a reachable line, two drops and a clear camera over the downhill turns', () => {
  const drive = teeShot(15, [0, 0, 97], 0)
  assert.equal(lie(drive.h, drive.shot.to), 'Green')
  for (const a of [-18, 18]) {
    const { shot, player, h } = teeShot(15, [a, 0, 100])
    assert.ok(shot.water)
    assert.deepEqual(player.ball, h.tee)
  }
  for (const [number, line, heading] of [
    [13, [0, 3, 100], 0],
    [13, [-7, 3, 100], 90],
    [13, [0, 2, 87], 180],
    [13, [3, 3, 100], 270],
    [16, [7, 0, 99], 90],
  ]) {
    const { h, shot } = teeShot(number, line, (heading * Math.PI) / 180)
    const { height } = createTerrain(h)
    if (number === 13) {
      assert.equal(Math.round(3 * (height(0, 0) - height(h.pin.x, h.pin.z))), 250)
      assert.equal(lie(h, shot.to), 'Green')
      assert.ok(shot.air.fraction * shot.duration > 4600)
      if (heading % 180) assert.equal(Math.sign(shot.air.bend.x), heading === 90 ? 1 : -1)
    }
    for (const aspect of [390 / 844, 16 / 9, 780 / 360]) {
      const camera = new PerspectiveCamera(45, aspect, 0.045, 3200),
        look = new Vector3()
      for (let i = 0; i <= 100; i++) {
        const p = sampleShot(shot, playbackFraction(shot, (i * shot.duration) / 100))
        camera.fov = courseCamera(
          camera.position,
          look,
          aspect,
          height,
          p,
          shot.aim,
          'flight',
          0,
          shot,
          h.tee,
          false,
          h.pin,
          true,
        )
        camera.lookAt(look)
        camera.updateMatrixWorld()
        camera.updateProjectionMatrix()
        const y = Math.max(height(p.x, p.z), p.y ?? 0) + (p.hop || 0) + 0.089
        const ndc = new Vector3(p.x, y, p.z).project(camera)
        assert.ok(Math.abs(ndc.y) < 0.96 && Math.abs(ndc.x) < 0.96 && ndc.z < 1, h.layout + ' frame ' + i)
      }
    }
  }
})

test('Putting surfaces stay clear of drawn sand and water, including the outflow on nine', () => {
  for (const h of holes) {
    const t = createTerrain(h)
    for (let x = h.pin.x - 32; x <= h.pin.x + 32; x += 0.5) {
      for (let z = h.pin.z - 26; z <= h.pin.z + 26; z += 0.5) {
        if (t.greenRadius(x, z) > 1) continue
        assert.equal(lie(h, { x, z }), 'Green', h.layout)
        assert.ok(
          h.bunkers.every((b) => sandRadius(x, z, b) > 1),
          h.layout,
        )
      }
    }
  }
  const h = holes[8],
    t = createTerrain(h)
  for (let n = 90; n < 171; n++)
    for (let x = -30; x < 54; x++) {
      const wet = t.plan.margin(x, n) < 0
      assert.equal(lie(h, { x, z: -n }) === 'Water', wet)
      if (wet) assert.equal(t.surface(x, -n), 0)
    }
})

test('ranked Timberfall posts each verified nine independently of the full-round best', async (t) => {
  // The host draws a heading and speed per hole. Both draws at 0.25 give the fixture wind.
  t.mock.method(Math, 'random', () => 0.25)
  const dataDir = mkdtempSync(join(tmpdir(), 'ridge-boards-'))
  const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
  const base = await host.listen()
  t.after(async () => {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  async function api(path, body, token) {
    const res = await fetch(base + '/api/rankings/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body),
    })
    assert.ok(res.ok, path + ' returned ' + res.status)
    return res.json()
  }
  const { token } = await api('players', { name: 'Larch' })
  const { ticket, winds } = await api('timberfull/start', {}, token)
  assert.deepEqual(winds, holes.map(() => wind))
  function play(select) {
    const round = newRound(timberfallFull, 1, wind)
    const shots = []
    for (const h of holes) {
      round.wind = wind
      for (const line of lines[h.layout][select(h)]) {
        const input = stroke(h, round.players[0].ball, line)
        shots.push(input)
        assert.ok(takeShot(timberfallFull, round, input))
      }
      assert.ok(nextHole(timberfallFull, round))
    }
    return { shots, scores: round.players[0].scores }
  }
  const { shots, scores } = play(() => 1)
  const result = await api('timberfull/finish', { ticket, shots, score: 48 }, token)
  assert.equal(result.score, 48)
  assert.deepEqual(result.splits, {
    front: { id: 'timberfall', strokes: 25, score: 25, rank: 1, improved: true },
    back: { id: 'timberback', strokes: 23, score: 23, rank: 1, improved: true },
  })
  for (const id of ['tideline', 'back', 'full']) assert.deepEqual((await api(id)).rows, [])
  for (const i of [0, 5, 8, 9, 12, 17]) {
    const nine = i < 9 ? 'timberfall' : 'timberback'
    const full = await api('timberfull/hole?index=' + i)
    assert.equal(full.rows[0].score, scores[i])
    assert.deepEqual((await api(nine + '/hole?index=' + (i % 9))).rows, full.rows)
    assert.deepEqual((await api('full/hole?index=' + i)).rows, [])
  }

  // Taking the shorter line on the Moraine improves the front by one, but
  // losing two strokes on the back must not synthesize a 24 + 23 full round.
  const next = await api('timberfull/start', {}, token)
  const second = play((h) => ['moraine', 'cloudbreak', 'homeward'].includes(h.layout) ? 0 : 1)
  const receipt = await api('timberfull/finish', { ticket: next.ticket, shots: second.shots, score: 49 }, token)
  assert.equal(receipt.score, 48)
  assert.equal(receipt.improved, false)
  assert.deepEqual(receipt.splits, {
    front: { id: 'timberfall', strokes: 24, score: 24, rank: 1, improved: true },
    back: { id: 'timberback', strokes: 25, score: 23, rank: 1, improved: false },
  })
  for (const [id, score] of [['timberfall', 24], ['timberback', 23], ['timberfull', 48]])
    assert.deepEqual((await api(id)).rows, [{ name: 'Larch', rank: 1, score }])
})

test('opening drive, bailouts and exposed carries allow small aim and power errors', () => {
  // Use a little more room than the scoring fixtures on the two narrow water carries.
  for (const [number, angle, club, power] of [
    [1, -12, 0, 89],
    [6, -13, 0, 100],
    [8, -22, 2, 95],
    [11, -2, 2, 94],
    [13, -7, 3, 100],
    [15, -4, 2, 91],
    [18, 6, 0, 94],
  ]) {
    let onGrass = 0
    for (let a = -2; a <= 2; a++) {
      for (let p = -2; p <= 2; p++) {
        const { h, shot } = teeShot(number, [angle + a, club, Math.min(100, power + p)])
        assert.ok(!shot.water, h.name)
        if (['Green', 'Fairway'].includes(lie(h, shot.to))) onGrass++
      }
    }
    assert.ok(onGrass >= 20, holes[number - 1].name)
  }
})
