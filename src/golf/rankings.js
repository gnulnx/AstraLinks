import { guestGolfer } from './guest-golfer.js'
import { dailyHole } from './daily.js'
import { routeFor } from './highlights.js'
import { rankedCourses, holeNumber } from './course.js'
import { splitBoards } from './competition.js'
import { rankedCard } from './ranked-card.js'
import {
  safeStorage,
  savedRanked,
  saveRanked,
  clearRanked,
  claimRankedSlot,
  rankedSlotTicket,
  rankedSlotTickets,
  replayRankedProgress,
  reconcileRankedResume,
  formatHoleProgress,
} from './progress.js'

const $ = (id) => document.getElementById(id)
const official = new Map([['daily', dailyHole().course], ...rankedCourses])
const venues = [
  { id: 'daily', label: 'Daily Hole' },
  { id: 'tideline', label: 'Tideline', full: 'full' },
  { id: 'timberfall', label: 'Timberfall', full: 'timberfull' },
  { id: 'stock', label: 'Coastal Nine' },
]
const formats = new Map()
for (const { id, full } of venues) {
  if (!full || !official.has(full)) continue
  const { front, back } = splitBoards(full)
  formats.set(front, { venue: id, label: 'Front 9' })
  formats.set(back, { venue: id, label: 'Back 9' })
  formats.set(full, { venue: id, label: 'All 18' })
}
const key = 'astralinks.player'
let diagnostics = null
// H11: Retain usable in-memory credential when localStorage persistence fails,
// taking precedence over any readable stale token left in quota-exhausted storage.
// Also retain any rotated recovery credential that completed concurrently with another
// auth change so a consumed one-time recovery code can never permanently lock out the account.
let memoryToken = null
let memoryTokenOverridesStorage = false
let pendingRecoveredAuth = null

export function setRankingsDiagnostics(diag) {
  diagnostics = diag
}

export function resetTokenMemory() {
  memoryToken = null
  memoryTokenOverridesStorage = false
  pendingRecoveredAuth = null
}

export function getPendingRecovery() {
  return pendingRecoveredAuth ? { name: pendingRecoveredAuth.name } : null
}

export function applyPendingRecovery(explicitStorage) {
  if (!pendingRecoveredAuth) return null
  const { name, token } = pendingRecoveredAuth
  pendingRecoveredAuth = null
  const persisted = writePlayerToken(token, explicitStorage)
  return { name, persisted }
}

export function clearPendingRecovery() {
  pendingRecoveredAuth = null
}

