import { validCourse, rankedCourses } from './course.js'
import { newRound, nextHole, takeShot } from './round.js'

const key = 'astralinks.solo.v1'
const rankedKey = 'astralinks.ranked.v1'
const RANKED_MAX_AGE_MS = 7 * 86400000

// One local solo slot, separate from online seats, daily and ranked attempts.
export function savedSolo() {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (!saved || !validCourse(saved.course) || !Array.isArray(saved.round?.winds)) return
    const { round, course } = saved
    const p = round.players[0]
    if (
      round.players.length !== 1 ||
      !course.holes[round.hole] ||
      !['card', 'play'].includes(round.stage) ||
      !Array.isArray(p.scores) ||
      ![p.ball.x, p.ball.z, round.wind.heading, round.wind.mph].every(Number.isFinite)
    )
      return
    return saved
  } catch {}
}
export function saveSolo(course, round) {
  try {
    if (round.stage === 'finished') localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify({ course, round }))
    return true
  } catch {
    return false
  }
}

function validWinds(winds, count) {
  return (
    Array.isArray(winds) &&
    winds.length === count &&
    winds.every((w) => w && Number.isFinite(w.heading) && Number.isFinite(w.mph))
  )
}

function validShot(shot) {
  return (
    shot &&
    Number.isFinite(shot.aim) &&
    Number.isInteger(shot.club) &&
    Number.isFinite(shot.power) &&
    Number.isFinite(shot.timing)
  )
}

// Deterministically reconstruct an in-progress ranked round from its wind schedule and shot log.
// Never trusts raw client coordinates or stroke counts.
export function replayRankedProgress(course, winds, shots = []) {
  if (!course || !validWinds(winds, course.holes.length) || !Array.isArray(shots)) return null
  if (shots.length > 12 * course.holes.length) return null
  const round = newRound(course)
  round.wind = winds[0]
  let holeStart = 0
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i]
    if (!validShot(shot)) return null
    round.wind = winds[round.hole]
    if (!takeShot(course, round, shot)) return null
    if (round.stage === 'card') {
      nextHole(course, round)
      if (round.stage === 'play') {
        round.wind = winds[round.hole]
        holeStart = i + 1
      }
    }
  }
  return { round, holeStart }
}

function shotsMatchPrefix(shots, prefix) {
  if (!Array.isArray(prefix) || !prefix.length) return true
  if (shots.length < prefix.length) return false
  for (let i = 0; i < prefix.length; i++) {
    const a = shots[i],
      b = prefix[i]
    if (
      !a ||
      !b ||
      a.aim !== b.aim ||
      a.club !== b.club ||
      a.power !== b.power ||
      a.timing !== b.timing ||
      (a.spin ?? 'none') !== (b.spin ?? 'none')
    )
      return false
  }
  return true
}

// Reconcile server-checkpointed ranked game state with optional local mid-hole progress.
export function reconcileRankedResume(course, serverGame, localSave = null) {
  if (!course || !serverGame || !validWinds(serverGame.winds, course.holes.length)) return null
  const serverShots = Array.isArray(serverGame.shots) ? serverGame.shots : []
  if (
    localSave &&
    localSave.id === serverGame.id &&
    localSave.ticket === serverGame.ticket &&
    Array.isArray(localSave.shots) &&
    localSave.shots.length >= serverShots.length &&
    shotsMatchPrefix(localSave.shots, serverShots)
  ) {
    const replayed = replayRankedProgress(course, serverGame.winds, localSave.shots)
    if (replayed) {
      return {
        game: {
          ...serverGame,
          shots: localSave.shots.slice(),
          holeStart: replayed.holeStart,
        },
        round: replayed.round,
        source: 'local',
      }
    }
  }
  const replayed = replayRankedProgress(course, serverGame.winds, serverShots)
  if (!replayed) return null
  return {
    game: {
      ...serverGame,
      shots: serverShots.slice(),
      holeStart: replayed.holeStart,
    },
    round: replayed.round,
    source: serverShots.length ? 'server' : 'fresh',
  }
}

function readRankedMap(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return {}
  try {
    const raw = JSON.parse(storage.getItem(rankedKey))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return raw
  } catch {
    return {}
  }
}

function writeRankedMap(map, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return false
  try {
    if (!Object.keys(map).length) storage.removeItem(rankedKey)
    else storage.setItem(rankedKey, JSON.stringify(map))
    return true
  } catch {
    return false
  }
}

export function savedRanked(
  courseId = null,
  { storage = typeof localStorage !== 'undefined' ? localStorage : null, now = Date.now() } = {},
) {
  const map = readRankedMap(storage)
  const valid = []
  let pruned = false
  for (const [id, entry] of Object.entries(map)) {
    const course = rankedCourses.get(id)
    if (
      !course ||
      !entry ||
      typeof entry.ticket !== 'string' ||
      !entry.ticket ||
      !Array.isArray(entry.shots) ||
      !entry.shots.length ||
      !validWinds(entry.winds, course.holes.length) ||
      (Number.isFinite(entry.savedAt) && now - entry.savedAt > RANKED_MAX_AGE_MS)
    ) {
      delete map[id]
      pruned = true
      continue
    }
    const replayed = replayRankedProgress(course, entry.winds, entry.shots)
    if (!replayed) {
      delete map[id]
      pruned = true
      continue
    }
    valid.push({
      id,
      course,
      ticket: entry.ticket,
      winds: entry.winds,
      shots: entry.shots,
      hole: replayed.round.hole,
      stage: replayed.round.stage,
      holeStart: replayed.holeStart,
      savedAt: entry.savedAt || 0,
    })
  }
  if (pruned) writeRankedMap(map, storage)
  if (courseId) return valid.find((item) => item.id === courseId) || null
  valid.sort((a, b) => b.savedAt - a.savedAt)
  return valid[0] || null
}

export function saveRanked(
  ranked,
  { storage = typeof localStorage !== 'undefined' ? localStorage : null, now = Date.now() } = {},
) {
  if (!ranked || !ranked.id || ranked.id === 'daily' || !rankedCourses.has(ranked.id)) return false
  if (!Array.isArray(ranked.shots) || !ranked.shots.length) return false
  const map = readRankedMap(storage)
  map[ranked.id] = {
    id: ranked.id,
    ticket: ranked.ticket,
    winds: ranked.winds,
    shots: ranked.shots.map((s) => ({
      aim: s.aim,
      club: s.club,
      power: s.power,
      timing: s.timing,
      spin: s.spin ?? 'none',
    })),
    savedAt: now,
  }
  return writeRankedMap(map, storage)
}

export function clearRanked(
  courseId = null,
  { storage = typeof localStorage !== 'undefined' ? localStorage : null } = {},
) {
  const map = readRankedMap(storage)
  if (courseId) {
    if (!(courseId in map)) return true
    delete map[courseId]
    return writeRankedMap(map, storage)
  }
  return writeRankedMap({}, storage)
}
