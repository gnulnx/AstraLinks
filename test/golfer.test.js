import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { blankHole, distance, stormbreak, coastalNine } from '../src/golf/course.js'
import { clubsAtAddress, golfPose, strokePhase, birdieMotion } from '../src/golf/pose.js'
import { newRound, sampleShot, takeShot } from '../src/golf/round.js'
import { playbackFraction, STRIKE_MS } from '../src/golf/swing.js'

test('shoes pivot on their toes and the hands stay on the shaft through every stroke', () => {
  for (const [club, spec] of clubsAtAddress.entries()) {
    const address = golfPose(club, 0)
    for (let i = -50; i <= 50; i++) {
      const phase = (i / 50) * (club === 5 ? 1 : i < 0 ? spec.coil : spec.finish)
      const p = golfPose(club, phase)
      const axis = spec.shaft.clone().normalize().applyQuaternion(p.clubRotation)
      for (const [index, leg] of p.legs.entries()) {
        assert.deepEqual(leg.toe, address.legs[index].toe)
        const { hand, side } = p.arms[index]
        assert.ok(hand.distanceTo(p.grip.clone().addScaledVector(axis, side * 0.052)) < 1e-8)
      }
      if (club === 5) {
        assert.deepEqual(p.hips, address.hips)
        assert.deepEqual(p.pelvis, address.pelvis)
      }
    }
  }
})

test('a drive turns the shoulders, transfers weight and lifts the heel more than a pitch', () => {
  function stroke(club, power) {
    const setup = golfPose(club, 0)
    const top = golfPose(club, strokePhase(0, { phase: 'strike', start: 0, power }, null, 0, club))
    const finish = golfPose(club, strokePhase(0, null, { power }, 540, club))
    return {
      width: distance(setup.legs[0].toe, setup.legs[1].toe),
      turn: setup.chest.angleTo(top.chest),
      weight: Math.abs(finish.pelvis.z - finish.legs[0].ankle.z),
      heel: new Vector3(-0.28, 0.02, 0).applyQuaternion(finish.legs[1].q).y,
      hands: finish.grip.y,
    }
  }
  const drive = stroke(0, 1),
    pitch = stroke(4, 0.4)
  assert.ok(drive.width > pitch.width + 0.25)
  assert.ok(drive.turn > 1.45 && pitch.turn < 1)
  assert.ok(drive.weight < 0.11)
  assert.ok(drive.heel > pitch.heel + 0.05)
  assert.ok(drive.hands > 1.65 && pitch.hands < 1.2)
})

test('a timed release reaches the ball at launch, with no early contact or backward playback', () => {
  for (const course of [coastalNine, stormbreak]) {
    for (const [club, spec] of clubsAtAddress.entries()) {
      const r = newRound(course)
      r.wind.mph = 0
      const shot = takeShot(course, r, { aim: 0, club, power: club === 4 ? 0.44 : 0.93 })
      const release = {
        phase: 'strike',
        start: 0,
        power: shot.power,
        input: {},
        release: 74,
        contact: STRIKE_MS + 74,
      }
      const before = strokePhase(release.contact - 1, release, null, -1, club)
      const contact = strokePhase(release.contact, null, shot, 0, club)
      assert.ok(before < 0)
      assert.equal(contact, 0)
      const head = (phase) => {
        const p = golfPose(club, phase)
        return spec.head.clone().sub(spec.grip).applyQuaternion(p.clubRotation).add(p.grip)
      }
      // The face is the near surface of each head, not its centre.
      assert.ok(head(before).z > head(contact).z)
      const face = head(contact).sub(new Vector3(0, 0, club < 2 ? 0.07 : 0.025))
      assert.ok(Math.abs(face.distanceTo(new Vector3(0, 0.089, 0)) - 0.082) < 0.005)
      let previous = 0
      for (let i = 0; i <= 240; i++) {
        const t = playbackFraction(shot, (shot.duration * i) / 240)
        assert.ok(t >= previous && t <= 1)
        previous = t
      }
      assert.equal(playbackFraction(shot, 0), 0)
      assert.equal(playbackFraction(shot, shot.duration), 1)
      assert.ok(distance(shot.from, sampleShot(shot, playbackFraction(shot, 16))) > 0)
    }
  }
})

test('a long birdie putt starts a step before the cup, pumping only after the drop', () => {
  const hole = blankHole(1)
  hole.par = 3
  hole.pin = { x: 0, z: -13 }
  const c = { holes: [hole] }
  function hit(aim, strokes = 1) {
    const r = newRound(c)
    r.players[0].strokes = strokes
    const shot = takeShot(c, r, { club: 5, aim, power: 0.62 })
    return { shot, player: r.players[0] }
  }
  const { shot: drop, player } = hit(0)
  assert.deepEqual(player.scores, [2])
  const { shot: lip, player: again } = hit(0.018)
  assert.equal(again.done, false)
  for (const shot of [drop, lip]) {
    const { at } = shot.reaction
    const hopeful = birdieMotion(shot, at - 150)
    assert.ok(hopeful.step > 0 && hopeful.step < 1)
    assert.equal(hopeful.pump, 0)
    assert.equal(hopeful.release, 0)
    assert.ok(distance(sampleShot(shot, (at - 150) / shot.duration), hole.pin) > 0.1)
    assert.ok(distance(sampleShot(shot, at / shot.duration), hole.pin) < 0.28)
    assert.deepEqual(sampleShot(shot, 1), shot.to)
  }
  assert.equal(birdieMotion(drop, drop.reaction.at + 450).step, 1)
  assert.ok(birdieMotion(drop, drop.reaction.at + 450).pump > 0.98)
  assert.deepEqual(birdieMotion(lip, lip.reaction.at), birdieMotion(lip, lip.duration))
  assert.ok(distance(lip.to, hole.pin) > 1)
  assert.equal(hit(0.2).shot.reaction, undefined)
  assert.equal(hit(0, 2).shot.reaction, undefined)
})

