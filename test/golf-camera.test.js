import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { courseCamera } from '../src/golf/camera.js'
import { blankHole, coastalNine, bearing, distance } from '../src/golf/course.js'
import { newRound, sampleShot, takeShot } from '../src/golf/round.js'
import { playbackFraction } from '../src/golf/swing.js'
import { createTerrain } from '../src/golf/terrain.js'

test('Coastal Nine and custom drives stay in frame from launch through roll', () => {
  const custom = blankHole(1)
  custom.tee = { x: 25, z: 10 }
  custom.terrain = [{ kind: 'hill', x: 10, z: -120, rx: 70, rz: 75, height: 25 }]
  const eye = new Vector3(),
    look = new Vector3()
  for (const hole of [...coastalNine.holes, custom]) {
    const course = { holes: [hole] }
    const round = newRound(course)
    round.wind = { mph: 9, heading: Math.PI / 2 }
    const { height } = createTerrain(hole)
    const shot = takeShot(course, round, { aim: bearing(hole.tee, hole.pin), power: 0.98, club: 0 })
    const carry = distance(shot.from, shot.air.end)
    if (carry > 65) {
      assert.ok(shot.air.chase)
      assert.ok(shot.duration >= 580 + 330 * Math.sqrt(carry) - 0.01)
    }
    for (const aspect of [0.5, 16 / 9]) {
      const camera = new PerspectiveCamera(32, aspect, 0.045, 3200)
      for (let i = 0; i <= 180; i++) {
        const ball = sampleShot(shot, playbackFraction(shot, (shot.duration * i) / 180))
        camera.fov = courseCamera(eye, look, aspect, height, ball, shot.aim, 'flight', null, shot, hole.tee)
        camera.position.copy(eye)
        camera.lookAt(look)
        camera.updateMatrixWorld()
        camera.updateProjectionMatrix()
        const h = height(ball.x, ball.z)
        const y = Math.max(h, ball.y ?? h) + (ball.hop || 0) + 0.089
        const p = new Vector3(ball.x, y, ball.z).project(camera)
        assert.ok(
          Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95 && p.z < 1,
          hole.name + ' frame ' + i + ' y=' + p.y,
        )
        assert.ok(eye.y >= height(eye.x, eye.z) + 1.24)
      }
    }
  }
})
