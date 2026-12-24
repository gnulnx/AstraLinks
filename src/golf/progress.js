import { validCourse, rankedCourses, holeNumber } from './course.js'
import { newRound, nextHole, takeShot } from './round.js'

const key = 'astralinks.solo.v1'
const rankedKey = 'astralinks.ranked.v1'
const RANKED_MAX_AGE_MS = 7 * 86400000
// Keep the exact slot the player saw, including an empty slot. Opening a
// replacement tee never writes storage or gives permission to replace a later save.
const soloSnapshots = new WeakMap()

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

function soloSnapshot(explicitStorage) {
  try {
    return safeStorage(explicitStorage)?.getItem(key) ?? null
  } catch {
    return null
  }
}

function decodeSolo(snapshot) {
  try {
    const saved = JSON.parse(snapshot)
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
    soloSnapshots.set(round, snapshot)
    return saved
  } catch {}
}

// One local solo slot, separate from online seats, daily and ranked attempts.
export function savedSolo(explicitStorage) {
  return decodeSolo(soloSnapshot(explicitStorage))
}

export function pendingSoloSave(fresh, explicitStorage) {
  const snapshot = soloSnapshot(explicitStorage)
  soloSnapshots.set(fresh, snapshot)
  return decodeSolo(snapshot)
}

export function soloSaveChanged(round, explicitStorage) {
  return soloSnapshots.has(round) && soloSnapshots.get(round) !== soloSnapshot(explicitStorage)
}

export function saveSolo(course, round, explicitStorage) {
  try {
    const storage = safeStorage(explicitStorage)
    if (!storage) return false
    const current = storage.getItem(key) ?? null
    if (soloSnapshots.has(round) && soloSnapshots.get(round) !== current) return false
    if ((!soloSnapshots.has(round) || !round.turn) && decodeSolo(current)?.round.turn) return false
    if (round.stage === 'finished') storage.removeItem(key)
    else {
      const snapshot = JSON.stringify({ course, round })
      storage.setItem(key, snapshot)
      soloSnapshots.set(round, snapshot)
    }
    return true
  } catch {
    return false
  }
}