export class ApiError extends Error {
  constructor(message, { kind = 'server', status = null, code = null, data = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.code = code
    this.data = data
    this.player = typeof data?.name === 'string' && data.name ? data.name : null
  }
}

function classifyError(status, code) {
  if (status === 401) return 'auth'
  if (status === 409) {
    if (code === 'expired' || code === 'finished') return 'expired'
    return 'conflict'
  }
  if (status === 400 || status === 404 || status === 413 || status === 415 || status === 422) {
    return 'invalid'
  }
  return 'server'
}

export function readPlayerToken(explicitStorage) {
  // H11: Unpersisted replacement credential in memory takes precedence over stale readable storage.
  if (memoryTokenOverridesStorage && memoryToken) return memoryToken
  try {
    const stored = safeStorage(explicitStorage)?.getItem(key)
    if (stored) {
      memoryToken = stored
      return stored
    }
  } catch {}
  return memoryToken
}

export function writePlayerToken(token, explicitStorage) {
  memoryToken = token || null
  if (explicitStorage === undefined && typeof window !== 'undefined')
    queueMicrotask(() => window.dispatchEvent(new Event('astralinks-player')))
  try {
    const storage = safeStorage(explicitStorage)
    if (!storage) {
      memoryTokenOverridesStorage = Boolean(memoryToken)
      return false
    }
    if (token) storage.setItem(key, token)
    else storage.removeItem(key)
    memoryTokenOverridesStorage = false
    return true
  } catch {
    memoryTokenOverridesStorage = Boolean(memoryToken)
    return false
  }
}

// H8: Strict endpoint-specific success schema validators so malformed or inconsistent
// 200 payloads never trigger false expiration, corrupt ack counts, or clear recovery data.
export function isValidStartGame(
  course,
  game,
  expectedCourseId = null,
  { discardTicket = null, resume = false } = {},
) {
  if (
    !course ||
    !game ||
    typeof game !== 'object' ||
    typeof game.ticket !== 'string' ||
    game.ticket.length === 0 ||
    !Array.isArray(game.winds) ||
    game.winds.length !== course.holes.length
  ) {
    return false
  }
  // H8: An explicit replacement MUST return a brand-new ticket, never the discarded ticket.
  if (discardTicket && game.ticket === discardTicket) return false
  if (expectedCourseId && game.id !== expectedCourseId) return false
  if (game.splits && (!resume || !game.shots?.length || !splitBoards(game.id))) return false
  // H8: A fresh start or replacement (!resume) MUST have zero pre-existing progress.
  if (!resume) {
    if ((game.completedHoles ?? 0) !== 0) return false
    if (Array.isArray(game.shots) && game.shots.length > 0) return false
  }
  for (const w of game.winds) {
    if (!w || !Number.isFinite(w.heading) || !Number.isFinite(w.mph) || w.mph < 0 || w.mph > 40) {
      return false
    }
  }
  if (game.completedHoles !== undefined) {
    if (
      !Number.isInteger(game.completedHoles) ||
      game.completedHoles < 0 ||
      game.completedHoles > course.holes.length
    ) {
      return false
    }
  }
  if (game.shots !== undefined) {
    if (!Array.isArray(game.shots)) return false
    const expectedCompleted = game.completedHoles ?? 0
    if (expectedCompleted > 0 && game.shots.length < expectedCompleted) return false
    if (game.shots.length > 0) {
      const replayed = replayRankedProgress(course, game.winds, game.shots)
      if (!replayed || replayed.completedHoleShots.length !== expectedCompleted) return false
      if (game.splits && !validSplits(game.id, game.splits, replayed.round.players[0].scores, false)) return false
    } else if (expectedCompleted !== 0) {
      return false
    }
  } else if (game.completedHoles && game.completedHoles > 0) {
    return false
  }
  return true
}

export function isValidHoleCheckpoint(
  data,
  expectedIndex,
  expectedHoles,
  { expectedPlayer = null, playedHoles = expectedHoles } = {},
) {
  const maxAllowedCompleted = Math.min(expectedHoles, playedHoles)
  return Boolean(
    data &&
      typeof data === 'object' &&
      Array.isArray(data.rows) &&
      Array.isArray(data.counts) &&
      (!expectedPlayer || !data.name || data.name === expectedPlayer) &&
      data.checkpoint &&
      data.checkpoint.acknowledged === true &&
      data.checkpoint.index === expectedIndex &&
      Number.isInteger(data.checkpoint.completedHoles) &&
      data.checkpoint.completedHoles >= expectedIndex + 1 &&
      data.checkpoint.completedHoles <= maxAllowedCompleted &&
      data.checkpoint.holes === expectedHoles,
  )
}

export function isValidFinishResult(result, { course = null, submittedScore = null, expectedPlayer = null } = {}) {
  if (
    !result ||
    typeof result !== 'object' ||
    typeof result.name !== 'string' ||
    result.name.length === 0 ||
    !Number.isInteger(result.rank) ||
    result.rank < 1 ||
    !Number.isInteger(result.score)
  ) {
    return false
  }
  if (expectedPlayer && result.name !== expectedPlayer) return false
  if (result.improved != null && typeof result.improved !== 'boolean') return false
  if (result.improved && Number.isInteger(submittedScore) && result.score !== submittedScore) return false
  const minScore = course ? course.holes.length : 1
  const maxScore = Number.isInteger(submittedScore) ? submittedScore : course ? course.holes.length * 12 : 216
  return result.score >= minScore && result.score <= maxScore
}

// Ranks refer to the player's best, which can be lower than today's score.
// Verify the split against replayed strokes, including penalties and pickups.
function validSplits(id, splits, scores, finished) {
  const boards = splitBoards(id)
  if (!boards) return !splits
  if (!scores || (!finished && splits?.back)) return false
  return (finished ? ['front', 'back'] : ['front']).every((side) => {
    const start = side === 'front' ? 0 : 9
    const nine = scores.slice(start, start + 9)
    const best = splits?.[side]
    return nine.length === 9 &&
      best?.id === boards[side] &&
      best.strokes === nine.reduce((a, b) => a + b, 0) &&
      Number.isInteger(best.score) && best.score >= 9 && best.score <= best.strokes &&
      Number.isInteger(best.rank) && best.rank > 0 &&
      typeof best.improved === 'boolean' && (!best.improved || best.score === best.strokes)
  })
}

export function isValidAuthResponse(data) {
  return Boolean(
    data &&
      typeof data === 'object' &&
      typeof data.token === 'string' &&
      /^[0-9a-f]{64}$/.test(data.token) &&
      typeof data.name === 'string' &&
      data.name.length > 0,
  )
}

// Pure helper for leaderboard no-active-round pruning (H8 & B5): ONLY strict `activeRound === null`
// with a verified matching player identity AND unchanged session token authorizes clearing.
export function pruneStaleBoardSave(courseId, boardData, preLocalSave, { storage, preToken = undefined } = {}) {
  if (!preLocalSave || !boardData || boardData.activeRound !== null) return false
  // A lost finish reply looks exactly like a board with no active round.
  if (preLocalSave.stage === 'finished') return false
  if (preToken !== undefined && readPlayerToken(storage) !== preToken) return false
  if (typeof boardData.name !== 'string' || !boardData.name) return false
  if (preLocalSave.player && preLocalSave.player !== boardData.name) return false
  clearRanked(courseId, { ticket: preLocalSave.ticket, storage })
  return true
}

// H11: Complete a recovery rotation safely — ALWAYS retain the rotated replacement credential
// even if the dialog closed OR another auth changed preToken concurrently (holding it in
// pendingRecoveredAuth so the player can explicitly switch without losing the rotated token).
export async function completeRecovery(
  codeValue,
  { request = api, storage, preToken = readPlayerToken(storage) } = {},
) {
  const data = await request('recover', { code: codeValue })
  if (!isValidAuthResponse(data)) throw malformedError('Recovery response was invalid.')
  const tokenStillSame = readPlayerToken(storage) === preToken
  if (!tokenStillSame) {
    pendingRecoveredAuth = { name: data.name, token: data.token }
    return { applied: false, persisted: false, conflict: true, pending: true, data }
  }
  pendingRecoveredAuth = null
  const persisted = writePlayerToken(data.token, storage)
  return { applied: true, persisted, conflict: false, pending: false, data }
}

function malformedError(message = 'Unexpected server response. Your local progress is kept — please try again.') {
  return new ApiError(message, { kind: 'server', code: 'malformed' })
}

export function requestProfile(golfer) {
  return api('profile', golfer ? { golfer } : undefined)
}

export async function registerPlayer(name, golfer = guestGolfer()) {
  const preToken = readPlayerToken()
  const player = await api('players', { name, golfer })
  if (!isValidAuthResponse(player)) throw malformedError('Registration response was invalid.')
  if (readPlayerToken() !== preToken) throw new Error('The signed-in player changed. Reopen your profile.')
  return { player, persisted: writePlayerToken(player.token) }
}

export async function recoveryCode() {
  const data = await api('backup', {})
  if (!/^[0-9a-f]{32}$/.test(data.code)) throw malformedError('Recovery code unavailable.')
  return data.code
}

async function api(path, body) {
  const token = readPlayerToken()
  const method = body ? 'POST' : 'GET'
  const url = '/api/rankings/' + path
  // M5: Zero request instrumentation work while diagnostics is disabled.
  const reqId = diagnostics?.enabled ? diagnostics.beginRequest(method, url) : null
  let status = null
  let ok = false
  let errorTag = null
  try {
    let response
    try {
      response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      })
    } catch (err) {
      errorTag = err?.name || 'network'
      throw new ApiError('Network error. Check your connection and try again.', {
        kind: 'network',
      })
    }
    status = response.status
    let data = null
    try {
      data = await response.json()
    } catch {
      data = null
    }
    if (!response.ok || !data || typeof data !== 'object') {
      const code = data?.code || null
      const kind = !response.ok ? classifyError(status, code) : 'server'
      errorTag = code || kind
      throw new ApiError(data?.error || 'Rankings unavailable. Check the game server.', {
        kind,
        status,
        code,
        data,
      })
    }
    ok = true
    return data
  } finally {
    if (reqId !== null) diagnostics?.endRequest(reqId, { status, ok, error: errorTag })
  }
}

