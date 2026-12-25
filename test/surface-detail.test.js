import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Raycaster, Vector3 } from 'three'
import { timberfallFull, bearing, distance, lie } from '../src/golf/course.js'
import { newRound, takeShot, setupShot } from '../src/golf/round.js'
import { clearGroundView, courseCamera } from '../src/golf/camera.js'
import { ballCenter } from '../src/golf/greenside.js'
import { createTerrain } from '../src/golf/terrain.js'
import { buildLand } from '../src/golf/cove-land.js'
import { lake } from '../src/golf/alpine-materials.js'
import { surfaceDetail } from '../src/golf/surface-detail.js'

function play(layout, club, heading, angle, power, mph = 14) {
  const hole = timberfallFull.holes.find((h) => h.layout === layout)
  const { tee, pin } = hole
  const course = { holes: [hole] }
  const round = newRound(course, 1, { mph, heading: (heading * Math.PI) / 180 })
  const shot = takeShot(course, round, {
    club,
    aim: bearing(tee, pin) + (angle * Math.PI) / 180,
    power,
    timing: 0,
  })
  const terrain = createTerrain(hole)
  const world = new Group()
  buildLand(world, hole, terrain, null, { value: 0 })
  const ground = world.children.filter((m) => m.userData.playingSurface)
  const detail = surfaceDetail(world, hole, terrain)
  return { world, ground, detail, hole, shot, round, terrain }
}

function checkContact(ground, { height }, point) {
  const { x, z } = point
  const down = new Raycaster(new Vector3(x, 250, z), new Vector3(0, -1, 0))
  const [hit] = down.intersectObjects(ground, false)
  assert.ok(hit)
  const errorIn = Math.abs(hit.point.y - height(x, z)) * 36
  assert.ok(errorIn < 0.85, 'ground mismatch in inches: ' + errorIn)
}

function buffers(ground) {
  return ground.map((m) => m.geometry)
}
function bytes(ground) {
  return buffers(ground).reduce(
    (total, g) =>
      total +
      g.index.array.byteLength +
      Object.values(g.attributes).reduce((sum, a) => sum + a.array.byteLength, 0),
    0,
  )
}

test('The Plunge keeps the ball and stance on visible rough below lake level', () => {
  const { world, detail, hole, shot, round, terrain } = play('plunge', 0, 90, -6, 0.6, 17)
  lake(world, { value: 0 }, false)
  detail(shot.to)
  world.updateMatrixWorld()
  const { x, z } = shot.to
  const rise = terrain.height(hole.pin.x, hole.pin.z) - terrain.height(x, z)
  assert.equal(round.last, 'Clean strike · 213 yd · Rough')
  assert.equal(Math.round(distance(shot.to, hole.pin)), 28)
  assert.equal(Math.round(rise), 14)
  const recovery = setupShot(hole, shot.to, rise)
  const top = (x, z) => {
    const down = new Raycaster(new Vector3(x, 250, z), new Vector3(0, -1, 0))
    return down.intersectObjects(world.children, false)[0]
  }
  for (const offset of [0, -0.9, -1.3]) {
    const px = x + offset * Math.cos(recovery.aim)
    const pz = z + offset * Math.sin(recovery.aim)
    assert.equal(top(px, pz)?.object.userData.playingSurface, true, 'water covers the rough at offset ' + offset)
  }
  // The terrain still draws the carry hazard. The lake continues beyond all four edges.
  assert.equal(lie(hole, { x: 0, z: -90 }), 'Water')
  assert.equal(top(0, -90)?.point.y, 0)
  for (const [x, z] of [[250, -90], [-250, -90], [0, 110], [0, -350]]) {
    assert.ok(Math.abs(top(x, z)?.point.y + 0.04) < 1e-6, 'missing lake at ' + [x, z])
  }
  takeShot({ holes: [hole] }, round, { ...recovery, power: 0.5, timing: 0 })
  assert.equal(round.last, 'Clean strike · 28 yd · Green')
  assert.equal(round.players[0].strokes, 2)
})

test('a saved rough recovery and the animated roll agree with visible turf and stance', () => {
  for (const resume of [true, false]) {
    const { ground, detail, hole, shot, round, terrain } = play('needle', 2, 86, -4, 1)
    assert.equal(round.last, 'Clean strike · 181 yd · Rough')
    assert.equal(Math.round(distance(shot.to, hole.pin)), 27)
    const before = structuredClone(round)
    const original = buffers(ground)
    const disposed = new Set()
    for (const g of original) {
      g.addEventListener('dispose', () => disposed.add(g))
      assert.equal(g.attributes.normal.normalized, true)
      assert.equal(g.attributes.cut.normalized, true)
      assert.ok(g.attributes.position.array instanceof Float32Array)
    }
    if (!resume) {
      detail(hole.tee)
      detail(shot.from, shot)
      for (const p of shot.path) checkContact(ground, terrain, p)
    }
    detail(shot.to)
    const current = buffers(ground)
    assert.ok(disposed.size > 0 && disposed.size < ground.length)
    original.forEach((g, i) => assert.equal(disposed.has(g), current[i] !== g))
    const { x, z } = shot.to
    const { aim } = setupShot(hole, shot.to, terrain.height(hole.pin.x, hole.pin.z) - terrain.height(x, z))
    for (const offset of [0, -0.9, -1.3]) {
      checkContact(ground, terrain, { x: x + offset * Math.cos(aim), z: z + offset * Math.sin(aim) })
    }
    for (let i = 0; i < 60; i++) detail({ ...shot.to })
    buffers(ground).forEach((g, i) => assert.equal(g, current[i]))
    assert.deepEqual(before, round)
    // The previous full-precision surface used 2,923,776 bytes on this hole.
    assert.ok(bytes(ground) < 2500000)
  }
})

test('the view clears a true foreground bank without moving the player or the ball', () => {
  const { ground, detail, hole, shot, terrain } = play('needle', 1, 81, -18, 0.79)
  detail(shot.to)
  const { height } = terrain
  const { x, z } = shot.to
  const { aim } = setupShot(hole, shot.to, height(hole.pin.x, hole.pin.z) - height(x, z))
  const eye = new Vector3(),
    look = new Vector3()
  courseCamera(eye, look, 1.7, height, shot.to, aim, 'aim', 0, null, hole.tee, false, hole.pin, true)
  const ball = ballCenter(new Vector3(), shot.to, height(x, z))
  const blocked = () =>
    new Raycaster(eye, ball.clone().sub(eye).normalize(), 0, eye.distanceTo(ball)).intersectObjects(
      ground,
      false,
    ).length > 0
  assert.ok(blocked())
  clearGroundView(eye, ball, height)
  assert.ok(!blocked())
  const once = eye.clone()
  clearGroundView(eye, ball, height)
  assert.ok(eye.distanceTo(once) < 1e-8)
})

test('a long diagonal run on The Switchback keeps local detail bounded through replay', () => {
  const { ground, detail, hole, shot, terrain } = play('switchback', 0, 270, 24, 0.82)
  const base = bytes(ground)
  assert.ok(distance(shot.air.end, shot.to) > 85)
  detail(hole.tee, shot)
  const refined = bytes(ground)
  assert.ok(refined < 1.3 * base, 'base ' + base + ', refined ' + refined)
  for (let i = 0; i < shot.path.length; i += 5) checkContact(ground, terrain, shot.path[i])
  detail(shot.to)
  detail(shot.from, structuredClone(shot))
  assert.equal(bytes(ground), refined)
})
