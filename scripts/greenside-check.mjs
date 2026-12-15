// Deterministic stress sweep. Select extreme lies rather than estimating how
// often these situations occur in play. Run with npm run test:greenside.
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { tidelineFull, coastalNine, lie, bearing, distance } from '../src/golf/course.js'
import { newRound, takeShot, sampleShot, nominalCarry } from '../src/golf/round.js'
import { gradient } from '../src/golf/roll.js'
import { createTerrain } from '../src/golf/terrain.js'
import { CHIP_CARRY, playbackFraction } from '../src/golf/swing.js'
import { ballCenter, chipFocus, hudBounds, isGreensideChip, planChip } from '../src/golf/greenside.js'

const strikes = [
  // Club, power, wind speed, wind relative to aim, timing, spin
  [4, 0.06, 5, 0],
  [4, 0.12, 10, 90],
  [4, 0.18, 18, -90],
  [4, 0.24, 18, 180, 0, 'stop'],
  [4, 0.26, 12, 90, 0, 'spin'],
  [4, 0.285, 5, 0],
  [4, 0.32, 18, 0],
  [4, 0.18, 18, 90, 0.8],
  [4, 0.18, 18, -90, -0.8],
  [3, 0.2, 12, 90],
  [2, 0.19, 18, 180],
  [4, 0.95, 10, 90],
  [0, 1, 12, -90],
  [5, 0.8, 10, 90],
]
const offsets = [
  [-0.24, 0],
  [0.24, 0],
  [0, -0.24],
  [0, 0.24],
]
function* starts(hole, height) {
  function point(x, z) {
    const p = { x, z },
      d = distance(p, hole.pin),
      g = gradient(height, x, z)
    const f = (hole.pin.x - x) / d,
      b = (hole.pin.z - z) / d
    const slope = (Math.atan(Math.hypot(g.x, g.z)) * 180) / Math.PI
    return { p, d, slope, grade: g.x * f + g.z * b, side: g.x * b - g.z * f }
  }
  for (const bunker of hole.bunkers) {
    const options = []
    for (let j = -11; j <= 11; j++)
      for (let k = -11; k <= 11; k++) {
        if (j * j + k * k > 143) continue
        const x = bunker.x + (bunker.rx * j) / 12,
          z = bunker.z + (bunker.rz * k) / 12
        if (
          lie(hole, { x, z }) !== 'Bunker' ||
          offsets.some(([dx, dz]) => lie(hole, { x: x + dx, z: z + dz }) === 'Water')
        )
          continue
        options.push(point(x, z))
      }
    // Center, uphill, downhill, sidehill and nearest to the pin.
    for (const score of [
      (o) => -distance(o.p, bunker),
      (o) => o.grade,
      (o) => -o.grade,
      (o) => Math.abs(o.side),
      (o) => -o.d,
    ]) {
      const best = options.reduce((a, b) => (score(b) > score(a) ? b : a))
      yield best
      options.splice(options.indexOf(best), 1)
    }
  }
  for (const surface of ['Fairway', 'Rough', 'Green']) {
    const options = []
    for (let deg = 0; deg < 360; deg += 10)
      for (const r of [8, 12, 16, 18, 20, 22, 26, 30, 35]) {
        const o = point(
          hole.pin.x + r * Math.sin((deg * Math.PI) / 180),
          hole.pin.z - r * Math.cos((deg * Math.PI) / 180),
        )
        if (o.slope < 35 && lie(hole, o.p) === surface) options.push(o)
      }
    const cost = (o) => Math.abs(o.d - 16) + o.slope * 0.1
    if (options.length) yield options.sort((a, b) => cost(a) - cost(b))[0]
  }
}

