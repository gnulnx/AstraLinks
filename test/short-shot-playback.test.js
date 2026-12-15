import assert from 'node:assert/strict'
import test from 'node:test'
import { bearing, distance, stormbreak, tidelineFull } from '../src/golf/course.js'
import { clubsAtAddress, golfPose, strokePhase } from '../src/golf/pose.js'
import { clubs, newRound, nominalCarry, sampleShot, takeShot } from '../src/golf/round.js'
import { playbackFraction } from '../src/golf/swing.js'

function hit(hole, from, input, wind = { mph: 0, heading: 0 }) {
  const course = { holes: [hole] }
  const round = newRound(course, 1, wind)
  Object.assign(round.players[0], { ball: from, strokes: 1 })
  return takeShot(course, round, { aim: bearing(from, hole.pin), ...input })
}

function loftedShot(yards) {
  return {
    club: 4,
    power: 0.3,
    from: { x: 0, z: 0 },
    to: { x: 0, z: -28 },
    duration: 2000,
    path: [{ x: 0, z: -20 }, { x: 0, z: -28 }],
    air: { end: { x: 0, z: -20 }, fraction: 0.75, peak: (yards * clubs[4].loft) / 0.91, launch: 0.09, travel: 1 },
  }
}

test('the short clock uses nominal strike distance and blends into the existing chase', () => {
  const chip = loftedShot(22)
  assert.equal(nominalCarry(chip), 22)
  for (const elapsed of [-10, 0, 16, 350, 1500, 1800, 2000, 2200]) {
    assert.equal(playbackFraction(chip, elapsed), Math.min(1, Math.max(0, elapsed / chip.duration)))
  }
  assert.deepEqual(sampleShot(chip, playbackFraction(chip, 1500)), chip.air.end)
  assert.deepEqual(sampleShot(chip, playbackFraction(chip, 2000)), chip.to)

  const pitch = loftedShot(27)
  const legacy = { ...pitch, club: undefined }
  const elapsed = 350
  const linear = elapsed / pitch.duration
  const chase = playbackFraction(legacy, elapsed)
  assert.equal(nominalCarry(legacy), Infinity)
  assert.equal(nominalCarry({ ...pitch, air: { ...pitch.air, peak: null } }), Infinity)
  assert.ok(Math.abs(playbackFraction(pitch, elapsed) - (linear + chase) / 2) < 1e-12)
  for (const boundary of [22, 32]) {
    const lower = playbackFraction(loftedShot(boundary - 0.001), elapsed)
    const upper = playbackFraction(loftedShot(boundary + 0.001), elapsed)
    assert.ok(Math.abs(lower - upper) < 1e-7)
  }
  assert.equal(playbackFraction(loftedShot(35), elapsed), chase)
})

test('long strikes blocked by terrain retain chase timing even with short actual carry', () => {
  const hole = tidelineFull.holes[2]
  const from = { x: 1 / 3, z: -169.33333333333334 }
  const shot = hit(hole, from, { club: 0, power: 0.7 })
  assert.ok(distance(shot.from, shot.air.end) < 22)
  assert.ok(nominalCarry(shot) > 32)
  for (const elapsed of [0, 16, 280, 600, shot.duration]) {
    assert.equal(playbackFraction(shot, elapsed), playbackFraction({ ...shot, club: undefined }, elapsed))
  }
})

test('live hole-outs keep the original cup contact and celebration times at 1x', () => {
  const chip = loftedShot(14)
  const shot = { ...chip, duration: 3590, reaction: { roll: 2000, at: 2000, sunk: true, kind: 'birdie' } }
  for (const elapsed of [0, 120, 1000, 1999, 2000, 2800, 3590]) {
    const fraction = playbackFraction(shot, elapsed)
    assert.equal(fraction, elapsed / shot.duration)
    const live = sampleShot(shot, fraction)
    const normal = sampleShot(chip, elapsed / chip.duration)
    assert.ok(distance(live, normal) < 1e-12)
    assert.ok(Math.abs((live.y ?? 0) - (normal.y ?? 0)) < 1e-12)
  }
  assert.deepEqual(sampleShot(shot, playbackFraction(shot, shot.reaction.at)), shot.to)
  const splash = { ...chip, water: { contact: 1360 } }
  assert.equal(playbackFraction(splash, 350), playbackFraction({ ...splash, club: undefined }, 350))
  const putt = { ...chip, air: null, club: 5, putt: true }
  assert.equal(playbackFraction(putt, 350), 350 / putt.duration)
})

test('short strokes clear the clubface after contact from 30 to 120 Hz', () => {
  const hole = tidelineFull.holes[2]
  const from = { x: 1 / 3, z: -169.33333333333334 }
  const aim = bearing(from, hole.pin)
  const chip = hit(hole, from, { club: 4, power: 0.18, timing: -0.8 }, { heading: aim - Math.PI / 2, mph: 18 })
  const forward = (p) => (p.x - from.x) * Math.sin(aim) - (p.z - from.z) * Math.cos(aim)
  const spec = clubsAtAddress[chip.club]
  function gap(elapsed, replay = false) {
    const phase = strokePhase(0, null, chip, elapsed, chip.club, replay)
    const { clubRotation, grip } = golfPose(chip.club, phase)
    const head = spec.head.clone().sub(spec.grip).applyQuaternion(clubRotation).add(grip)
    return forward(sampleShot(chip, playbackFraction(chip, elapsed))) + head.z
  }
  assert.ok(gap(1000 / 60, true) < 0.08)
  for (const rate of [30, 45, 60, 90, 120]) {
    for (let frame = 1; (frame * 1000) / rate <= 120; frame++) {
      assert.ok(gap((frame * 1000) / rate) >= 0.08, `clubface clearance at ${rate} Hz, frame ${frame}`)
    }
  }

  const drive = hit(stormbreak.holes[0], stormbreak.holes[0].tee, { club: 0, power: 0.9 })
  for (const elapsed of [16, 120, 410]) {
    assert.equal(strokePhase(0, null, drive, elapsed, drive.club), strokePhase(0, null, drive, elapsed, drive.club, true))
  }
})