export function discardSolo(saved, explicitStorage) {
  try {
    const storage = safeStorage(explicitStorage)
    const snapshot = soloSnapshots.get(saved?.round)
    if (!snapshot || !storage || storage.getItem(key) !== snapshot) return false
    storage.removeItem(key)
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
    ...(shot.trainMs !== undefined && { trainMs: shot.trainMs }),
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
      a.trainMs !== b.trainMs ||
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

function slotKey(courseId, player = null) {
  return typeof player === 'string' && player ? player + '::' + courseId : courseId
}

function entryCourseId(mapKey, entry) {
  if (typeof entry?.id === 'string' && entry.id) return entry.id
  const sep = mapKey.indexOf('::')
  return sep >= 0 ? mapKey.slice(sep + 2) : mapKey
}

function findSlot(map, courseId, player = null, now = Date.now()) {
  const validAge = (entry) =>
    entry &&
    typeof entry.ticket === 'string' &&
    entry.ticket &&
    !(Number.isFinite(entry.savedAt) && now - entry.savedAt > RANKED_MAX_AGE_MS)
  if (typeof player === 'string' && player) {
    const pk = slotKey(courseId, player)
    if (validAge(map[pk])) return { mapKey: pk, entry: map[pk] }
    // Backwards compatibility for legacy unprefixed courseId keys belonging to this player.
    if (validAge(map[courseId]) && (!map[courseId].player || map[courseId].player === player)) {
      return { mapKey: courseId, entry: map[courseId] }
    }
    return null
  }
  let best = null
  for (const [k, entry] of Object.entries(map)) {
    if (entryCourseId(k, entry) !== courseId || !validAge(entry)) continue
    if (!best || (entry.savedAt || 0) > (best.entry.savedAt || 0)) best = { mapKey: k, entry }
  }
  return best
}

function findEntryByTicket(map, courseId, ticket) {
  for (const [k, entry] of Object.entries(map)) {
    if (entryCourseId(k, entry) === courseId && entry?.ticket === ticket) {
      return { mapKey: k, entry }
    }
  }
  return null
}

export function rankedSlotTicket(courseId, { storage, now = Date.now(), player = null } = {}) {
  if (!courseId) return null
  const map = readRankedMap(storage)
  return findSlot(map, courseId, player, now)?.entry.ticket || null
}

// B5: Snapshot every valid per-player slot ticket for a course BEFORE an async /start request
// so ownership validation never reads a ticket created while the request was in flight.
export function rankedSlotTickets(courseId, { storage, now = Date.now() } = {}) {
  const out = Object.create(null)
  if (!courseId) return out
  const map = readRankedMap(storage)
  for (const [k, entry] of Object.entries(map)) {
    if (entryCourseId(k, entry) !== courseId) continue
    if (!entry || typeof entry.ticket !== 'string' || !entry.ticket) continue
    if (Number.isFinite(entry.savedAt) && now - entry.savedAt > RANKED_MAX_AGE_MS) continue
    const owner = typeof entry.player === 'string' && entry.player ? entry.player : ''
    out[owner] = entry.ticket
  }
  return out
}

// B5: Immediately establish per-player ownership of a course's local ranked slot on start/replacement
// (even at 0 shots before the first stroke) without ever wiping existing shots on the same ticket,
// and cleanly distinguishing ownership conflicts from storage quota failures.
export function claimRankedSlot(
  ranked,
  { storage, now = Date.now(), expectedTicket = undefined, replaceTicket = undefined } = {},
) {
  if (!ranked || !ranked.id || ranked.id === 'daily' || !rankedCourses.has(ranked.id)) {
    return { ok: false, persisted: false, conflict: true }
  }
  if (typeof ranked.ticket !== 'string' || !ranked.ticket) {
    return { ok: false, persisted: false, conflict: true }
  }
  const course = rankedCourses.get(ranked.id)
  if (!validWinds(ranked.winds, course.holes.length)) {
    return { ok: false, persisted: false, conflict: true }
  }
  const player = typeof ranked.player === 'string' && ranked.player ? ranked.player : null
  const map = readRankedMap(storage)
  const sameTicket = findEntryByTicket(map, ranked.id, ranked.ticket)
  const slot = sameTicket || findSlot(map, ranked.id, player, now)
  const existing = slot?.entry || null
  const nextShots = Array.isArray(ranked.shots) ? ranked.shots.map(cleanShot) : []
  // B5: Never let a 0-shot claim overwrite an existing save with recorded shots on the same ticket.
  if (existing && existing.ticket === ranked.ticket && Array.isArray(existing.shots) && existing.shots.length > nextShots.length) {
    return { ok: false, persisted: false, conflict: true }
  }
  const required = expectedTicket !== undefined ? expectedTicket : replaceTicket
  if (required !== undefined) {
    if (required === null) {
      if (existing && existing.ticket !== ranked.ticket) {
        return { ok: false, persisted: false, conflict: true }
      }
    } else if (existing && existing.ticket !== required && existing.ticket !== ranked.ticket) {
      return { ok: false, persisted: false, conflict: true }
    }
  }
  const targetKey = slotKey(ranked.id, player)
  if (slot && slot.mapKey !== targetKey) delete map[slot.mapKey]
  map[targetKey] = {
    id: ranked.id,
    ticket: ranked.ticket,
    ...(player ? { player } : {}),
    winds: ranked.winds,
    shots: nextShots,
    ackedHoles: Number.isInteger(ranked.ackedHoles) ? ranked.ackedHoles : 0,
    savedAt: now,
  }
  const persisted = writeRankedMap(map, storage)
  return { ok: true, persisted, conflict: false }
}

export function savedRanked(courseId = null, { storage, now = Date.now(), player = null } = {}) {
  const map = readRankedMap(storage)
  const valid = []
  let pruned = false
  for (const [mapKey, entry] of Object.entries(map)) {
    const id = entryCourseId(mapKey, entry)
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
      delete map[mapKey]
      pruned = true
      continue
    }
    // Keep fresh 0-shot ownership claims in storage without surfacing them as Clubhouse resume buttons.
    if (!entry.shots.length || (!courseId && entry.hidden)) continue
    const replayed = replayRankedProgress(course, entry.winds, entry.shots)
    if (!replayed) {
      delete map[mapKey]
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
  valid.sort((a, b) => b.savedAt - a.savedAt)
  if (courseId) return valid.find((item) => item.id === courseId) || null
  return valid[0] || null
}

export function saveRanked(
  ranked,
  { storage, now = Date.now(), expectedTicket = ranked?.ticket ?? null, requireExisting = false } = {},
) {
  if (!ranked || !ranked.id || ranked.id === 'daily' || !rankedCourses.has(ranked.id)) return false
  if (typeof ranked.ticket !== 'string' || !ranked.ticket) return false
  if (!Array.isArray(ranked.shots) || !ranked.shots.length) return false
  const player = typeof ranked.player === 'string' && ranked.player ? ranked.player : null
  const map = readRankedMap(storage)
  const byTicket = findEntryByTicket(map, ranked.id, ranked.ticket)
  const slot = byTicket || findSlot(map, ranked.id, player, now)
  const existing = slot?.entry || null
  // B4: Checkpoint updates pass requireExisting: true so a late ack can never resurrect a cleared save.
  if (requireExisting && (!existing || existing.ticket !== expectedTicket)) return false
  // B5: Ownership check defaults to ranked.ticket so an obsolete round can never overwrite a replacement save.
  if (expectedTicket && existing && existing.ticket !== expectedTicket) return false
  let shots = ranked.shots.map(cleanShot)
  let ackedHoles = Number.isInteger(ranked.ackedHoles) ? ranked.ackedHoles : 0
  // B5: Enforce prefix-consistent monotonicity for same-ticket saves so a stale or divergent
  // history can never regress or overwrite newer shots on the same ticket.
  if (existing && existing.ticket === ranked.ticket) {
    if (Array.isArray(existing.shots) && existing.shots.length > 0) {
      if (shots.length >= existing.shots.length) {
        if (!shotsMatchPrefix(shots, existing.shots)) return false
      } else {
        if (!shotsMatchPrefix(existing.shots, shots)) return false
        shots = existing.shots
      }
    }
    if (Number.isInteger(existing.ackedHoles) && existing.ackedHoles > ackedHoles) {
      ackedHoles = existing.ackedHoles
    }
  }
  const owner =
    player || (existing?.ticket === ranked.ticket && typeof existing.player === 'string' ? existing.player : null)
  const targetKey = slotKey(ranked.id, owner)
  if (slot && slot.mapKey !== targetKey) delete map[slot.mapKey]
  map[targetKey] = {
    id: ranked.id,
    ticket: ranked.ticket,
    ...(owner ? { player: owner } : {}),
    ...(existing?.ticket === ranked.ticket && existing.hidden && { hidden: true }),
    winds: ranked.winds,
    shots,
    ackedHoles,
    savedAt: now,
  }
  return writeRankedMap(map, storage)
}

// If the server is unreachable or the player is signed out, the clubhouse
// can still hide this ticket without losing the shots needed by the board.
export function hideRanked({ id, ticket }, storage) {
  const map = readRankedMap(storage)
  const match = findEntryByTicket(map, id, ticket)
  if (!match) return false
  match.entry.hidden = true
  return writeRankedMap(map, storage)
}

export function clearRanked(courseId = null, { ticket = null, player = null, storage, all = false } = {}) {
  const map = readRankedMap(storage)
  if (courseId) {
    if (ticket) {
      const match = findEntryByTicket(map, courseId, ticket)
      if (!match) return true
      delete map[match.mapKey]
      return writeRankedMap(map, storage)
    }
    if (player) {
      const pk = slotKey(courseId, player)
      let changed = false
      if (pk in map) {
        delete map[pk]
        changed = true
      }
      if (courseId in map && (!map[courseId].player || map[courseId].player === player)) {
        delete map[courseId]
        changed = true
      }
      return changed ? writeRankedMap(map, storage) : true
    }
    let changed = false
    for (const [k, entry] of Object.entries(map)) {
      if (entryCourseId(k, entry) === courseId) {
        delete map[k]
        changed = true
      }
    }
    return changed ? writeRankedMap(map, storage) : true
  }
  if (!all) return false
  return writeRankedMap({}, storage)
}