export function dailyShot(game, turn, input) {
  return api('daily/shot', { ticket: game.ticket, turn, input })
}

// B4 & B5: Persist completed ranked hole checkpoints strictly in order, continuously draining
// newly completed holes arriving mid-flight, requiring validated acknowledgements, and guarding
// local writes against stale ticket overwrites.
export function syncRankedCheckpoints(course, game, { request = api, storage, isCurrent = () => true } = {}) {
  if (!game || !course || game.id === 'daily' || !game.ticket || game._finished) {
    return Promise.resolve({ ackedHoles: Number.isInteger(game?.ackedHoles) ? game.ackedHoles : 0, lastBoard: null })
  }
  if (game._syncing) return game._syncing
  const ticket = game.ticket
  const courseId = game.id
  let wrapped
  const task = (async () => {
    let lastBoard = null
    while (true) {
      if (game._finished || game.ticket !== ticket || !isCurrent()) break
      const replay = replayRankedProgress(course, game.winds, game.shots)
      // The last swing sends one complete transcript to /finish. That request
      // also verifies any holes still waiting in this queue.
      if (!replay || replay.round.stage === 'finished') break
      const completed = replay.completedHoleShots
      const acked = Number.isInteger(game.ackedHoles) ? game.ackedHoles : 0
      if (acked >= completed.length) break
      const index = acked
      const data = await request(courseId + '/hole', {
        ticket,
        index,
        shots: completed[index],
      })
      if (game._finished || game.ticket !== ticket || !isCurrent()) break
      if (
        !isValidHoleCheckpoint(data, index, course.holes.length, {
          expectedPlayer: game.player || null,
          playedHoles: completed.length,
        })
      ) {
        throw malformedError('Unexpected checkpoint response. Your local progress is kept — please retry.')
      }
      if (splitBoards(courseId) && data.checkpoint.completedHoles >= 9) {
        if (!validSplits(courseId, data.splits, replay.round.players[0].scores, false))
          throw malformedError('Front 9 result unconfirmed. Retry to check your score.')
        game.splits = data.splits
      }
      lastBoard = data
      const nextAcked = Math.min(course.holes.length, Math.max(acked + 1, data.checkpoint.completedHoles))
      game.ackedHoles = nextAcked
      // B4 & B5: Require an existing matching ticket in storage so a late checkpoint can
      // never resurrect a finished/cleared save or overwrite a replacement round.
      saveRanked(game, { storage, expectedTicket: ticket, requireExisting: true })
    }
    return { ackedHoles: Number.isInteger(game.ackedHoles) ? game.ackedHoles : 0, lastBoard }
  })()
  wrapped = task.finally(() => {
    if (game._syncing === wrapped) game._syncing = null
  })
  game._syncing = wrapped
  return wrapped
}

// Pure testable finish helper (B4, B5, H8): coordinates pending checkpoints, validates finish
// schema against expected player & plausible personal-best bounds, marks terminal state so
// late checkpoints cannot resurrect cleared saves, and clears only the exact matching ticket.
export async function submitRankedFinish(
  course,
  game,
  score,
  { request = api, storage, isCurrent = () => true } = {},
) {
  const ticket = game.ticket
  const courseId = game.id
  const token = readPlayerToken(storage)
  if (game._syncing) {
    await game._syncing.catch(() => {})
  }
  if (game.ticket !== ticket || readPlayerToken(storage) !== token)
    throw new Error('The round or signed-in player changed. Return to the clubhouse to confirm your score.')
  let result
  try {
    result = await request(courseId + '/finish', { ticket, shots: game.shots, score })
  } catch (err) {
    // Only an authenticated, definitive expiry for the owner can retire an
    // unconfirmed card. Never erase a card on a timeout or a player switch.
    if (err instanceof ApiError && err.status === 409 && err.code === 'expired' &&
        game.player && err.player === game.player && readPlayerToken(storage) === token && isCurrent())
      clearRanked(courseId, { ticket, storage })
    throw err
  }
  const legacy = result?.legacyTotalOnly === true && !result.splits && splitBoards(courseId)
  const scores = splitBoards(courseId) && replayRankedProgress(course, game.winds, game.shots)?.round.players[0].scores
  if (
    !isValidFinishResult(result, {
      course,
      submittedScore: score,
      expectedPlayer: game.player || null,
    }) ||
    (!legacy && !validSplits(courseId, result.splits, scores, true))
  ) {
    throw malformedError('Unexpected finish response. Your local progress is kept — tap Retry to confirm.')
  }
  game._finished = true
  if (isCurrent() && readPlayerToken(storage) === token) clearRanked(courseId, { ticket, storage })
  return result
}

export async function discardRanked({ id, ticket, player }, { request = api, storage } = {}) {
  if (!rankedCourses.has(id) || typeof ticket !== 'string' || !ticket) throw new Error('Invalid ranked round.')
  const token = readPlayerToken(storage)
  let name
  try {
    const result = await request(id + '/discard', { ticket })
    if (result?.discarded !== true || result.id !== id || result.ticket !== ticket ||
        typeof result.name !== 'string' || !result.name)
      throw malformedError()
    name = result.name
  } catch (err) {
    // A retry after a lost reply can find the ticket already gone. Only the
    // same authenticated player can confirm that a stale local copy can go.
    if (!(err instanceof ApiError && err.code === 'expired' && err.status === 409 && player && err.player))
      throw err
    name = err.player
  }
  if (readPlayerToken(storage) !== token)
    throw new Error('The signed-in player changed. Reopen the leaderboard.')
  if (player && name !== player) throw new Error('Sign in as ' + player + ' to discard this round.')
  if (!clearRanked(id, { ticket, storage }))
    throw new Error('Round ended, but this browser couldn’t remove the save. Try again.')
}