test('a tap-in birdie leaves the putter at impact before stepping into the flex', () => {
  const shot = { power: 0.05, reaction: { at: 190, roll: 190, sunk: true, kind: 'birdie' } }
  assert.deepEqual(golfPose(5, 0, { shot, elapsed: 0 }), golfPose(5, 0, { elapsed: 0 }))
  assert.ok(birdieMotion(shot, 625).pump > 0.98)
})

const celebrationDurations = { eagle: 2100, albatross: 2400, ace: 2800 }

function celebrationPose(kind, time, club = 2, ground) {
  const at = 1600
  const shot = { power: 1, reaction: { at, roll: at, sunk: true, kind } }
  const elapsed = at + time
  const phase = strokePhase(elapsed, null, shot, elapsed, club)
  return golfPose(club, phase, { shot, elapsed, ground })
}

test('eagle pumps twice, double eagle spreads the arms, and an ace jumps with both hands raised', () => {
  const fist = (time) => {
    const { shoulder, arms } = celebrationPose('eagle', time)
    return arms[1].hand.y - shoulder.y
  }
  assert.ok(fist(535) > fist(810) + 0.5)
  assert.ok(fist(1125) > fist(810) + 0.4)

  const wings = celebrationPose('albatross', 830)
  assert.ok(wings.arms[0].hand.distanceTo(wings.arms[1].hand) > 1.5)
  assert.ok(wings.legs.every(({ toe }) => toe.y < 1e-10))

  const jump = celebrationPose('ace', 770)
  assert.ok(jump.arms.every(({ hand }) => hand.y > jump.shoulder.y + 0.3))
  assert.ok(jump.legs.every(({ toe }) => toe.y > 0.25))
  assert.ok(celebrationPose('ace', 1480).legs.every(({ toe }) => toe.y < 1e-10))
})

test('celebrations unwind after the drop and keep the lead hand on the club through sloping lies', () => {
  for (const [club, spec] of clubsAtAddress.entries()) {
    for (const [kind, duration] of Object.entries(celebrationDurations)) {
      const before = celebrationPose(kind, -15, club)
      assert.equal(before.release, 0)
      const phase = strokePhase(0, null, { power: 1 }, 1585, club)
      assert.deepEqual(before, golfPose(club, phase, { elapsed: 1585 }))

      for (const ground of [(x, z) => -0.36 * x - 0.17 * z, (x, z) => 0.2 * x - 0.45 * z]) {
        let previousHead
        for (let time = 0; time <= duration; time += 16) {
          const { arms, legs, grip, clubRotation } = celebrationPose(kind, time, club, ground)
          const shaft = spec.shaft.clone().normalize().applyQuaternion(clubRotation)
          const held = grip.clone().addScaledVector(shaft, -0.052)
          assert.ok(held.distanceTo(arms[0].hand) < 1e-8)
          const head = spec.head.clone().sub(spec.grip).applyQuaternion(clubRotation).add(grip)
          if (previousHead) assert.ok(head.distanceTo(previousHead) < 0.35)
          if (time >= 420) {
            assert.ok(head.y > ground(head.x, head.z) + 0.12)
            assert.ok(legs.every(({ hip, ankle }) => hip.distanceTo(ankle) < 0.902))
            assert.ok(arms.every(({ socket, hand }) => socket.distanceTo(hand) < 0.704))
          }
          previousHead = head
        }
      }
    }
  }
})

test('a sloping lie seats the toes on the turf without lifting the clubhead off the ball', () => {
  const ground = (x, z) => -0.36 * x - 0.17 * z
  for (const [club, spec] of clubsAtAddress.entries()) {
    const pose = golfPose(club, 0, { ground })
    for (const { toe, q } of pose.legs) {
      assert.equal(toe.y, ground(toe.x, toe.z))
      const sole = new Vector3(-0.26, 0, 0).applyQuaternion(q).add(toe)
      assert.ok(Math.abs(sole.y - ground(sole.x, sole.z)) < 1e-6)
    }
    const head = spec.head.clone().sub(spec.grip).applyQuaternion(pose.clubRotation).add(pose.grip)
    assert.ok(head.distanceTo(spec.head) < 1e-6)
  }
})

test('the drive and pitch clear the moving clubface in the first frame after contact', () => {
  for (const [club, power] of [
    [0, 0.98],
    [4, 0.39],
  ]) {
    const r = newRound(stormbreak)
    r.wind.mph = 0
    const shot = takeShot(stormbreak, r, { club, power, aim: 0 })
    const spec = clubsAtAddress[club]
    const elapsed = 1000 / 60
    const phase = strokePhase(0, null, shot, elapsed, club)
    const pose = golfPose(club, phase)
    const head = spec.head.clone().sub(spec.grip).applyQuaternion(pose.clubRotation).add(pose.grip)
    const ball = sampleShot(shot, playbackFraction(shot, elapsed))
    assert.ok(ball.z < head.z - 0.08)
  }
})
