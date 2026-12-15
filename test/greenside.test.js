import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { bearing, coastalNine, distance, stormbreak, tidelineFull } from '../src/golf/course.js'
import {
  ballCenter,
  chipFocus,
  hudBounds,
  greensideCamera,
  isGreensideChip,
  planChip,
} from '../src/golf/greenside.js'
import { newRound, takeShot, sampleShot } from '../src/golf/round.js'
import { createTerrain } from '../src/golf/terrain.js'
import { playbackFraction } from '../src/golf/swing.js'

function fixture(hole, from, power, mph, heading, spin = 'none') {
  const aim = bearing(from, hole.pin)
  const wind = { mph, heading: heading ?? aim + Math.PI / 2 }
  const course = { holes: [hole] }
  const round = newRound(course, 1, wind)
  Object.assign(round.players[0], { ball: from, strokes: 1 })
  const shot = takeShot(course, round, { aim, club: 4, power, timing: 0, spin })
  return { hole, height: createTerrain(hole).height, shot, wind }
}

const flat = fixture(stormbreak.holes[0], { x: -4, z: -140 }, 0.17, 10, Math.PI / 2)
const downhill = fixture(tidelineFull.holes[4], { x: -26, z: -163 }, 0.18, 18, 0)
const rollback = fixture(coastalNine.holes[1], { x: -32, z: -128 }, 0.26, 12, undefined, 'spin')
const hiddenCup = fixture(
  coastalNine.holes[1],
  { x: 7, z: -147 },
  0.06,
  5,
  bearing({ x: 7, z: -147 }, coastalNine.holes[1].pin),
)

test('chip selection excludes a blocked full swing, distant chips, long excursions and hazards', () => {
  const { hole, shot } = flat
  assert.ok(isGreensideChip(hole, shot))
  assert.equal(isGreensideChip(hole, { ...shot, air: null, club: 5 }), false)
  assert.equal(isGreensideChip(hole, { ...shot, water: { contact: 1200 } }), false)
  for (const change of [
    { peak: 40 },
    { tree: true },
    { wall: true },
    { end: { x: shot.from.x + 22, z: shot.from.z } },
  ]) {
    assert.equal(isGreensideChip(hole, { ...shot, air: { ...shot.air, ...change } }), false)
  }
  assert.equal(isGreensideChip({ ...hole, pin: hole.tee }, shot), false)
  assert.equal(isGreensideChip(hole, { ...shot, path: [...shot.path, hole.tee, shot.to] }), false)
  assert.equal(isGreensideChip(hole, { ...shot, club: undefined }), false)
})

test('the view clears the lip, frames an uphill rollback and prioritizes the ball behind a bank', () => {
  assert.ok(
    distance(rollback.shot.from, rollback.shot.air.end) > distance(rollback.shot.from, rollback.shot.to) + 1,
  )
  for (const aspect of [16 / 9, 390 / 844, 844 / 390]) {
    for (const f of [flat, downhill, rollback, hiddenCup]) {
      const { shot, height, hole } = f
      const view = planChip(hole, height, shot, aspect)
      assert.ok(view, hole.name)
      if (f === flat) assert.equal(view.track, undefined)
      if (f === downhill) assert.ok(view.eye.y >= height(shot.from.x, shot.from.z) + 4.9)
      if (f === hiddenCup) assert.ok(view.track > 0)
      const camera = new PerspectiveCamera(view.fov, aspect, 0.045, 3200)
      camera.position.copy(view.eye)
      for (let i = 0; i <= 100; i++) {
        const ms = (shot.duration * i) / 100
        const ball = sampleShot(shot, playbackFraction(shot, ms))
        const p = ballCenter(new Vector3(), ball, height(ball.x, ball.z), shot.air, ms)
        camera.lookAt(chipFocus(new Vector3(), view, p, ms))
        camera.updateMatrixWorld()
        const projected = p.clone().project(camera)
        assert.ok(Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && Math.abs(projected.z) < 1)
        const point = new Vector3()
        for (let j = 1; j < 100; j++) {
          point.lerpVectors(view.eye, p, j / 100)
          assert.ok(point.y >= height(point.x, point.z), hole.name + ' terrain at ' + ms)
        }
      }
    }
  }
})