// Pure testable resume helper (B2, B5, H8): captures pre-request local save identity, validates
// response schema, revalidates live storage ticket immediately before launch so a stale
// successful resume can never overwrite a replacement round, and never deletes another player's
// save when player identity is unknown.
export async function executeRankedResume(
  courseId,
  {
    request = api,
    storage,
    expectedPlayer = null,
    activeTicket = null,
    isCurrent = () => true,
  } = {},
) {
  const route = official.get(courseId)
  if (!route || courseId === 'daily') return null
  const preToken = readPlayerToken(storage)
  const preSlots = rankedSlotTickets(courseId, { storage })
  const preLocal = savedRanked(courseId, { storage, player: expectedPlayer })
  const preTicket = preLocal?.ticket || null
  if (preLocal?.stage === 'finished' && (!activeTicket || activeTicket === preTicket)) {
    // A successful finish ends the active ticket, so /start would return
    // "expired" after a dropped acknowledgement. Re-submit the *same* shots
    // with /finish instead. Only the authenticated owner can confirm them.
    const replay = replayRankedProgress(route, preLocal.winds, preLocal.shots)
    if (!isCurrent() || !replay || rankedSlotTicket(courseId, { storage, player: preLocal.player }) !== preTicket)
      return null
    return { course: route, game: { ...preLocal, round: replay.round }, source: 'local' }
  }
  let game
  try {
    game = await request(courseId + '/start', { resume: true })
  } catch (err) {
    // B5: Only delete a pre-captured save on confirmed terminal expiration when:
    // (1) current session token is unchanged, (2) player's slot still holds preTicket, AND
    // (3) server explicitly identified the authenticated player and it matches preLocal.player!
    const tokenUnchanged = readPlayerToken(storage) === preToken
    const serverPlayer = err instanceof ApiError ? err.player : null
    const slotStillPre = Boolean(
      preTicket && rankedSlotTicket(courseId, { storage, player: preLocal?.player || serverPlayer }) === preTicket,
    )
    const serverPlayerMatches = Boolean(
      serverPlayer && (!preLocal?.player || serverPlayer === preLocal.player),
    )
    if (isCurrent() && tokenUnchanged && slotStillPre && err instanceof ApiError && err.kind === 'expired' && serverPlayerMatches) {
      clearRanked(courseId, { ticket: preTicket, storage })
    }
    throw err
  }
  if (!isCurrent()) return null
  if (!isValidStartGame(route, game, courseId, { resume: true })) {
    throw malformedError()
  }
  const verifiedPlayer = (typeof game.name === 'string' && game.name) || expectedPlayer || null
  if (readPlayerToken(storage) !== preToken) return null
  const liveTicket = rankedSlotTicket(courseId, { storage, player: verifiedPlayer })
  // Another tab may have discarded this ticket while Resume was in flight.
  if (!liveTicket && Object.values(preSlots).includes(game.ticket)) return null
  // A replacement may have committed even though its response was lost. Only
  // supersede an unchanged slot for the player identified by the server.
  const superseded = liveTicket && liveTicket !== game.ticket
  if (superseded && (typeof game.name !== 'string' || !game.name || preSlots[game.name] !== liveTicket)) return null
  // B5: Reconcile against the LATEST live local save (not stale preLocal) so shots saved
  // while resume was in flight are preserved instead of being rolled back to 0.
  const liveLocal = savedRanked(courseId, { storage, player: verifiedPlayer })
  const candidateLocal =
    liveLocal && liveLocal.ticket === game.ticket
      ? liveLocal
      : preLocal && preLocal.ticket === game.ticket
        ? preLocal
        : null
  const matchingLocal =
    candidateLocal && (!verifiedPlayer || !candidateLocal.player || candidateLocal.player === verifiedPlayer)
      ? candidateLocal
      : null
  const restored = reconcileRankedResume(route, game, matchingLocal)
  if (!restored) {
    throw malformedError('Unable to replay server round data. Your local progress is kept — please retry.')
  }
  const resumed = {
    ...restored.game,
    player: verifiedPlayer || matchingLocal?.player || null,
    round: restored.round,
  }
  if (superseded || !liveTicket) {
    const claim = claimRankedSlot(resumed, { storage, expectedTicket: liveTicket })
    if (claim.conflict) return null
    if (!claim.persisted) resumed.storageWarning = 'This browser could not save locally; completed holes still sync to the server.'
  }
  return { course: route, game: resumed, source: restored.source }
}

// Pure testable start/replacement helper (B5 & H8): captures pre-request per-player slot ownership,
// validates zero pre-existing progress and fresh ticket, atomically claims the per-player slot
// (aborting launch on ownership/same-ticket-shot conflict, while still launching with storageWarning
// if localStorage throws QuotaExceededError).
export async function executeRankedStart(
  courseId,
  {
    request = api,
    storage,
    playerName = null,
    discardTicket = null,
  } = {},
) {
  const route = official.get(courseId)
  if (!route || courseId === 'daily') return null
  const preSlotTicket = rankedSlotTicket(courseId, { storage, player: playerName })
  const preSlotTickets = rankedSlotTickets(courseId, { storage })
  const payload = discardTicket ? { discardTicket } : {}
  const game = await request(courseId + '/start', payload)
  if (!isValidStartGame(route, game, courseId, { discardTicket, resume: false })) {
    throw malformedError(
      discardTicket
        ? 'Replacement response was invalid. Your existing round is kept.'
        : 'Start response was invalid. Please try again.',
    )
  }
  const verifiedPlayer = (typeof game.name === 'string' && game.name) || playerName || null
  // B5: Always resolve expected pre-request ticket from the PRE-REQUEST snapshot (never post-await storage)
  // so a delayed start after an account switch can never overwrite a newer replacement save.
  const preOwnerTicket = verifiedPlayer
    ? (preSlotTickets[verifiedPlayer] ?? preSlotTickets[''] ?? null)
    : preSlotTicket
  const expectedTicket = typeof game.name === 'string' && game.name ? preOwnerTicket : discardTicket || preOwnerTicket
  const nextGame = {
    ...game,
    player: verifiedPlayer,
    shots: [],
    holeStart: 0,
    ackedHoles: 0,
  }
  const claim = claimRankedSlot(nextGame, { storage, expectedTicket })
  if (claim.conflict) return null
  if (!claim.persisted) {
    nextGame.storageWarning =
      'This browser could not save locally; completed holes still sync to the server.'
  }
  return nextGame
}

