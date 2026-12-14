import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { blankHole, rankedCourses, tidelineFull } from '../src/golf/course.js'
import { newRound, sampleShot, takeShot } from '../src/golf/round.js'
import { playbackFraction } from '../src/golf/swing.js'
import { exhibitions, replayFrame, routeFor } from '../src/golf/highlights.js'
import { highlightCamera } from '../src/golf/camera.js'

function putt(par, strokes, yards = 8) {
  const h = { ...blankHole(1), par }
  const course = { holes: [h] }
  const r = newRound(course)
  Object.assign(r.players[0], { ball: { x: 0, z: h.pin.z + yards }, strokes })
  return takeShot(course, r, { aim: 0, club: 5, power: yards / 24 })
}

test('ace takes precedence over score, routine birdies flex without interrupting play', () => {
  const ace = putt(3, 0)
  const albatross = putt(5, 1)
  const eagle = putt(4, 1)
  const birdie = putt(4, 2)
  const shots = [ace, albatross, eagle, birdie]
  assert.deepEqual(
    shots.map((s) => s.reaction.kind),
    ['ace', 'albatross', 'eagle', 'birdie'],
  )
  for (let i = 1; i < shots.length; i++) {
    assert.ok(shots[i - 1].highlight.quality > shots[i].highlight.quality)
  }
  const tap = putt(4, 2, 1)
  assert.equal(tap.reaction.kind, 'birdie')
  assert.equal(tap.highlight, undefined)
  assert.equal(putt(4, 3).highlight, undefined)
  assert.equal(putt(4, 3, 10).highlight.label, 'Long putt')
})

test('exhibition shots actually drop and replay once without changing live contact time', () => {
  const clips = exhibitions()
  assert.equal(clips.length, 2)
  for (const { shot, id, index } of clips) {
    const h = rankedCourses.get(id).holes[index]
    const saved = JSON.stringify(shot)
    assert.deepEqual(shot.to, h.pin)
    const { roll } = shot.reaction
    assert.equal(shot.reaction.kind, 'ace')
    assert.equal(playbackFraction(shot, roll), roll / shot.duration)
    const noReaction = { ...shot, reaction: undefined, duration: roll }
    for (const time of [0, 120, roll / 2, roll - 100]) {
      const live = sampleShot(shot, playbackFraction(shot, time))
      const normal = sampleShot(noReaction, playbackFraction(noReaction, time))
      assert.ok(Math.hypot(live.x - normal.x, live.z - normal.z) < 1e-8)
    }
    let previous = -1
    for (let ms = 0; ms <= 9000; ms += 50) {
      const { elapsed, fraction, ball, done } = replayFrame(shot, ms, true)
      assert.ok(fraction >= previous && fraction <= 1)
      previous = fraction
      if (done) {
        assert.deepEqual(ball, h.pin)
        break
      }
      const eye = new Vector3(),
        look = new Vector3()
      const fov = highlightCamera(
        eye,
        look,
        0.55,
        () => 0,
        new Vector3(ball.x, ball.y ?? 0, ball.z),
        shot,
        elapsed,
        'reel',
      )
      assert.ok(fov > 25 && fov < 80 && eye.y > 0 && eye.distanceTo(look) > 1)
    }
    assert.ok(replayFrame(shot, 6400, false).done)
    assert.ok(!replayFrame(shot, 6400, true).done)
    assert.equal(JSON.stringify(shot), saved)
  }
})

test('every shipped hole resolves to the same physical hole after a save or LAN round trip', () => {
  for (const course of rankedCourses.values()) {
    const saved = structuredClone(course)
    for (const [i, hole] of course.holes.entries()) {
      const { id, index } = routeFor(saved, i)
      assert.equal(rankedCourses.get(id).holes[index], hole)
    }
  }
  assert.deepEqual(routeFor(tidelineFull, 9), { id: 'back', index: 0 })
  assert.equal(routeFor({ holes: [blankHole(1)] }, 0), undefined)
})
