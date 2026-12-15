import { validCourse, rankedCourses, holeNumber } from './course.js'
import { newRound, nextHole, takeShot } from './round.js'

const key = 'astralinks.solo.v1'
const rankedKey = 'astralinks.ranked.v1'
const RANKED_MAX_AGE_MS = 7 * 86400000

// Guarded storage lookup: never throws SecurityError when storage is blocked.
export function safeStorage(explicit) {
  if (explicit !== undefined) return explicit
  try {
    return typeof globalThis !== 'undefined' ? globalThis.localStorage : null
  } catch {
    return null
  }
}

export function formatHoleProgress(course, holeIndex) {
  const routed = holeNumber(course, holeIndex)
  const total = course.holes.length
  const step = holeIndex + 1
  return routed === step ? `Hole ${routed} of ${total}` : `Hole ${routed} (${step} of ${total})`
}

// One local solo slot, separate from online seats, daily and ranked attempts.
export function savedSolo(explicitStorage) {
  try {
    const storage = safeStorage(explicitStorage)
    if (!storage) return
    const saved = JSON.parse(storage.getItem(key))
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

export function saveSolo(course, round, explicitStorage) {
  try {
    const storage = safeStorage(explicitStorage)
    if (!storage) return false
    if (round.stage === 'finished') storage.removeItem(key)
    else storage.setItem(key, JSON.stringify({ course, round }))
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

function cleanShot(shot) {
  return {
    aim: shot.aim,
    club: shot.club,
    power: shot.power,
    timing: shot.timing,
    spin: shot.spin ?? 'none',
  }
}

// Deterministically reconstruct an in-progress ranked round from its wind schedule and shot log,
// along with each completed hole's shot slice for ordered checkpoint synchronization.
export function replayRankedProgress(course, winds, shots = []) {
  if (!course || !validWinds(winds, course.holes.length) || !Array.isArray(shots)) return null
  if (shots.length > 12 * course.holes.length) return null
  const round = newRound(course)
  round.wind = winds[0]
  let holeStart = 0
  const completedHoleShots = []
  let currentHole = []
  for (let i = 0; i < shots.length; i++) {
    const raw = shots[i]
    if (!validShot(raw)) return null
    const shot = cleanShot(raw)
    round.wind = winds[round.hole]
    if (!takeShot(course, round, shot)) return null
    currentHole.push(shot)
    if (round.stage === 'card') {
      completedHoleShots.push(currentHole)
      currentHole = []
      nextHole(course, round)
      if (round.stage === 'play') {
        round.wind = winds[round.hole]
        holeStart = i + 1
      }
    }
  }
  return { round, holeStart, completedHoleShots }
}

export function extractCompletedHoles(course, winds, shots = []) {
  const replayed = replayRankedProgress(course, winds, shots)
  return replayed ? replayed.completedHoleShots : []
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

// Reconcile server-checkpointed ranked game state with optional local mid-hole / unacked progress.
export function reconcileRankedResume(course, serverGame, localSave = null) {
  if (!course || !serverGame || !validWinds(serverGame.winds, course.holes.length)) return null
  const serverShots = Array.isArray(serverGame.shots) ? serverGame.shots : []
  const ackedHoles = Number.isInteger(serverGame.completedHoles) ? serverGame.completedHoles : 0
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
          shots: localSave.shots.map(cleanShot),
          holeStart: replayed.holeStart,
          ackedHoles,
          pendingHoleShots: replayed.completedHoleShots,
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
      shots: serverShots.map(cleanShot),
      holeStart: replayed.holeStart,
      ackedHoles,
      pendingHoleShots: replayed.completedHoleShots,
    },
    round: replayed.round,
    source: serverShots.length ? 'server' : 'fresh',
  }
}

function readRankedMap(explicitStorage) {
  const storage = safeStorage(explicitStorage)
  if (!storage) return {}
  try {
    const raw = JSON.parse(storage.getItem(rankedKey))
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return raw
  } catch {
    return {}
  }
}

function writeRankedMap(map, explicitStorage) {
  const storage = safeStorage(explicitStorage)
  if (!storage) return false
  try {
    if (!Object.keys(map).length) storage.removeItem(rankedKey)
    else storage.setItem(rankedKey, JSON.stringify(map))
    return true
  } catch {
    return false
  }
}

export function rankedSlotTicket(courseId, { storage, now = Date.now() } = {}) {
  if (!courseId) return null
  const map = readRankedMap(storage)
  const entry = map[courseId]
  if (!entry || typeof entry.ticket !== 'string' || !entry.ticket) return null
  if (Number.isFinite(entry.savedAt) && now - entry.savedAt > RANKED_MAX_AGE_MS) return null
  return entry.ticket
}

// B5: Immediately establish ownership of a course's local ranked slot on replacement/start
// (even at 0 shots before the first stroke) so a delayed stale start or resume can never reclaim
// or overwrite a slot already claimed by a newer ticket.
export function claimRankedSlot(
  ranked,
  { storage, now = Date.now(), expectedTicket = undefined, replaceTicket = undefined } = {},
) {
  if (!ranked || !ranked.id || ranked.id === 'daily' || !rankedCourses.has(ranked.id)) return false
  if (typeof ranked.ticket !== 'string' || !ranked.ticket) return false
  const course = rankedCourses.get(ranked.id)
  if (!validWinds(ranked.winds, course.holes.length)) return false
  const map = readRankedMap(storage)
  const existing = map[ranked.id]
  const required = expectedTicket !== undefined ? expectedTicket : replaceTicket
  if (required !== undefined) {
    if (required === null) {
      if (existing && existing.ticket !== ranked.ticket) return false
    } else if (existing && existing.ticket !== required && existing.ticket !== ranked.ticket) {
      return false
    }
  }
  map[ranked.id] = {
    id: ranked.id,
    ticket: ranked.ticket,
    ...(typeof ranked.player === 'string' && ranked.player ? { player: ranked.player } : {}),
    winds: ranked.winds,
    shots: Array.isArray(ranked.shots) ? ranked.shots.map(cleanShot) : [],
    ackedHoles: Number.isInteger(ranked.ackedHoles) ? ranked.ackedHoles : 0,
    savedAt: now,
  }
  return writeRankedMap(map, storage)
}

export function savedRanked(courseId = null, { storage, now = Date.now(), player = null } = {}) {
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
      !validWinds(entry.winds, course.holes.length) ||
      (Number.isFinite(entry.savedAt) && now - entry.savedAt > RANKED_MAX_AGE_MS)
    ) {
      delete map[id]
      pruned = true
      continue
    }
    // Keep fresh 0-shot ownership claims in storage without surfacing them as Clubhouse resume buttons.
    if (!entry.shots.length) continue
    const replayed = replayRankedProgress(course, entry.winds, entry.shots)
    if (!replayed) {
      delete map[id]
      pruned = true
      continue
    }
    if (player && entry.player && entry.player !== player) continue
    valid.push({
      id,
      course,
      ticket: entry.ticket,
      player: entry.player || null,
      winds: entry.winds,
      shots: entry.shots,
      hole: replayed.round.hole,
      stage: replayed.round.stage,
      holeStart: replayed.holeStart,
      ackedHoles: Number.isInteger(entry.ackedHoles) ? entry.ackedHoles : 0,
      completedHoles: replayed.completedHoleShots.length,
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
  { storage, now = Date.now(), expectedTicket = ranked?.ticket ?? null, requireExisting = false } = {},
) {
  if (!ranked || !ranked.id || ranked.id === 'daily' || !rankedCourses.has(ranked.id)) return false
  if (typeof ranked.ticket !== 'string' || !ranked.ticket) return false
  if (!Array.isArray(ranked.shots) || !ranked.shots.length) return false
  const map = readRankedMap(storage)
  const existing = map[ranked.id]
  // B4: Checkpoint updates pass requireExisting: true so a late ack can never resurrect a cleared save.
  if (requireExisting && (!existing || existing.ticket !== expectedTicket)) return false
  // B5: Ownership check defaults to ranked.ticket so an obsolete round can never overwrite a replacement save.
  if (expectedTicket && existing && existing.ticket !== expectedTicket) return false
  let shots = ranked.shots.map(cleanShot)
  let ackedHoles = Number.isInteger(ranked.ackedHoles) ? ranked.ackedHoles : 0
  // B5: Enforce monotonicity for same-ticket saves so older state never regresses newer progress.
  if (existing && existing.ticket === ranked.ticket) {
    if (Array.isArray(existing.shots) && existing.shots.length > shots.length) {
      shots = existing.shots
    }
    if (Number.isInteger(existing.ackedHoles) && existing.ackedHoles > ackedHoles) {
      ackedHoles = existing.ackedHoles
    }
  }
  const player =
    typeof ranked.player === 'string' && ranked.player
      ? ranked.player
      : existing?.ticket === ranked.ticket && typeof existing.player === 'string'
        ? existing.player
        : undefined
  map[ranked.id] = {
    id: ranked.id,
    ticket: ranked.ticket,
    ...(player ? { player } : {}),
    winds: ranked.winds,
    shots,
    ackedHoles,
    savedAt: now,
  }
  return writeRankedMap(map, storage)
}

export function clearRanked(courseId = null, { ticket = null, storage, all = false } = {}) {
  const map = readRankedMap(storage)
  if (courseId) {
    if (!(courseId in map)) return true
    if (ticket && map[courseId]?.ticket !== ticket) return true
    delete map[courseId]
    return writeRankedMap(map, storage)
  }
  if (!all) return false
  return writeRankedMap({}, storage)
}