export function executeRankedReplace(courseId, discardTicket, options = {}) {
  return executeRankedStart(courseId, { ...options, discardTicket })
}

function render(board, course, intro) {
  const par = course.holes.reduce((n, h) => n + h.par, 0)
  $('boardInfo').textContent =
    course.holes.length + ' holes   /   Par ' + par + '   /   Best score per player'
  const daily = board.date && dailyHole(Date.parse(board.date))
  const header = $('boardDate')
  header.textContent = daily ? 'Daily Hole  /  ' + board.date + ' UTC' : 'AstraLinks  /  All time'
  $('boardTitle').textContent = daily ? daily.hole.name : 'Leaderboard'
  if (intro) {
    header.textContent = 'Ranked round  /  ' + course.holes.length + ' holes'
    $('boardTitle').textContent = course.name
  }
  if (daily) {
    $('board').style.setProperty('--daily-art', 'url("/golf/holes/' + daily.hole.layout + '.webp")')
    $('boardInfo').textContent =
      'Par ' +
      daily.hole.par +
      '  ·  ' +
      daily.wind.mph +
      ' mph  ·  One attempt per player. Resets at midnight UTC.'
  }
  const table = document.createElement('table')
  function row(items, headerRow = false) {
    const tr = table.insertRow()
    for (const value of items) {
      const cell = document.createElement(headerRow ? 'th' : 'td')
      cell.textContent = value
      tr.append(cell)
    }
    return tr
  }
  row(['Rank', 'Player', 'Strokes', 'To par'], true)
  for (const { rank, name, score } of board.rows) {
    const diff = score - par
    const tr = row([rank, name, score, diff === 0 ? 'E' : diff > 0 ? '+' + diff : diff])
    if (name === board.name) tr.className = 'mine'
  }
  $('standings').replaceChildren(table)
  if (!board.rows.length) {
    const empty = document.createElement('div')
    empty.className = 'first-tee'
    empty.textContent = daily ? 'First on the tee' : 'Set the course record'
    const detail = document.createElement('p')
    detail.textContent = daily
      ? 'Same hole, same wind for everyone today.'
      : course.holes.length === 1
        ? 'Finish this hole in ranked play to take the first spot.'
        : 'Finish a ranked round to take the first spot.'
    empty.append(detail)
    $('standings').append(empty)
  }
  $('claim').hidden = $('handle').disabled = Boolean(board.name) || (!daily && !intro)
  $('myRank').hidden = !board.name
  const best = board.personal
  $('myRank').textContent = board.name
    ? board.name +
      '  ·  ' +
      (best ? '#' + best.rank + '  /  Best ' + best.score : 'No ranked score yet')
    : ''
  $('rankStart').hidden = Boolean(daily && best)
  $('rankStart').textContent = daily
    ? board.active
      ? 'Resume daily'
      : 'Play today’s hole'
    : board.resumable
      ? 'Resume ranked round'
      : intro
        ? 'Start ranked round'
        : 'Play ranked'
  $('rankOptions').hidden = Boolean(daily || !board.resumable)
  $('rankDiscard').textContent = 'Start new round'
  $('backup').hidden = !board.name
  $('recover').hidden = Boolean(board.name)
  $('dailyPractice').hidden = !daily
  $('playerTools').hidden = false
}

