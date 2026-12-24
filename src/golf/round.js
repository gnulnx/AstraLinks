import { traceRoll, puttYards, puttRange, strikesTree } from './roll.js'
import { survey } from './headland.js'
import { isCoastal } from './cove.js'
import { bearing, distance, lie } from './course.js'
import { createTerrain } from './terrain.js'
import { trainPeriod } from './rail.js'
import { ricochetPoint, traceRail } from './ricochet.js'
export const clubs = [
  { name: 'Driver', yards: 250, loft: 0.18 },
  { name: '3 Wood', yards: 215, loft: 0.21 },
  { name: '5 Iron', yards: 175, loft: 0.28 },
  { name: '8 Iron', yards: 135, loft: 0.32 },
  { name: 'Wedge', yards: 85, loft: 0.42 },
  { name: 'Putter', yards: 24, loft: 0 },
]
export const CARRY_SCALE = 0.91

// Recover the level, windless carry from the strike already on the wire.
// Missing data leaves older shots on the original playback and camera.
export function nominalCarry(shot) {
  const loft = clubs[shot?.club]?.loft
  const peak = shot?.air?.peak
  return loft > 0 && Number.isFinite(peak) && peak >= 0 ? (peak / loft) * CARRY_SCALE : Infinity
}

export function range(h, p, club) {
  const surface = lie(h, p)
  if (club.loft === 0) return puttRange(club.yards, surface)
  if (surface === 'Bunker') return club.yards * (club.name === 'Wedge' ? 0.88 : 0.5)
  // Long clubs lose more head speed to the grass than lofted irons.
  if (surface === 'Rough') return club.yards * (0.64 + 0.5 * club.loft)
  return club.yards
}
// Wind is stable over a hole, so both players face the same conditions.
export function newWind() {
  return { heading: Math.random() * 2 * Math.PI, mph: 5 + Math.floor(Math.random() * 14) }
}
export function windAt(round) {
  if (round.wind) return round.wind
  const index = round.hole % 6
  return {
    heading: ([75, -40, 143, 12, -109, 51][index] * Math.PI) / 180,
    mph: [6, 4, 9, 7, 5, 8][index],
  }
}
export function playingDistance(horizontal, rise, club) {
  if (club.loft === 0) return puttYards(horizontal, rise)
  return Math.max(0, horizontal + rise / (4 * club.loft))
}
export function setupShot(h, p, rise = 0) {
  const plan = survey(h)
  const waypoint = plan?.aimPoint?.(p.x, -p.z)
  const target = waypoint ?? h.pin
  const d = distance(p, target)
  if (waypoint) {
    const { height } = createTerrain(h)
    rise = height(target.x, target.z) - height(p.x, p.z)
  }
  let i = clubs.findLastIndex((c) => range(h, p, c) >= playingDistance(d, rise, c))
  if (lie(h, p) === 'Green') i = 5
  const line = distance(h.tee, p) < 0.01 ? plan?.teeAim : undefined
  return {
    aim:
      bearing(p, target) +
      (line === undefined ? 0 : (Math.round(line - (bearing(p, h.pin) * 180) / Math.PI) * Math.PI) / 180),
    club: Math.max(i, 0),
    waypoint,
  }
}
export function newRound(course, count = 1, wind = newWind()) {
  return {
    hole: 0,
    active: 0,
    turn: 0,
    stage: 'play',
    last: '',
    wind,
    players: Array.from({ length: count }, () => ({
      ball: { ...course.holes[0].tee },
      strokes: 0,
      scores: [],
      done: false,
    })),
  }
}
function approach(from, air, elapsed) {
  // Linger at launch to let the viewer cross the lip with the ball.
  const progress = air.chase ? elapsed * (1 - 0.58 * (1 - elapsed) ** 3) : elapsed
  return {
    ...carryPoint(from, air.end, progress, air.bend),
    y: arcHeight(air.launch, air.peak, progress * air.travel),
  }
}
export function sampleShot(s, f) {
  const end = s.water?.contact ?? s.reaction?.roll
  const t = Math.max(0, Math.min(1, end ? (f * s.duration) / end : f))
  if (s.air && t < s.air.fraction) {
    const elapsed = t / s.air.fraction
    return s.air.rail
      ? ricochetPoint(s.air.rail, elapsed, (air, t) => approach(s.from, air, t))
      : approach(s.from, s.air, elapsed)
  }
  if (t === 1) return { ...s.to }
  if (s.water?.drop && t >= s.water.fall) {
    const fall = (t - s.water.fall) / (1 - s.water.fall)
    return { ...interpolate(s.water.rim, s.to, fall), y: s.water.drop * (1 - fall ** 2) }
  }
  const airFraction = s.air?.fraction ?? 0
  const roll = (t - airFraction) / ((s.water?.fall ?? 1) - airFraction)
  // A short roll can store just its stop. Interpolate from the landing in that case.
  const path = s.path.length === 1 ? [s.air?.end ?? s.from, s.path[0]] : s.path
  // Show the first hop at full speed before the compressed ground roll.
  const hop = s.air?.hopSamples
  const split = hop ? 330 / s.air.rollMs : 0
  const index = !hop
    ? roll * (path.length - 1)
    : roll < split
      ? (hop * roll) / split
      : hop + ((path.length - 1 - hop) * (roll - split)) / (1 - split)
  const i = Math.min(path.length - 2, Math.floor(index))
  const point = interpolate(path[i], path[i + 1], index - i)
  // A long downhill run should not stretch the first hop over the hillside.
  const bounceTime = roll * Math.max(1, (s.air?.rollMs ?? 0) / 1700)
  if (hop) {
    if (roll < split) point.hop = arcHeight(0, s.air.bounce, roll / split)
  } else if (s.air?.bounce && bounceTime < 0.44) {
    point.hop =
      bounceTime < 0.29
        ? arcHeight(0, s.air.bounce, bounceTime / 0.29)
        : arcHeight(0, s.air.bounce * 0.22, (bounceTime - 0.29) / 0.15)
  }
  return point
}
function interpolate(from, to, progress) {
  return { x: from.x + (to.x - from.x) * progress, z: from.z + (to.z - from.z) * progress }
}
function arcHeight(launch, peak, t) {
  return launch + 4 * peak * t * (1 - t)
}
function carryPoint(from, end, u, bend) {
  const point = interpolate(from, end, u)
  if (bend) {
    // Replace linear crosswind drift with 2u² - u³. Launch along the
    // strike and meet the original landing point and heading at u = 1.
    const offset = u * (1 - u) ** 2
    point.x -= bend.x * offset
    point.z -= bend.z * offset
  }
  return point
}
function traceCarry(hole, terrain, from, target, peak, direction) {
  const launch = terrain.height(from.x, from.z) + 0.09
  const maxTravel = 1.55
  const steps = Math.max(8, Math.ceil(distance(from, target) * maxTravel * 2.5))
  const groundContact = 0.04,
    treeHeight = 9

  function finish(air, contactStep) {
    const rightX = Math.cos(direction),
      rightZ = Math.sin(direction)
    const drift = (air.end.x - from.x) * rightX + (air.end.z - from.z) * rightZ
    if (Math.abs(drift) < 1e-8) return air
    const bend = { x: drift * rightX, z: drift * rightZ }
    // Preserve scored contact. Use the same collision grid and keep the
    // straight path if curving it would pass through terrain or a tree.
    for (let i = 1; i < contactStep; i++) {
      const p = carryPoint(from, air.end, i / contactStep, bend)
      const clearance = arcHeight(launch, peak, (i / steps) * maxTravel) - terrain.surface(p.x, p.z)
      if (clearance <= groundContact || (clearance < treeHeight && strikesTree(hole, from, p))) return air
    }
    air.bend = bend
    return air
  }

  for (let i = 1; i <= steps; i++) {
    const travel = (i / steps) * maxTravel
    const end = interpolate(from, target, travel)
    const surface = terrain.surface(end.x, end.z)
    const clearance = arcHeight(launch, peak, travel) - surface
    // A shot below the far rim strikes the cliff and falls back into the slot.
    if (isCoastal(hole) && clearance < -0.45 && surface > 0) {
      const previous = ((i - 1) / steps) * maxTravel
      const point = interpolate(from, target, previous)
      if (terrain.surface(point.x, point.z) === 0)
        return finish({ end: point, launch, peak, travel: previous, wall: true }, i - 1)
    }
    if (clearance <= groundContact || i === steps)
      return finish({ end, launch, peak, travel, tree: false }, i)
    if (clearance < treeHeight && strikesTree(hole, from, end))
      return finish({ end, launch, peak, travel, tree: true }, i)
  }
}
function carryTime(from, air) {
  const yards = distance(from, air.end)
  air.chase = yards > 65
  return 580 + (air.chase ? 330 : 280) * Math.sqrt(yards)
}
// The server sends one timed path. The two clients can join it at different
// frames without having to infer a bounce or the time of a splash locally.
function timeShot(s, h, terrain, result, rollDirection) {
  const { from, to, air, putt } = s
  const landing = air?.end ?? from
  const { penalty } = result
  const splash = penalty && isCoastal(h)
  const run = distance(landing, to)
  s.path = result.path ?? [landing, to]
  let rollMs = Math.max(putt ? 520 : 210, (result.seconds ?? 0) * (putt ? 670 : 460))
  if (result.hopSamples) {
    air.hopSamples = result.hopSamples
    air.bounce = Math.min(0.27, air.peak * 0.04)
    rollMs = 330 + ((s.path.length - 1 - result.hopSamples) * 460) / 30
  }
  const carryMs = air ? (air.rail?.duration ?? carryTime(from, air)) : 0
  let contact = carryMs + rollMs
  if (air && !air.hopSamples && run > 0.1 && !penalty && lie(h, landing) !== 'Bunker')
    air.bounce = Math.min(lie(h, landing) === 'Rough' ? 0.14 : 0.78, run * 0.09, air.peak * 0.05)
  if (splash) {
    const rim = result.rim ?? landing
    // Alpine banks meet their waterline continuously, including streams
    // above zero. Only a sea cliff needs a second fall down to sea level.
    const drop = terrain.plan?.alpine
      ? 0
      : air?.wall
        ? arcHeight(air.launch, air.peak, air.travel)
        : terrain.height(rim.x, rim.z)
    if (!run) rollMs = 0
    contact = carryMs + rollMs + (drop ? 790 : 0)
    if (drop) {
      // Kick away from the wall, or continue over the edge after a roll.
      const step = air?.wall ? -1 : 1
      rollDirection = result.direction ?? rollDirection
      for (let j = 1; j <= 8; j++) {
        const x = rim.x + rollDirection.x * j * step,
          z = rim.z + rollDirection.z * j * step
        if (terrain.landEdge(x, z) >= 0) break
        s.to = { x, z }
      }
    }
    s.water = { contact, drop, rim, fall: (carryMs + rollMs) / contact }
  }
  if (air) {
    air.fraction = carryMs / contact
    air.rollMs = rollMs
  }
  s.duration = contact + (splash ? 640 : 0)
}
// The player starts walking before the outcome is known. Keep the
// reaction on the shared shot clock so the scorecard can't cut it off.
function finishShot(shot, hole, result, strokes) {
  const yards = distance(shot.from, hole.pin)
  const left = distance(shot.to, hole.pin)
  const roll = shot.duration
  const under = hole.par - strokes
  if (result.sunk) {
    const kind =
      strokes === 1 ? 'ace' : under >= 3 ? 'albatross' : under === 2 ? 'eagle' : under === 1 ? 'birdie' : null
    if (kind) {
      shot.reaction = { roll, at: roll, sunk: true, kind }
      shot.duration += { birdie: 1590, eagle: 2100, albatross: 2400, ace: 2800 }[kind]
    }
    // Save the automatic cut for a memorable finish, not routine tap-ins.
    if (
      strokes === 1 ||
      under >= 2 ||
      (under === 1 && yards >= 5) ||
      yards >= 10 ||
      (!shot.putt && yards >= 3)
    ) {
      const label = { ace: 'Hole in one', albatross: 'Double eagle', eagle: 'Eagle', birdie: 'Birdie' }[kind]
      const tier = { ace: 6, albatross: 5, eagle: 4, birdie: 3 }[kind] ?? 2
      shot.highlight = {
        label: label ?? (shot.putt ? 'Long putt' : 'Hole-out'),
        quality: tier * 1000 + yards,
        sunk: true,
      }
    }
  } else if (!shot.putt && yards >= 75 && left <= 1.5) {
    shot.highlight = { label: 'Pin seeker', quality: 1000 + yards - left * 50 }
  } else if (shot.putt && under === 1 && yards >= 5 && result.closest?.gap < 0.28 && left > 0.31) {
    const at = (roll * result.closest.seconds) / result.seconds
    shot.reaction = { roll, at, sunk: false }
    shot.duration = Math.max(roll + 450, at + 1200)
  }
}
export function takeShot(course, r, input) {
  const { aim, club, power, timing = 0, spin = 'none' } = input
  if (
    r.stage !== 'play' ||
    !['none', 'stop', 'spin'].includes(spin) ||
    (club === 5 && spin !== 'none') ||
    !Number.isFinite(aim) ||
    !Number.isInteger(club) ||
    !clubs[club] ||
    !Number.isFinite(power) ||
    power <= 0 ||
    power > 1 ||
    !Number.isFinite(timing) ||
    Math.abs(timing) > 1
  )
    return null
  const h = course.holes[r.hole],
    p = r.players[r.active],
    from = { ...p.ball }
  if (
    input.trainMs !== undefined &&
    (h.layout !== 'trestle' ||
      !Number.isInteger(input.trainMs) ||
      input.trainMs < 0 ||
      input.trainMs >= trainPeriod)
  )
    return null
  const trainMs = h.layout === 'trestle' ? (input.trainMs ?? 0) : undefined
  const miss = (Math.sign(timing) * Math.max(0, Math.abs(timing) - 0.14)) / 0.86
  const direction = aim + miss * (club === 5 ? 0.16 : 0.32)
  const length =
    (club === 5 ? clubs[club].yards : range(h, from, clubs[club])) * power * (1 - Math.abs(miss) * 0.25)
  const target = {
    x: from.x + Math.sin(direction) * length,
    z: from.z - Math.cos(direction) * length,
  }
  const wind = windAt(r),
    // In the hollow only the exposed portion above the spruce canopy catches wind.
    exposure =
      h.layout === 'kettle'
        ? Math.min(1, 0.12 + 0.66 * Math.max(0, -from.z < 45 ? 1 : (length * clubs[club].loft) / 45))
        : 1,
    drift = length * clubs[club].loft * wind.mph * 0.032 * exposure
  target.x += Math.sin(wind.heading) * drift
  target.z -= Math.cos(wind.heading) * drift
  const terrain = createTerrain(h)
  const putt = club === 5
  const reach = distance(from, target)
  const travel = Math.max(reach, Number.EPSILON)
  const rollDirection = { x: (target.x - from.x) / travel, z: (target.z - from.z) / travel }
  const carry = putt
    ? null
    : traceCarry(
        h,
        terrain,
        from,
        interpolate(from, target, CARRY_SCALE),
        length * clubs[club].loft,
        direction,
      )
  const deflection =
    carry && trainMs !== undefined
      ? traceRail(h, terrain, from, carry, trainMs, carryTime(from, carry), (a, t) => approach(from, a, t))
      : null
  const air = deflection?.air ?? carry
  const landingDirection = deflection?.direction ?? rollDirection
  const landing = air?.end ?? from
  const result = air?.tree
    ? { to: landing, tree: true }
    : traceRoll(
        h,
        terrain,
        from,
        landing,
        landingDirection,
        deflection?.reach ?? reach,
        air,
        deflection ? 'none' : spin,
      )
  const { to, sunk, tree } = result
  let penalty = result.penalty
  const s = { from, to, air, putt, club, power, spin, address: aim, aim: direction }
  if (trainMs !== undefined) s.trainMs = trainMs
  timeShot(s, h, terrain, result, landingDirection)
  if (Math.abs(to.x) > 212 || to.z > 78 || to.z < -590) penalty = true
  if (!penalty && !tree) finishShot(s, h, result, p.strokes + 1)
  p.strokes = Math.min(12, p.strokes + (penalty ? 2 : 1))
  p.ball = penalty ? from : { ...to }
  p.done = sunk || p.strokes >= 12
  r.last = sunk
    ? 'Holed in ' + p.strokes
    : p.done
      ? 'Picked up at 12 strokes'
      : penalty
        ? 'Penalty · one stroke and a drop'
        : tree
          ? 'Clipped a tree'
          : Math.round(distance(from, to)) + ' yd · ' + lie(h, to)
  if (!sunk && !p.done && !penalty && !tree && input.timing !== undefined)
    r.last = (miss < 0 ? 'Early' : miss > 0 ? 'Late' : 'Clean strike') + ' · ' + r.last
  if (deflection)
    r.last =
      (air.rail.hits.some((hit) => hit.car !== undefined) ? 'Train ricochet' : 'Off the bridge') +
      ' · ' +
      r.last
  if (p.done) p.scores.push(p.strokes)
  const next = (r.active + 1) % r.players.length
  if (r.players.every((v) => v.done)) r.stage = 'card'
  else if (!r.players[next].done) r.active = next
  r.turn++
  return s
}
export function nextHole(c, r) {
  if (r.stage !== 'card') return false
  if (r.hole + 1 === c.holes.length) {
    r.stage = 'finished'
    return true
  }
  r.hole++
  r.turn++
  r.active = 0
  r.stage = 'play'
  r.last = ''
  r.wind = newWind()
  for (const p of r.players)
    Object.assign(p, {
      ball: { ...c.holes[r.hole].tee },
      strokes: 0,
      done: false,
    })
  return true
}
