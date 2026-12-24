// Stress authoritative shots against actual indexed turf. Each trial starts
// with a fresh hole, so a previous shot cannot mask a missing subdivision.
import assert from 'node:assert/strict'
import { Group, Raycaster, Vector3 } from 'three'
import { timberfallFull, tidelineFull, coastalNine, bearing, distance } from '../src/golf/course.js'
import { createTerrain } from '../src/golf/terrain.js'
import { buildLand } from '../src/golf/cove-land.js'
import { buildLinksGround, linksBounds } from '../src/golf/ground-mesh.js'
import { surfaceDetail } from '../src/golf/surface-detail.js'
import { newRound, takeShot, range, clubs } from '../src/golf/round.js'

const full = process.argv.includes('--full')
const holes = [...timberfallFull.holes, ...tidelineFull.holes, ...coastalNine.holes]
const ray = new Raycaster(new Vector3(0, 250, 0), new Vector3(0, -1, 0))
const series = {}
let checked = 0
const examples = []

function* trials(hole) {
  const { tee, pin } = hole
  if (hole.layout === 'needle') {
    yield ['needle', tee, 2, 86, -4, 1]
    if (full) {
      for (const wind of [90, 72, 81, 99, 108]) {
        for (const [club, start] of [
          [2, 80],
          [1, 65],
        ]) {
          for (let angle = -19; angle <= 4; angle++)
            for (let power = start; power <= 100; power++)
              yield ['needle', tee, club, wind, angle, power / 100]
        }
      }
    }
  }
  const d = distance(tee, pin),
    f = Math.min(1, 148 / d)
  const from = { x: pin.x * (1 - f) + tee.x * f, z: pin.z * (1 - f) + tee.z * f }
  const center = (d * f) / range(hole, from, clubs[2])
  for (const wind of full ? [90, 180, 270, 0] : [90, 270]) {
    for (let angle = -12; angle <= 12; angle += full ? 3 : 12) {
      for (let delta = -20; delta <= 20; delta += full ? 4 : 20) {
        const power = center + delta / 100
        yield [
          'approach',
          from,
          power <= 1 ? 2 : 1,
          wind,
          angle,
          Math.min(1, power <= 1 ? power : (power * 175) / 215),
        ]
      }
    }
    for (const club of full ? [0, 2, 3] : [0, 2])
      for (let angle = -24; angle <= 24; angle += full ? 4 : 24)
        for (let power = 55; power <= 100; power += full ? 9 : 45)
          yield ['drive', tee, club, wind, angle, power / 100]
  }
}

for (const hole of holes) {
  const terrain = createTerrain(hole),
    world = new Group()
  if (terrain.greenRadius) buildLand(world, hole, terrain, null, { value: 0 })
  else buildLinksGround(world, terrain, undefined, linksBounds(hole))
  const meshes = world.children.filter((m) => m.userData.playingSurface)
  const base = meshes.map((m) => m.geometry)
  let stops = 0,
    maxGap = 0
  for (const [name, from, club, wind, angle, power] of trials(hole)) {
    const course = { holes: [hole] }
    const round = newRound(course, 1, { mph: 14, heading: (wind * Math.PI) / 180 })
    round.players[0].ball = from
    const shot = takeShot(course, round, {
      club,
      aim: bearing(from, hole.pin) + (angle * Math.PI) / 180,
      power,
      timing: 0,
    })
    if (!shot || shot.water || distance(from, round.players[0].ball) <= 1) continue
    const stats = (series[name] ??= { shots: 0, buried: 0, floating: 0, rollErrors: 0 })
    stats.shots++
    stops++
    const detail = surfaceDetail(world, hole, terrain)
    detail(from, shot)
    for (const [phase, point] of [
      ['stop', shot.to],
      ['roll', shot.path[Math.floor(shot.path.length / 2)]],
    ]) {
      ray.ray.origin.set(point.x, 250, point.z)
      const hit = ray.intersectObjects(meshes, false)[0]
      assert.ok(hit, 'No ground under ' + hole.name + ' at ' + JSON.stringify(point))
      const gap = hit.point.y - terrain.height(point.x, point.z)
      maxGap = Math.max(maxGap, Math.abs(gap))
      if (Math.abs(gap) >= 0.089) {
        if (phase === 'roll') stats.rollErrors++
        else if (gap > 0) stats.buried++
        else stats.floating++
        if (examples.length < 12)
          examples.push({ hole: hole.name, phase, point, gap, club, wind, angle, power })
      }
    }
    meshes.forEach((mesh, i) => {
      if (mesh.geometry === base[i]) return
      mesh.geometry.dispose()
      mesh.geometry = base[i]
    })
  }
  assert.ok(stops > 0, 'No playable shots for ' + hole.name)
  checked += stops
  console.log(hole.name, stops, 'shots, max error', maxGap.toFixed(4), 'yd')
}
console.table(series)
if (examples.length) console.log(JSON.stringify(examples))
assert.equal(examples.length, 0)
assert.ok(checked >= (full ? 49000 : 1300), 'Terrain sweep lost coverage')
console.log(checked, 'shots across', holes.length, 'holes')