export function rankings(menu, start, practice, confirmDiscard) {
  const dialog = $('board')
  let id,
    date,
    intro,
    needsNickname,
    playerName = null,
    resumableInfo = null,
    confirmingDiscard = false,
    recovering = false,
    revision = 0
  const status = $('boardStatus')
  const picker = $('boardHole')
  picker.onchange = () => open(id, false, picker.value)

  function busy(flag) {
    for (const el of document.querySelectorAll(
      '#boardCourses button, #boardFormats button, #rankEntry button, #playerTools button, #useCode',
    ))
      el.disabled = flag
    picker.disabled = flag
  }

  function buildResumableInfo(courseId, activeRound, name) {
    if (courseId === 'daily') return null
    const course = official.get(courseId)
    if (!course) return null
    const local = savedRanked(courseId, { player: name })
    if (local?.stage === 'finished' && (!activeRound || activeRound.ticket === local.ticket))
      return { finished: true, ticket: local.ticket, hole: local.hole, label: 'Score awaiting confirmation' }
    if (!activeRound) return null
    const localMatches = Boolean(local && (!activeRound.ticket || local.ticket === activeRound.ticket))
    const holeIdx = localMatches
      ? local.hole
      : Math.min(course.holes.length - 1, activeRound.completedHoles ?? 0)
    return {
      label: formatHoleProgress(course, holeIdx),
      hole: holeIdx,
      ticket: activeRound.ticket || local?.ticket || null,
      completedHoles: activeRound.completedHoles ?? 0,
      source: localMatches ? 'local' : 'server',
    }
  }

  function roundStatus(info) {
    if (!info) return ''
    return info.finished ? info.label : 'Saved · ' + info.label
  }

  function applyResumableUI(info, message = '') {
    resumableInfo = info
    confirmingDiscard = false
    $('rankStart').textContent = info
      ? info.finished ? 'Confirm score' : 'Resume ranked round'
      : intro
        ? 'Start ranked round'
        : 'Play ranked'
    $('rankOptions').hidden = !info || info.finished || id === 'daily'
    $('rankDiscard').textContent = 'Start new round'
    status.textContent = message || roundStatus(info)
  }

  async function open(courseId, direct = false, selected = '', notice = '') {
    intro = direct
    confirmingDiscard = false
    const version = ++revision
    const switchingCourse = id !== (official.has(courseId) ? courseId : 'tideline')
    if (switchingCourse || selected === '') resumableInfo = null
    id = official.has(courseId) ? courseId : 'tideline'
    const route = official.get(id)
    picker.hidden = intro || id === 'daily'
    picker.replaceChildren(new Option('Round standings', ''))
    route.holes.forEach((h, i) => picker.add(new Option('Hole ' + holeNumber(route, i) + ' · ' + h.name, i)))
    picker.value = selected
    dialog.dataset.course = id
    dialog.classList.toggle('rank-intro', intro)
    dialog.classList.remove('restoring')
    dialog.scrollTop = 0
    const venue = formats.get(id)?.venue || id
    for (const btn of $('boardCourses').children)
      btn.setAttribute('aria-pressed', String(btn.value === venue))
    const formatsRow = $('boardFormats')
    formatsRow.hidden = !formats.has(id)
    if (formatsRow.dataset.venue !== venue) {
      formatsRow.dataset.venue = venue
      formatsRow.replaceChildren()
      for (const [value, format] of formats)
        if (format.venue === venue) addTab(formatsRow, value, format.label)
    }
    for (const btn of formatsRow.children)
      btn.setAttribute('aria-pressed', String(btn.value === id))
    $('rankEntry').hidden = $('playerTools').hidden = $('recovery').hidden = $('rankOptions').hidden = true
    $('recoveryCode').value = ''
    $('boardTitle').textContent = intro ? official.get(id).name : id === 'daily' ? 'Daily Hole' : 'Leaderboard'
    $('boardDate').textContent = 'AstraLinks'
    $('boardInfo').textContent = ''
    $('standings').replaceChildren()
    status.textContent = intro ? 'Preparing the first tee…' : 'Loading leaderboard…'
    if (!dialog.open) dialog.showModal()
    busy(false)
    try {
      const preToken = readPlayerToken()
      const hasToken = Boolean(preToken)
      const capturedCourseId = id
      // B5: Capture pre-request local save ticket BEFORE awaiting leaderboard response.
      const preLocalSave = capturedCourseId !== 'daily' ? savedRanked(capturedCourseId) : null
      let data
      if (intro && !hasToken) {
        data = { rows: [] }
      } else if (selected === '') {
        data = await api(capturedCourseId)
      } else {
        // Keep active-round check consistent across course and individual-hole views (B3).
        const [holeData, courseData] = await Promise.all([
          api(capturedCourseId + '/hole?index=' + selected),
          hasToken ? api(capturedCourseId).catch(() => null) : Promise.resolve(null),
        ])
        data = { ...holeData, activeRound: courseData?.activeRound }
      }
      if (version !== revision || id !== capturedCourseId) return
      if (!Array.isArray(data.rows)) throw malformedError('Leaderboard response was invalid.')
      date = data.date
      playerName = data.name || null
      needsNickname = !data.name
      if (capturedCourseId !== 'daily' && data.name) {
        if (selected === '' && data.activeRound === null) {
          // H8 & B5: ONLY strict activeRound === null with matching player & unchanged token prunes.
          pruneStaleBoardSave(capturedCourseId, data, preLocalSave, { preToken })
        }
        if (data.activeRound !== undefined || selected === '')
          resumableInfo = buildResumableInfo(capturedCourseId, data.activeRound, data.name)
      } else {
        resumableInfo = null
      }
      const hole = route.holes[selected]
      if (hole && data.personal && !data.rows.some((row) => row.name === data.name)) data.rows.push(data.personal)
      render({ ...data, resumable: Boolean(resumableInfo) }, hole ? { holes: [hole] } : route, intro)
      if (resumableInfo?.finished) applyResumableUI(resumableInfo)
      if (hole && !resumableInfo) {
        $('boardInfo').textContent = 'Par ' + hole.par + '  /  Top 5  /  Best score per player'
        $('rankStart').textContent = 'Play ranked round'
      } else if (hole) {
        $('boardInfo').textContent = 'Par ' + hole.par + '  /  Top 5  /  Best score per player'
      }
      $('rankEntry').hidden = false
      const pendingRec = getPendingRecovery()
      if (pendingRec) {
        renderPendingRecoveryNotice(pendingRec.name)
      } else {
        status.textContent = notice || roundStatus(resumableInfo)
      }
      if (intro && data.name && !resumableInfo && !notice && !pendingRec && dialog.open) {
        await play(version, { resume: false })
      }
    } catch (err) {
      if (version === revision) status.textContent = err.message
    }
  }

  function addTab(parent, value, label) {
    const btn = document.createElement('button')
    btn.value = value
    btn.textContent = label
    btn.onclick = () => open(value)
    parent.append(btn)
  }
  for (const venue of venues) addTab($('boardCourses'), venue.id, venue.label)
  $('daily').onclick = () => open('daily')
  $('dailyPractice').onclick = () => {
    dialog.close()
    practice(dailyHole(Date.parse(date)))
  }
  $('rankings').onclick = () => open(menu.current().id)
  $('boardClose').onclick = () => {
    if (!recovering) dialog.close()
  }
  dialog.oncancel = (e) => {
    if (recovering) e.preventDefault()
  }
  dialog.onclose = () => {
    revision++
    $('recoveryCode').value = ''
  }
  const code = $('recoveryCode')
  function showCode(value = '') {
    dialog.classList.add('restoring')
    $('recovery').hidden = false
    $('recoveryLabel').textContent = value
      ? 'Keep this code private. Restoring signs out the old device. A new code replaces the old one.'
      : 'Enter your private recovery code'
    $('useCode').hidden = code.readOnly = Boolean(value)
    code.value = value
    code.focus()
    code.select()
  }
  $('cancelCode').onclick = () => {
    dialog.classList.remove('restoring')
    status.textContent = ''
    $('recovery').hidden = true
    code.value = ''
  }
  $('recover').onclick = () => showCode()
  $('backup').onclick = async () => {
    const version = revision
    busy(true)
    try {
      const value = await recoveryCode()
      if (version === revision) showCode(value)
    } catch (err) {
      if (version === revision) status.textContent = err.message
    } finally {
      if (version === revision) busy(false)
    }
  }
  function renderPendingRecoveryNotice(name) {
    const switchBtn = document.createElement('button')
    switchBtn.type = 'button'
    switchBtn.textContent = 'Complete switch to ' + name
    switchBtn.onclick = async () => {
      const applied = applyPendingRecovery()
      if (!applied) return
      const warn = applied.persisted
        ? ''
        : 'Signed in for this tab, but browser storage is blocked. Select Get recovery code before closing this tab.'
      await open(id, intro, '', warn)
    }
    const keepBtn = document.createElement('button')
    keepBtn.type = 'button'
    keepBtn.textContent = 'Keep current'
    keepBtn.onclick = () => {
      clearPendingRecovery()
      status.textContent = ''
    }
    status.replaceChildren(
      'Recovered ' + name + ' while another sign-in changed this browser. ',
      switchBtn,
      ' ',
      keepBtn,
    )
  }

  $('recovery').onsubmit = async (e) => {
    e.preventDefault()
    if (code.readOnly || recovering) return
    const version = revision
    const capturedCourseId = id
    const capturedIntro = intro
    const preToken = readPlayerToken()
    recovering = true
    busy(true)
    try {
      // H11: Always retain the rotated credential (applying immediately if preToken unchanged,
      // or holding in pendingRecoveredAuth if another auth changed preToken concurrently).
      const outcome = await completeRecovery(code.value, { preToken })
      if (version !== revision || !dialog.open) return
      if (outcome.conflict && outcome.pending) {
        renderPendingRecoveryNotice(outcome.data.name)
        return
      }
      const warning = outcome.persisted
        ? ''
        : 'Signed in for this tab, but browser storage is blocked. Select Get recovery code before closing this tab.'
      await open(capturedCourseId, capturedIntro, '', warning)
    } catch (err) {
      if (version === revision) status.textContent = err.message
    } finally {
      recovering = false
      if (version === revision) busy(false)
    }
  }
  $('rankAbandon').onclick = () => {
    if (!resumableInfo?.ticket || id === 'daily') return
    applyResumableUI(resumableInfo)
    const { ticket, hole } = resumableInfo
    confirmDiscard({ id, ticket, hole, player: playerName, course: official.get(id) }, () => {
      if (intro) return dialog.close()
      applyResumableUI(null, 'Round discarded.')
      $('rankStart').focus()
    })
  }
  $('rankDiscard').onclick = async () => {
    if ($('rankDiscard').disabled || !resumableInfo) return
    if (!confirmingDiscard) {
      confirmingDiscard = true
      $('rankDiscard').textContent = 'Confirm discard & start new'
      status.textContent =
        'Replace this round? Posted scores stay on the leaderboard. Confirm to start over or resume to keep playing.'
      return
    }
    const discardTicket = resumableInfo.ticket
    confirmingDiscard = false
    await play(revision, { resume: false, discardTicket })
  }
  $('rankEntry').onsubmit = async (e) => {
    e.preventDefault()
    if ($('rankStart').disabled) return
    if (needsNickname && !intro && id !== 'daily') return open(id, true)
    confirmingDiscard = false
    await play(revision, { resume: Boolean(resumableInfo) })
  }

  async function play(version, { resume = false, discardTicket = null } = {}) {
    busy(true)
    status.textContent = resume ? 'Resuming ranked round…' : 'Preparing the first tee…'
    const capturedCourseId = id
    const capturedPlayer = playerName
    const preSlotTicket = capturedCourseId !== 'daily' ? rankedSlotTicket(capturedCourseId, { player: capturedPlayer }) : null
    const preSlotTickets = capturedCourseId !== 'daily' ? rankedSlotTickets(capturedCourseId) : Object.create(null)
    const preLocal =
      capturedCourseId !== 'daily'
        ? savedRanked(capturedCourseId, { player: capturedPlayer })
        : null
    let persistWarning = ''
    try {
      if (needsNickname) {
        const name = $('handle').value.trim()
        // Retain a newly minted credential even if the dialog closed in flight.
        const { player, persisted } = await registerPlayer(name)
        if (version !== revision || id !== capturedCourseId) return
        playerName = player.name
        needsNickname = false
        render({ ...player, date, rows: [] }, official.get(capturedCourseId), intro)
        if (!persisted) {
          // H11: Pause on the board with Get recovery code visible so the player can back up
          // their unpersisted credential before teeing off (clicking Start again proceeds).
          persistWarning =
            'Signed in for this tab, but browser storage is blocked. Select Get recovery code to save access, or click Start again to continue.'
          status.textContent = persistWarning
          return
        }
      }
      const route = official.get(capturedCourseId)
      if (resume && capturedCourseId !== 'daily') {
        const isCurrent = () => version === revision && id === capturedCourseId && dialog.open
        const result = await executeRankedResume(capturedCourseId, {
          expectedPlayer: capturedPlayer, activeTicket: resumableInfo?.ticket, isCurrent,
        })
        if (!isCurrent()) return
        if (!result) {
          status.textContent = 'Round changed. Reopen the leaderboard to resume.'
          return
        }
        dialog.close()
        launchResumed(result)
        return
      }
      const payload = capturedCourseId === 'daily' ? { date } : discardTicket ? { discardTicket } : {}
      const game = await api(capturedCourseId + '/start', payload)
      if (version !== revision || id !== capturedCourseId || !dialog.open) return
      if (!isValidStartGame(route, game, capturedCourseId, { discardTicket, resume })) throw malformedError()
      if (capturedCourseId === 'daily') {
        dialog.close()
        start({ ...game, shots: [] })
        return
      }
      const verifiedPlayer = (typeof game.name === 'string' && game.name) || playerName || null
      if (verifiedPlayer) playerName = verifiedPlayer
      // B5: Atomically claim per-player local slot ownership requiring pre-request owner (including null!)
      // so a delayed initial start or same-ticket race can NEVER overwrite a newer save or shots,
      // while quota-exhausted storage still launches cleanly with storageWarning.
      const startedGame = {
        ...game,
        player: verifiedPlayer,
        shots: [],
        holeStart: 0,
        ackedHoles: 0,
        ...(memoryTokenOverridesStorage
          ? { storageWarning: 'Browser storage is blocked; get a recovery code on Leaderboard before closing this tab.' }
          : {}),
      }
      const preOwnerTicket = verifiedPlayer
        ? (preSlotTickets[verifiedPlayer] ?? preSlotTickets[''] ?? null)
        : preLocal && (!preLocal.player || preLocal.player === verifiedPlayer)
          ? preLocal.ticket
          : preSlotTicket
      const expectedTicket = typeof game.name === 'string' && game.name ? preOwnerTicket : discardTicket || preOwnerTicket
      const claim = claimRankedSlot(startedGame, { expectedTicket })
      if (claim.conflict) {
        status.textContent = 'Round changed. Reopen the leaderboard to resume.'
        return
      }
      if (!claim.persisted && !startedGame.storageWarning) {
        startedGame.storageWarning =
          'This browser could not save locally; completed holes still sync to the server.'
      }
      dialog.close()
      start(startedGame)
    } catch (err) {
      if (version !== revision || id !== capturedCourseId) return
      if (err instanceof ApiError && err.code === 'active_round' && err.data?.activeRound) {
        const info = buildResumableInfo(capturedCourseId, err.data.activeRound, playerName)
        applyResumableUI(info)
        return
      }
      if (resume && err instanceof ApiError && err.kind === 'expired') {
        // B5: If another tab switched auth to a different player (e.g. Bob), immediately sync UI to Bob!
        if (err.player && err.player !== playerName) {
          playerName = err.player
          await open(capturedCourseId, intro, '', err.message)
          return
        }
        applyResumableUI(null, err.message)
        return
      }
      status.textContent = persistWarning ? err.message + ' ' + persistWarning : err.message
    } finally {
      if (version === revision) busy(false)
    }
  }

  function launchResumed(result) {
    start(result.game)
    // B4: Skip background checkpoint sync when resuming straight into a finished scorecard;
    // submitRankedFinish atomically backfills all holes on the server.
    if (result.game.shots.length && result.game.round.stage !== 'finished') {
      syncRankedCheckpoints(result.course, result.game).catch(() => {})
    }
  }

  open.resume = async (saved, isCurrent = () => true) => {
    const result = await executeRankedResume(saved.id, {
      expectedPlayer: saved.player || playerName,
      isCurrent,
    })
    if (!result || !isCurrent()) return false
    launchResumed(result)
    return true
  }

  return open
}