const totals = { shots: 0, bunkers: 0, sand: 0, chips: 0, bunkerChips: 0, steepBunkerChips: 0, tracking: 0 }
const times = []
const screens = [
  {
    width: 1600,
    pixels: 900,
    panels: [
      { left: 1370, top: 76, right: 1580, bottom: 348 },
      { left: 1370, top: 18, right: 1580, bottom: 64 },
    ],
  },
  {
    width: 390,
    pixels: 782,
    panels: [
      { left: 276, top: 60, right: 382, bottom: 194 },
      { left: 226, top: 8, right: 382, bottom: 52 },
    ],
  },
]
function verify(hole, height, shot, { width, pixels, panels }, label) {
  const aspect = width / pixels
  const hud = hudBounds({ left: 0, top: 0, width, height: pixels }, panels, {
    top: pixels - (width === 390 ? 175 : 155),
  })
  const start = performance.now()
  const view = planChip(hole, height, shot, aspect, () => hud)
  times.push(performance.now() - start)
  assert.ok(view, label + ' has no view')
  const camera = new PerspectiveCamera(view.fov, aspect, 0.045, 3200)
  const point = new Vector3(),
    focus = new Vector3(),
    projected = new Vector3()
  camera.position.copy(view.eye)
  const end = shot.reaction?.roll ?? shot.duration
  for (let i = 0; i <= Math.ceil(end * 0.06); i++) {
    const ms = Math.min((i * 1000) / 60, end)
    const b = sampleShot(shot, playbackFraction(shot, ms))
    ballCenter(point, b, height(b.x, b.z), shot.air, ms)
    camera.lookAt(chipFocus(focus, view, point, ms))
    camera.updateMatrixWorld()
    projected.copy(point).project(camera)
    if (i === 0) assert.ok(projected.y >= hud.minY - 1e-6, label + ' behind swing panel')
    const x = ((projected.x + 1) * width) / 2,
      y = ((1 - projected.y) * pixels) / 2
    for (const rect of panels) {
      if (x + 6 >= rect.left && x - 6 <= rect.right && y + 6 >= rect.top && y - 6 <= rect.bottom)
        assert.fail(label + ' behind HUD at ' + ms)
    }
    assert.ok(
      Math.max(Math.abs(projected.x), Math.abs(projected.y), Math.abs(projected.z)) <= 1,
      label + ' out of frame at ' + ms,
    )
    // Recheck at twice the spatial resolution used by the planner.
    const n = Math.ceil(distance(view.eye, point) / 0.21)
    for (let j = 1; j < n; j++) {
      projected.lerpVectors(view.eye, point, j / n)
      if (height(projected.x, projected.z) > projected.y) assert.fail(label + ' behind terrain at ' + ms)
    }
  }
  return Boolean(view.track)
}
for (const hole of [...tidelineFull.holes, ...coastalNine.holes]) {
  const { height } = createTerrain(hole),
    course = { holes: [hole] }
  totals.bunkers += hole.bunkers.length
  for (const { p, slope } of starts(hole, height)) {
    const aim = bearing(p, hole.pin),
      sand = lie(hole, p) === 'Bunker'
    for (const [club, power, mph, relative, timing = 0, spin = 'none'] of strikes) {
      const heading = (aim + (relative * Math.PI) / 180 + 2 * Math.PI) % (2 * Math.PI)
      const round = newRound(course, 1, { mph, heading })
      round.players[0].ball = p
      round.players[0].strokes = 1
      const shot = takeShot(course, round, { aim, club, power, timing, spin })
      totals.shots++
      if (sand) totals.sand++
      const label = hole.name + ' ' + JSON.stringify({ p, club, power, timing, spin })
      const saved = JSON.stringify(shot)
      let previous = 0
      for (let i = 0; i <= 60; i++) {
        const ms = (shot.duration * i) / 60
        const f = playbackFraction(shot, ms)
        assert.ok(f >= previous && f <= 1, label)
        if (!shot.water && nominalCarry(shot) <= CHIP_CARRY) assert.equal(f, Math.min(1, ms / shot.duration))
        const b = sampleShot(shot, f)
        assert.ok(Number.isFinite(b.x) && Number.isFinite(b.z), label)
        previous = f
      }
      assert.deepEqual(sampleShot(shot, playbackFraction(shot, shot.duration)), shot.to)
      if (isGreensideChip(hole, shot)) {
        totals.chips++
        if (sand) totals.bunkerChips++
        if (sand && slope >= 25) totals.steepBunkerChips++
        const tracking = screens.map((screen) => verify(hole, height, shot, screen, label))
        if (tracking.some(Boolean)) totals.tracking++
      }
      assert.equal(JSON.stringify(shot), saved)
    }
  }
}
assert.ok(totals.bunkerChips >= 2000 && totals.steepBunkerChips >= 800)
times.sort((a, b) => a - b)
console.log('PASS greenside sweep', totals, 'p95 planning ms', times[Math.floor(times.length * 0.95)])
