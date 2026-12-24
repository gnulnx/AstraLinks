import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Mesh, PlaneGeometry, PerspectiveCamera, Vector3 } from 'three'
import { bearing, coastalNine, lie, tidelineFull, timberfallFull } from '../src/golf/course.js'
import { createTerrain } from '../src/golf/terrain.js'
import { newRound, takeShot } from '../src/golf/round.js'
import { surfaceContacts, surfaceImpacts } from '../src/golf/surface-impacts.js'
import { sandView } from '../src/golf/greenside.js'

const wind = { heading: Math.PI / 2, mph: 8 }
const meadow = timberfallFull.holes[2]
const height = createTerrain(meadow).height
function sandSave() {
  const course = { holes: [meadow] }
  const round = newRound(course, 1, wind)
  const swing = (offset, club, power) =>
    takeShot(course, round, {
      aim: bearing(round.players[0].ball, meadow.pin) + (offset * Math.PI) / 180,
      club,
      power,
    })
  return [swing(-7, 2, 0.85), swing(-6, 4, 0.3)]
}

test('the Bell Meadow sand save leaves the plug and the pitch at first contact, before roll or celebration', () => {
  const [tee, recovery] = sandSave()
  assert.equal(lie(meadow, tee.to), 'Bunker')
  const [plug] = surfaceContacts(meadow, height, tee)
  assert.equal(plug.sand, true)
  assert.equal(plug.strike, false)
  assert.equal(plug.point, tee.air.end)
  assert.equal(plug.at, tee.duration - tee.air.rollMs)
  const [blast, pitch] = surfaceContacts(meadow, height, recovery)
  assert.equal(blast.point, recovery.from)
  assert.equal(blast.at, 0)
  assert.equal(blast.sand, true)
  assert.equal(blast.strike, true)
  assert.equal(pitch.sand, false)
  assert.equal(pitch.point, recovery.air.end)
  assert.notDeepEqual(pitch.point, recovery.to)
  assert.equal(pitch.at, recovery.reaction.roll * recovery.air.fraction)
  const skip = { ...recovery, air: { ...recovery.air, peak: 0.2 } }
  // A shallow skip doesn't dent the green, even from the same bunker.
  assert.equal(surfaceContacts(meadow, height, skip).length, 1)
  const wet = { ...recovery, water: { contact: 2700 } }
  assert.equal(surfaceContacts(meadow, height, wet)[1].at, 2700 * wet.air.fraction)
})

test('fairway irons cut turf, putts stay clean, and water, tree and wall hits never leave a pitch mark', () => {
  const [tee, recovery] = sandSave()
  const from = { x: 0, z: -117 }
  assert.equal(lie(meadow, from), 'Fairway')
  const iron = { ...tee, from }
  assert.equal(surfaceContacts(meadow, height, iron)[0].sand, false)
  assert.equal(surfaceContacts(meadow, height, iron)[0].strike, true)
  assert.deepEqual(surfaceContacts(meadow, height, { ...recovery, putt: true, club: 5 }), [])
  for (const flag of [{ tree: true }, { wall: true }, { end: { x: 360, z: -90 } }])
    assert.deepEqual(surfaceContacts(meadow, height, { ...tee, air: { ...tee.air, ...flag } }), [])
  assert.deepEqual(surfaceContacts(meadow, height, { ...tee, air: { ...tee.air, end: meadow.pin } }), [])
})

test('shot clock catches skipped contacts, holds during pause, rewinds in replay and caps old marks', () => {
  const [tee, recovery] = sandSave()
  const world = new Group()
  const ground = new Mesh(new PlaneGeometry(90, 90, 20, 20).rotateX(-Math.PI / 2).translate(0, 0, -140))
  ground.userData.playingSurface = true
  world.add(ground)
  const update = surfaceImpacts(world, meadow, height)
  const marks = () => world.children.filter((o) => o.isMesh && o !== ground)
  const cloud = () => world.children.find((o) => o.isPoints)
  const draw = (shot, ms, replay) =>
    update(shot, shot ? ms / shot.duration : 0, ms, ms / 1000, wind, replay, 720)
  const at = tee.duration * tee.air.fraction
  draw(tee, at - 1)
  assert.equal(marks().length, 0)
  draw(tee, at + 38)
  assert.equal(marks().length, 1)
  assert.ok(marks()[0].geometry.attributes.position.count > 0)
  assert.ok(cloud())
  draw(null, at + 1500)
  assert.equal(cloud(), undefined)
  assert.equal(marks().length, 1)
  draw(recovery, 200)
  const pattern = cloud().geometry.attributes.velocity.array
  draw(recovery, recovery.duration)
  assert.equal(marks().length, 3)
  draw(recovery, 200, 'instant')
  draw(recovery, 200, 'instant')
  assert.equal(marks().length, 2)
  assert.equal(cloud().material.uniforms.age.value, 0.2)
  assert.deepEqual(cloud().geometry.attributes.velocity.array, pattern)
  draw(recovery, recovery.duration, 'instant')
  assert.equal(marks().length, 3)
  for (let i = 0; i < 20; i++) draw({ ...tee }, tee.duration)
  assert.equal(marks().length, 16)
  draw(recovery, 200, 'reel')
  assert.equal(marks().length, 1)
  // Skipping out of playback must not schedule a new burst during address.
  draw(null, 210)
  assert.equal(marks().length, 2)
  assert.equal(world.children.filter((o) => o.isPoints).length, 1)
  draw(null, 6200)
  assert.equal(cloud(), undefined)
})

test('bunker address clears the rim and frames the ball on both built-in routes and editor terrain', () => {
  let count = 0
  const camera = new PerspectiveCamera()
  for (const hole of [...timberfallFull.holes, ...tidelineFull.holes, ...coastalNine.holes]) {
    const { height } = createTerrain(hole)
    for (const p of hole.bunkers) {
      if (lie(hole, p) !== 'Bunker') continue
      count++
      const ball = new Vector3(p.x, height(p.x, p.z) + 0.089, p.z)
      for (const aspect of [0.46, 1.78, 2.17])
        for (const view of [0, 1]) {
          const eye = camera.position,
            look = new Vector3()
          camera.fov = sandView(eye, look, height, ball, p, bearing(p, hole.pin), aspect, view, -1, 48)
          camera.aspect = aspect
          camera.lookAt(look)
          camera.updateProjectionMatrix()
          camera.updateMatrixWorld()
          const screen = ball.clone().project(camera)
          assert.ok(Math.abs(screen.x) < 0.8 && Math.abs(screen.y) < 0.43, hole.name)
          for (let j = 1; j < 45; j++) {
            const v = ball.clone().lerp(eye, j / 45)
            assert.ok(v.y > height(v.x, v.z), hole.name)
          }
        }
    }
  }
  assert.ok(count >= 150)
})