// Start during the last ball flight. The scorecard later observes the same
// request (including failures), so re-rendering cannot submit another score.
export function finishRanked(game, round) {
  if (game._finishAttempt) return game._finishAttempt
  const score = round.players[0].scores.reduce((a, b) => a + b, 0)
  game._finishAttempt = submitRankedFinish(official.get(game.id), game, score)
  return game._finishAttempt
}

export function postScore(wrap, game, round, openBoard) {
  const card = rankedCard(wrap)
  const score = round.players[0].scores.reduce((a, b) => a + b, 0)
  async function submit() {
    card.pending('Checking your score…')
    try {
      const result = await finishRanked(game, round)
      const rows = [{ ...result, id: game.id, strokes: score }]
      if (result.splits) rows.unshift(result.splits.front, result.splits.back)
      card.posted(result.name, rows.map((row) => ({
        ...row, label: formats.get(row.id)?.label || 'Round',
      })), { openBoard })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'expired' && game.player && err.player === game.player) {
        card.pending('This round has expired. Check the leaderboard for your posted scores.')
        return
      }
      const message = err.player && game.player && err.player !== game.player
        ? 'Sign in as ' + game.player + ' to confirm this score.'
        : 'Score unconfirmed. ' + err.message
      card.error(message, () => {
        game._finishAttempt = null
        submit()
      })
    }
  }
  submit()
}

