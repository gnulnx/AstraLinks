import assert from 'node:assert/strict'
import test from 'node:test'
import {
  distance,
  holeNumber,
  lie,
  rankedCourses,
  tideline,
  tidelineBack,
  tidelineFull,
  validCourse,
} from '../src/golf/course.js'
import { dailyHole } from '../src/golf/daily.js'
import { scoreLink, sharedWind } from '../src/golf/share.js'

const origin = 'http://127.0.0.1'
const expected = [
  ['landing', 4, 360],
  ['ebb', 5, 535],
  ['cathedral', 4, 415],
  ['whale', 4, 282],
  ['bellows', 3, 138],
  ['blowdown', 4, 395],
  ['staircase', 5, 505],
  ['glass', 3, 190],
  ['lastlight', 4, 440],
]

test('Tideline previews retain their hole number, scorecard yardage and practice link', () => {
  assert.equal(tideline.holes.length, 9)
  assert.equal(rankedCourses.get('tideline'), tideline)
  const available = tidelineBack.holes.map((h) => h.layout)
  assert.ok(available.includes('bellows'))
  assert.deepEqual(
    available,
    expected.map(([layout]) => layout).filter((layout) => available.includes(layout)),
  )
  assert.ok(validCourse(structuredClone(tidelineFull)))
  for (const [i, h] of tidelineBack.holes.entries()) {
    const number = expected.findIndex(([layout]) => layout === h.layout) + 10
    assert.equal(holeNumber(tidelineBack, i), number)
    assert.equal(holeNumber(tidelineFull, i + 9), number)
    assert.deepEqual([h.layout, h.par, Math.round(distance(h.tee, h.pin))], expected[number - 10])
    assert.equal(lie(h, h.tee), 'Tee')
    assert.equal(lie(h, h.pin), 'Green')
    const wind = { mph: 12, heading: Math.PI }
    const round = { wind, players: [{ scores: [h.par] }] }
    const url = new URL(scoreLink({ practice: number, holes: [h] }, round, null, origin))
    assert.equal(url.searchParams.get('practice'), h.layout)
    assert.deepEqual(sharedWind(url.searchParams), [wind])
  }
})

test('completed routes unlock rankings and challenges without changing the daily rotation', () => {
  const ready = tidelineBack.holes.length === expected.length
  assert.equal(rankedCourses.has('back'), ready)
  assert.equal(rankedCourses.has('full'), ready)
  const start = Date.UTC(2026, 11, 12)
  for (let n = 0; n < 36; n++)
    assert.equal(dailyHole(start + n * 86400000).hole, tideline.holes[n % tideline.holes.length])
  assert.equal(dailyHole(start - 86400000).hole, tideline.holes.at(-1))
  for (const [id, course] of rankedCourses) {
    const winds = course.holes.map((_, i) => ({ mph: 12, heading: Math.PI / (i + 1) }))
    const scores = course.holes.map((h) => h.par)
    const url = new URL(scoreLink(course, { winds, players: [{ scores }] }, null, origin))
    assert.equal(url.searchParams.get('course') || 'tideline', id)
    assert.equal(Number(url.searchParams.get('beat')), course.holes.length === 18 ? 72 : 36)
    assert.deepEqual(sharedWind(url.searchParams, course.holes.length), winds)
  }
})
