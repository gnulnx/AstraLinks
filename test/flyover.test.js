import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { clearGroundView, courseCamera, headlandPass } from '../src/golf/camera.js'
import { blankHole, coastalNine, distance, lie, tidelineFull, timberfallFull } from '../src/golf/course.js'
import { flyoverClock, playerFlyover } from '../src/golf/flyover.js'
import { isNarrows } from '../src/golf/narrows.js'
import { setupShot } from '../src/golf/round.js'
import { createTerrain } from '../src/golf/terrain.js'

test('a delayed first render and a background tab cannot skip the opening', () => {
  const progress = flyoverClock(7000)
  assert.equal(progress(4500), 0)
  assert.equal(progress(4500), 0)
  assert.ok(progress(32000) < 0.03)
  for (let now = 32100; now <= 39000; now += 100) progress(now)
  assert.equal(progress(39100), 1)
})

test('flyovers leave the current camera and clear the ground on every course', () => {
  const custom = blankHole(1)
  custom.tee = { x: 26, z: 17 }
  custom.fairway = [{ x: -20, z: -80 }, { x: -20, z: -80 }, { x: 40, z: -210 }]
  const holes = [...timberfallFull.holes, ...tidelineFull.holes, ...coastalNine.holes, custom]
  for (const hole of holes) {
    const { tee, pin } = hole
    const terrain = createTerrain(hole)
    const { height, plan } = terrain
    const tour = plan && !plan.alpine ? headlandPass(terrain) : null
    const lies = [tee, ...hole.fairway, ...hole.bunkers, { x: pin.x + 3, z: pin.z + 4 }]
    for (const ball of lies) {
      if (lie(hole, ball) === 'Water') continue
      const { aim } = setupShot(hole, ball, height(pin.x, pin.z) - height(ball.x, ball.z))
      for (const aspect of [0.46, 16 / 9]) {
        const eye = new Vector3(), look = new Vector3()
        const angle = courseCamera(eye, look, aspect, height, ball, aim + 0.12, 'aim', 0, null, tee,
          isNarrows(hole), plan?.hole.pin, plan?.alpine)
        clearGroundView(eye, new Vector3(ball.x, height(ball.x, ball.z) + 0.089, ball.z), height)
        const start = eye.clone(), gaze = look.clone()
        const fly = playerFlyover(hole, height, ball, eye, look, angle, tour)
        const label = hole.name + ' ' + ball.x + ',' + ball.z
        const previous = eye.clone()
        for (let i = 0; i <= 140; i++) {
          const fov = fly(eye, look, i / 140, aspect)
          if (!i) {
            assert.equal(fov, angle, label)
            assert.deepEqual(eye, start, label)
            assert.deepEqual(look, gaze, label)
          }
          assert.ok(eye.distanceTo(previous) < 13, label + ' jumped')
          assert.ok(eye.y >= height(eye.x, eye.z) + 0.6, label + ' below ground')
          assert.ok(look.distanceTo(eye) > 1 && fov > 0 && fov < 120, label)
          previous.copy(eye)
        }
        if (ball !== tee || !tour) assert.ok(distance(look, pin) < 0.01, label + ' missed flag')
      }
    }
  }
})