export const topShots = () => api('top-shots')

export function holeStandings(wrap, course, round, ranked) {
  const route = ranked || routeFor(course, round.hole)
  if (!route) return
  const index = ranked ? round.hole : route.index
  const scores = round.players.map((p) => p.scores[round.hole])
  const isRankedCourse = Boolean(ranked && ranked.id !== 'daily')
  const turn = splitBoards(ranked?.id) && index === 8 ? rankedCard(wrap) : null
  const box = document.createElement('section')
  box.className = 'hole-board'
  wrap.append(box)
  async function load() {
    box.textContent = 'Loading hole standings…'
    let posted = false
    if (turn) turn.pending('Checking Front 9…')
    try {
      let data
      if (isRankedCourse) {
        const synced = await syncRankedCheckpoints(course, ranked)
        if (turn) {
          const front = ranked.splits?.front
          if (!front) throw malformedError()
          turn.posted(ranked.player, [{ ...front, label: 'Front 9' }], { preview: api })
          posted = true
        }
        data =
          synced.lastBoard && synced.ackedHoles === index + 1
            ? synced.lastBoard
            : await api(route.id + '/hole?index=' + index)
      } else {
        data = await api(route.id + '/hole?index=' + index)
      }
      const { rows, counts, name } = data
      const heading = document.createElement('strong')
      heading.textContent = 'Hole leaderboard  /  ' + counts.reduce((a, b) => a + b, 0) + ' ranked'
      box.replaceChildren(heading)
      function line(rank, player, score, highlight) {
        const row = document.createElement('div')
        if (highlight) row.className = 'current-score'
        for (const value of [rank ? '#' + rank : '–', player, score]) {
          const cell = document.createElement('span')
          cell.textContent = value
          row.append(cell)
        }
        box.append(row)
      }
      const leaders = rows.slice(0, 3).map((row) => ({ ...row }))
      scores.forEach((score, i) => {
        const mine = ranked && leaders.find((r) => r.name === name && r.score === score)
        if (mine) mine.current = true
        else {
          const rank = 1 + counts.slice(0, score).reduce((a, b) => a + b, 0)
          const label = ranked ? name + ' · This round' : scores.length > 1 ? 'Player ' + (i + 1) : 'You'
          leaders.push({ rank: rows.length ? rank : null, name: label, score, current: true })
        }
      })
      leaders.sort((a, b) => a.score - b.score)
      let separated = false
      for (const row of leaders) {
        if (!separated && rows.length > 3 && row.current && row.score > rows[3].score) {
          const gap = document.createElement('small')
          gap.textContent = '•••'
          box.append(gap)
          separated = true
        }
        line(row.rank, row.name, row.score, row.current)
      }
      if (!ranked) box.append('Comparison only · Play ranked to post')
    } catch {
      if (turn && !posted) {
        turn.error('Front 9 unconfirmed. Retry here or keep playing to sync later.', load)
        box.textContent = ''
        return
      }
      const retry = document.createElement('button')
      retry.textContent = 'Retry'
      retry.onclick = load
      const pending = isRankedCourse && !(ranked.ackedHoles > index)
      box.replaceChildren(pending ? 'Hole score unconfirmed. ' : 'Hole standings unavailable. ', retry)
    }
  }
  load()
}