test('power lock anticipates the clean shot, caches the view and hands off to the authoritative packet', () => {
  for (const { hole, height, shot, wind } of [flat, downhill, rollback, hiddenCup]) {
    const choose = greensideCamera(hole, height)
    const { from, address, club, spin, power } = shot
    const before = JSON.stringify({ from, wind, shot })
    const swing = { phase: 'strike', start: 50, power }
    const preview = (state) => choose(16 / 9, null, from, address, club, wind, state, spin)
    assert.equal(preview({ phase: 'power' }), null)
    const view = preview(swing)
    assert.ok(view)
    assert.equal(preview({ ...swing, contact: 650 }), view)
    const packet = JSON.parse(JSON.stringify(shot))
    const live = choose(16 / 9, packet)
    assert.deepEqual(live, view)
    assert.equal(choose(16 / 9, packet), live)
    assert.deepEqual(choose(390 / 844, packet), planChip(hole, height, packet, 390 / 844))
    assert.equal(choose(390 / 844, { ...packet, water: {} }), null)
    assert.equal(preview(null), null)
    assert.equal(JSON.stringify({ from, wind, shot }), before)
  }
})

test('the phone radar and toolbar cannot hide a crosswind chip on Whale’s Back', () => {
  const width = 390,
    height = 782
  const panels = [
    { left: 276, right: 382, top: 122, bottom: 256 },
    { left: 226, right: 382, top: 70, bottom: 114 },
  ]
  const readHud = () => hudBounds({ left: 0, top: 62, width, height }, panels)
  for (const power of [(544 / 1350) ** 1.4, 0.32]) {
    const f = fixture(tidelineFull.holes[12], { x: 28, z: -289 }, power, 18, 5.930194919352676)
    const view = planChip(f.hole, f.height, f.shot, width / height, readHud)
    assert.ok(view)
    const camera = new PerspectiveCamera(view.fov, width / height, 0.045, 3200)
    camera.position.copy(view.eye)
    for (let ms = 0; ms < f.shot.duration; ms += 1000 / 60) {
      const b = sampleShot(f.shot, playbackFraction(f.shot, ms))
      const point = ballCenter(new Vector3(), b, f.height(b.x, b.z), f.shot.air, ms)
      camera.lookAt(chipFocus(new Vector3(), view, point, ms))
      camera.updateMatrixWorld()
      point.project(camera)
      const x = ((point.x + 1) * width) / 2,
        y = 62 + ((1 - point.y) * height) / 2
      for (const rect of panels)
        assert.ok(x + 6 < rect.left || x - 6 > rect.right || y + 6 < rect.top || y - 6 > rect.bottom)
    }
  }
})

test('the downswing and contact clear the bottom panel before it disappears', () => {
  const width = 390,
    height = 782
  const controls = { top: 668 }
  const f = fixture(tidelineFull.holes[15], { x: 30, z: -494 }, 0.17, 6, 0)
  const readHud = () => hudBounds({ left: 0, top: 62, width, height }, [], controls)
  const view = planChip(f.hole, f.height, f.shot, width / height, readHud)
  const p = f.shot.from
  const ball = new Vector3(p.x, f.height(p.x, p.z) + 0.089, p.z)
  const camera = new PerspectiveCamera(view.fov, width / height, 0.045, 3200)
  camera.position.copy(view.eye)
  camera.lookAt(chipFocus(new Vector3(), view, ball, -1))
  camera.updateMatrixWorld()
  const screenY = 62 + ((1 - ball.project(camera).y) * height) / 2
  assert.ok(screenY < controls.top - 20)
})
