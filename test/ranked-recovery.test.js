import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGolfHost } from '../server/host.js'
import worker from '../sites/worker.js'
import { makeD1Shim } from '../scripts/lib/d1-shim.mjs'
import { rankedCourses } from '../src/golf/course.js'
import { newRound } from '../src/golf/round.js'
import {
  saveSolo,
  savedSolo,
  discardSolo,
  hideRanked,
  replayRankedProgress,
  reconcileRankedResume,
  savedRanked,
  saveRanked,
  clearRanked,
  formatHoleProgress,
  extractCompletedHoles,
} from '../src/golf/progress.js'
import {
  ApiError,
  discardRanked,
  syncRankedCheckpoints,
  submitRankedFinish,
  executeRankedResume,
  executeRankedStart,
  executeRankedReplace,
  completeRecovery,
  getPendingRecovery,
  applyPendingRecovery,
  clearPendingRecovery,
  writePlayerToken,
  readPlayerToken,
  resetTokenMemory,
  pruneStaleBoardSave,
} from '../src/golf/rankings.js'

function memoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

const bump = { aim: 0, club: 5, power: 0.001, timing: 0, spin: 'none' }
const altBump = { aim: 0.15, club: 5, power: 0.002, timing: 0, spin: 'none' }

test('Quick Play discard removes only the save shown at confirmation', () => {
  const storage = memoryStorage()
  const course = rankedCourses.get('tideline')
  const round = newRound(course)
  round.winds = [round.wind]
  assert.ok(saveSolo(course, round, storage))
  const original = savedSolo(storage)
  assert.ok(saveSolo(course, { ...round, turn: 1 }, storage))
  assert.equal(discardSolo(original, storage), false)
  assert.equal(saveSolo(course, round, storage), false, 'a stale tab cannot overwrite a replacement')
  const latest = savedSolo(storage)
  assert.equal(latest.round.turn, 1)
  assert.equal(discardSolo(latest, { ...storage, removeItem() { throw new Error('Blocked') } }), false)
  assert.ok(discardSolo(latest, storage))
  assert.equal(saveSolo(course, latest.round, storage), false, 'an open tab cannot undo a discard')
  assert.equal(savedSolo(storage), undefined)
  assert.ok(saveSolo(course, { ...round }, storage), 'a fresh round can still save')
})

test('Ranked discard binds to the displayed ticket and player and tolerates a lost response', async () => {
  resetTokenMemory()
  const storage = memoryStorage()
  writePlayerToken('token-A', storage)
  const winds = Array(9).fill({ heading: 0, mph: 4 })
  const game = { id: 'stock', player: 'Alex', ticket: 'one', winds, shots: [bump] }
  const ack = { id: 'stock', ticket: 'one', name: 'Alex', discarded: true }
  const slot = (player = 'Alex') => savedRanked('stock', { storage, player })
  const discard = (request) => discardRanked(game, { storage, request })
  assert.ok(saveRanked(game, { storage }))
  assert.ok(saveRanked({ ...game, player: 'Sam', ticket: 'other' }, { storage }))
  for (const result of [{}, { ...ack, name: 'Sam' }, { ...ack, ticket: 'other' }, { ...ack, id: 'back' }]) {
    await assert.rejects(discard(async () => result))
    assert.equal(slot().ticket, 'one')
  }
  await assert.rejects(discard(async () => {
    writePlayerToken('token-B', storage)
    return ack
  }))
  assert.equal(slot().ticket, 'one')
  writePlayerToken('token-A', storage)
  await assert.rejects(discard(async () => { throw new ApiError('Offline', { kind: 'network' }) }))
  assert.equal(slot().ticket, 'one')
  assert.ok(hideRanked(game, storage))
  assert.ok(saveRanked({ ...game, shots: [bump, bump] }, { storage, requireExisting: true }))
  assert.equal(savedRanked(null, { storage }).ticket, 'other')
  assert.equal(slot().shots.length, 2, 'hiding a prompt leaves the leaderboard resume intact')
  const expired = (name) => new ApiError('Expired', { status: 409, code: 'expired', data: { name } })
  await assert.rejects(discard(async () => { throw expired('Sam') }))
  assert.equal(slot().ticket, 'one')
  const pending = Promise.withResolvers()
  const resume = executeRankedResume('stock', { storage, expectedPlayer: 'Alex', request: () => pending.promise })
  await discard(async () => { throw expired('Alex') })
  pending.resolve({ id: 'stock', ticket: 'one', name: 'Alex', winds })
  assert.equal(await resume, null, 'a delayed Resume cannot launch the discarded round')
  assert.equal(slot(), null)
  assert.equal(slot('Sam').ticket, 'other')
  assert.ok(saveRanked(game, { storage }))
  await discard(async (path, payload) => {
    assert.equal(path, 'stock/discard')
    assert.deepEqual(payload, { ticket: 'one' })
    clearRanked('stock', { ticket: 'one', storage })
    saveRanked({ ...game, ticket: 'two' }, { storage })
    return ack
  })
  assert.equal(slot().ticket, 'two')
  assert.equal(slot('Sam').ticket, 'other')
  resetTokenMemory()
})

test('progress helpers handle mid-hole resume, back-nine formatting, ticket/player binding, and blocked storage', () => {
  const course = rankedCourses.get('stock')
  const backNine = rankedCourses.get('back')
  const fullCourse = rankedCourses.get('full')
  assert.equal(formatHoleProgress(course, 2), 'Hole 3 of 9')
  assert.equal(formatHoleProgress(backNine, 2), 'Hole 12 (3 of 9)')
  assert.equal(formatHoleProgress(fullCourse, 11), 'Hole 12 of 18')

  const winds = course.holes.map(() => ({ heading: 0.5, mph: 7 }))
  const hole1Shots = Array(12).fill(bump)
  const hole2Partial = [bump, bump]

  const replayed = replayRankedProgress(course, winds, [...hole1Shots, ...hole2Partial])
  assert.ok(replayed)
  assert.equal(replayed.round.hole, 1)
  assert.equal(replayed.round.players[0].scores.length, 1)
  assert.equal(replayed.round.players[0].strokes, 2)
  assert.equal(replayed.holeStart, 12)
  assert.equal(extractCompletedHoles(course, winds, [...hole1Shots, ...hole2Partial]).length, 1)

  // Matching ticket reconciles local mid-hole shots on top of server hole checkpoint
  const serverGame = { id: 'stock', ticket: 't-123', winds, shots: hole1Shots, completedHoles: 1 }
  const localSave = { id: 'stock', ticket: 't-123', player: 'Alice', winds, shots: [...hole1Shots, ...hole2Partial] }
  const resumedLocal = reconcileRankedResume(course, serverGame, localSave)
  assert.equal(resumedLocal.source, 'local')
  assert.equal(resumedLocal.round.hole, 1)
  assert.equal(resumedLocal.round.players[0].strokes, 2)
  assert.equal(resumedLocal.game.shots.length, 14)

  // Mismatched ticket falls back safely to server-verified hole checkpoint
  const resumedServer = reconcileRankedResume(course, serverGame, {
    ...localSave,
    ticket: 'old-ticket',
  })
  assert.equal(resumedServer.source, 'server')
  assert.equal(resumedServer.round.hole, 1)
  assert.equal(resumedServer.round.players[0].strokes, 0)
  assert.equal(resumedServer.game.shots.length, 12)

  // Ticket-bound clear & player isolation (H7)
  const storage = memoryStorage()
  assert.equal(
    saveRanked(
      { id: 'stock', ticket: 't-new', player: 'Alice', winds, shots: hole2Partial, ackedHoles: 0 },
      { storage, now: 1000 },
    ),
    true,
  )
  assert.equal(savedRanked('stock', { storage, now: 2000, player: 'Bob' }), null)
  assert.equal(savedRanked('stock', { storage, now: 2000, player: 'Alice' }).ticket, 't-new')
  // Clearing an older ticket must NOT wipe the newer active ticket
  clearRanked('stock', { storage, ticket: 't-old' })
  assert.equal(savedRanked('stock', { storage, now: 2000 }).ticket, 't-new')
  clearRanked('stock', { storage, ticket: 't-new' })
  assert.equal(savedRanked(null, { storage, now: 2000 }), null)

  // Expiry pruning
  saveRanked({ id: 'stock', ticket: 't-exp', winds, shots: hole2Partial }, { storage, now: 1000 })
  assert.equal(savedRanked('stock', { storage, now: 1000 + 8 * 86400000 }), null)

  // Blocked storage / quota errors / corrupted JSON never throw (H6)
  const blockedStorage = {
    getItem() {
      throw new DOMException('Blocked', 'SecurityError')
    },
    setItem() {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    },
    removeItem() {
      throw new DOMException('Blocked', 'SecurityError')
    },
  }
  assert.equal(savedRanked('stock', { storage: blockedStorage }), null)
  assert.equal(saveRanked({ id: 'stock', ticket: 't-1', winds, shots: hole2Partial }, { storage: blockedStorage }), false)
  assert.doesNotThrow(() => clearRanked('stock', { storage: blockedStorage }))

  const corruptStorage = memoryStorage()
  corruptStorage.setItem('astralinks.ranked.v1', '{bad json')
  assert.equal(savedRanked(null, { storage: corruptStorage }), null)
})

async function runBackendContract(label, createClient) {
  test(label + ': discard retires one active ranked ticket and preserves scores and Daily', async (t) => {
    const api = await createClient(t)
    const { token, name } = await api('players', { name: 'DiscardUser' }, '', 201)
    const other = await api('players', { name: 'OtherPlayer' }, '', 201)
    const { date } = await api('daily', undefined, token)
    const daily = await api('daily/start', { date }, token)
    await api('daily/discard', { ticket: daily.ticket }, token, 404)
    assert.equal((await api('daily/start', { date }, token)).ticket, daily.ticket)
    const first = await api('stock/start', {}, token)
    const finish = { ticket: first.ticket, shots: Array(108).fill(bump), score: 108 }
    await api('stock/finish', finish, token)
    await api('stock/discard', { ticket: first.ticket }, token, 409)
    assert.equal((await api('stock/finish', finish, token)).score, 108)

    const { ticket } = await api('stock/start', {}, token)
    const another = await api('back/start', {}, token)
    const hole = { ticket, index: 0, shots: Array(12).fill(bump) }
    await api('stock/hole', hole, token)
    await api('stock/discard', { ticket }, '', 401)
    await api('stock/discard', {}, token, 400)
    await api('stock/discard', { ticket }, other.token, 409)
    await api('stock/discard', { ticket: first.ticket }, token, 409)
    assert.equal((await api('stock', undefined, token)).activeRound.ticket, ticket)
    assert.deepEqual(await api('stock/discard', { ticket }, token), { id: 'stock', ticket, name, discarded: true })
    const after = await api('stock', undefined, token)
    assert.equal(after.activeRound, null)
    assert.equal(after.personal.score, 108)
    assert.equal((await api('stock/hole?index=0', undefined, token)).personal.score, 12)
    assert.equal((await api('back', undefined, token)).activeRound.ticket, another.ticket)
    await api('stock/start', { resume: true }, token, 409)
    await api('stock/hole', hole, token, 409)
    await api('stock/finish', { ...finish, ticket }, token, 409)
    const retry = await api('stock/discard', { ticket }, token, 409)
    assert.equal(retry.code, 'expired')
    assert.equal(retry.name, name)
    const next = await api('stock/start', {}, token)
    assert.notEqual(next.ticket, ticket)
    await api('stock/discard', { ticket }, token, 409)
    assert.equal((await api('stock', undefined, token)).activeRound.ticket, next.ticket)
  })

  test(label + ': enforces checkpoints, replacement protection, finish consistency, and concurrency', async (t) => {
    const api = await createClient(t)
    const { token } = await api('players', { name: 'ContractUser' }, '', 201)
    assert.equal((await api('stock', undefined, token)).activeRound, null)

    // 1. Start active round
    const first = await api('stock/start', {}, token)
    assert.ok(first.ticket)

    // 2. B3: Server-enforced active-round replacement protection
    const blockedStart = await api('stock/start', {}, token, 409)
    assert.equal(blockedStart.code, 'active_round')
    assert.deepEqual(blockedStart.activeRound, { completedHoles: 0, holes: 9, ticket: first.ticket })

    const wrongDiscard = await api('stock/start', { discardTicket: 'wrong-ticket' }, token, 409)
    assert.equal(wrongDiscard.code, 'active_round')

    // Explicit matching discardTicket atomically replaces the active round
    const started = await api('stock/start', { discardTicket: first.ticket }, token)
    assert.notEqual(started.ticket, first.ticket)
    // Discarded ticket is permanently rejected
    await api('stock/hole', { ticket: first.ticket, index: 0, shots: Array(12).fill(bump) }, token, 409)

    // 3. H1: Out-of-order hole checkpoint rejected before hole 0
    const outOfOrder = await api('stock/hole', { ticket: started.ticket, index: 1, shots: Array(12).fill(bump) }, token, 409)
    assert.equal(outOfOrder.code, 'out_of_order')

    // 4. Accept hole 0 checkpoint and verify idempotent identical retry vs conflicting retry (B1)
    const hole0Shots = Array(12).fill(bump)
    const hole0Res = await api('stock/hole', { ticket: started.ticket, index: 0, shots: hole0Shots }, token)
    assert.deepEqual(hole0Res.checkpoint, { index: 0, completedHoles: 1, holes: 9, acknowledged: true })

    // Identical retry succeeds idempotently
    const hole0Retry = await api('stock/hole', { ticket: started.ticket, index: 0, shots: hole0Shots }, token)
    assert.equal(hole0Retry.checkpoint.completedHoles, 1)

    // Conflicting shots for already-accepted hole 0 rejected with 409
    const conflictingHole0 = await api(
      'stock/hole',
      { ticket: started.ticket, index: 0, shots: Array(12).fill(altBump) },
      token,
      409,
    )
    assert.equal(conflictingHole0.code, 'conflict')

    // 5. Board GET & resume reflect verified checkpoint + ticket
    const board = await api('stock', undefined, token)
    assert.deepEqual(board.activeRound, { completedHoles: 1, holes: 9, ticket: started.ticket })

    const resumed = await api('stock/start', { resume: true }, token)
    assert.equal(resumed.ticket, started.ticket)
    assert.deepEqual(resumed.winds, started.winds)
    assert.equal(resumed.completedHoles, 1)
    assert.equal(resumed.shots.length, 12)

    // 6. B1: /finish contradicting accepted hole 0 history is rejected with 409
    const tamperedShots = [...Array(12).fill(altBump), ...Array(8 * 12).fill(bump)]
    const badFinish = await api(
      'stock/finish',
      { ticket: resumed.ticket, shots: tamperedShots, score: 108 },
      token,
      409,
    )
    assert.equal(badFinish.code, 'conflict')
    // Active round still intact after rejected finish
    assert.equal((await api('stock', undefined, token)).activeRound.ticket, started.ticket)

    // 7. H2 & B4: Concurrent identical /finish -> idempotent/serialized, single board row,
    // AND atomically populates all remaining uncheckpointed individual-hole leaderboards (holes 1..8)!
    const validShots = [...resumed.shots, ...Array(8 * 12).fill(bump)]
    const [f1, f2] = await Promise.all([
      api('stock/finish', { ticket: resumed.ticket, shots: validShots, score: 108 }, token, [200, 409]),
      api('stock/finish', { ticket: resumed.ticket, shots: validShots, score: 108 }, token, [200, 409]),
    ])
    const winners = [f1, f2].filter((r) => r.score === 108)
    assert.ok(winners.length >= 1, 'at least one concurrent finish must succeed')
    assert.equal((await api('stock', undefined, token)).rows.length, 1)
    for (let h = 0; h < 9; h++) {
      const hb = await api('stock/hole?index=' + h, undefined, token)
      assert.equal(hb.personal?.score, 12, 'finish must backfill hole leaderboard ' + h)
    }
    // Post-finish /finish with conflicting shots is rejected with 409
    await api('stock/finish', { ticket: resumed.ticket, shots: tamperedShots, score: 108 }, token, 409)

    // 8. Post-finish invariants: activeRound === null, resume returns 409 expired,
    // matching hole replay is idempotent 200, conflicting hole is rejected 409 finished
    assert.equal((await api('stock', undefined, token)).activeRound, null)
    const expiredResume = await api('stock/start', { resume: true }, token, 409)
    assert.equal(expiredResume.code, 'expired')

    await api('stock/hole', { ticket: resumed.ticket, index: 0, shots: hole0Shots }, token, 200)
    const postConflict = await api(
      'stock/hole',
      { ticket: resumed.ticket, index: 0, shots: Array(12).fill(altBump) },
      token,
      409,
    )
    assert.equal(postConflict.code, 'finished')
  })
}

runBackendContract('Node SQLite rankings server', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rank-contract-node-'))
  const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
  const url = await host.listen()
  t.after(async () => {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  return async (path, body, token = '', status = 200) => {
    const res = await fetch(url + '/api/rankings/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    })
    assert.ok([status].flat().includes(res.status), path + ' returned ' + res.status)
    return res.json()
  }
})

runBackendContract('Cloudflare Sites Worker D1', async (t) => {
  const conn = new DatabaseSync(':memory:')
  t.after(() => conn.close())
  conn.exec(readFileSync(new URL('../drizzle/0000_clubhouse.sql', import.meta.url), 'utf8'))
  conn.exec(readFileSync(new URL('../drizzle/0001_hole_rankings.sql', import.meta.url), 'utf8'))
  const db = makeD1Shim(conn)
  return async (path, body, token = '', status = 200) => {
    const res = await worker.fetch(
      new Request('https://example.org/api/rankings/' + path, {
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      }),
      { DB: db },
    )
    assert.ok([status].flat().includes(res.status), path + ' returned ' + res.status)
    return res.json()
  }
})

test('Cloudflare Sites Worker D1 rejects stale revision races without partial hole writes (H2)', async (t) => {
  const conn = new DatabaseSync(':memory:')
  t.after(() => conn.close())
  conn.exec(readFileSync(new URL('../drizzle/0000_clubhouse.sql', import.meta.url), 'utf8'))
  conn.exec(readFileSync(new URL('../drizzle/0001_hole_rankings.sql', import.meta.url), 'utf8'))
  const baseDb = makeD1Shim(conn)
  let injectRace = false
  const racingDb = {
    prepare: (sql) => baseDb.prepare(sql),
    batch(list) {
      if (injectRace) {
        injectRace = false
        // Simulate a concurrent request bumping rounds.revision right before commit
        conn.prepare('UPDATE rounds SET revision = revision + 1').run()
      }
      return baseDb.batch(list)
    },
  }
  async function api(path, body, token = '', status = 200) {
    const res = await worker.fetch(
      new Request('https://example.org/api/rankings/' + path, {
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      }),
      { DB: racingDb },
    )
    assert.equal(res.status, status, path + ' returned ' + res.status)
    return res.json()
  }
  const { token } = await api('players', { name: 'RaceGuard' }, '', 201)
  const { ticket } = await api('stock/start', {}, token)

  // Inject a competing revision bump right before the hole batch commits
  injectRace = true
  const raced = await api('stock/hole', { ticket, index: 0, shots: Array(12).fill(bump) }, token, 409)
  assert.equal(raced.code, 'conflict')
  // Zero partial writes on the hole leaderboard!
  const holeBoard = await api('stock/hole?index=0', undefined, token)
  assert.equal(holeBoard.rows.length, 0)
  assert.equal(holeBoard.personal, undefined)
})

test('Cloudflare Sites Worker D1 enforces H9 auth-on-insert, duplicate-ack ticket guard, and B1 legacy finished rejection', async (t) => {
  const conn = new DatabaseSync(':memory:')
  t.after(() => conn.close())
  conn.exec(readFileSync(new URL('../drizzle/0000_clubhouse.sql', import.meta.url), 'utf8'))
  conn.exec(readFileSync(new URL('../drizzle/0001_hole_rankings.sql', import.meta.url), 'utf8'))
  const baseDb = makeD1Shim(conn)
  let rotateBeforeInsert = false
  let replaceBeforeDupBatch = false
  const racingDb = {
    prepare(sqlText) {
      const prepared = baseDb.prepare(sqlText)
      return {
        bind(...args) {
          const bound = prepared.bind(...args)
          return {
            first() {
              if (rotateBeforeInsert && sqlText.includes('INSERT INTO rounds')) {
                rotateBeforeInsert = false
                conn.prepare("UPDATE players SET token = 'rotated-token-hash'").run()
              }
              return bound.first()
            },
            run: () => bound.run(),
            all: () => bound.all(),
          }
        },
      }
    },
    batch(list) {
      if (replaceBeforeDupBatch) {
        replaceBeforeDupBatch = false
        conn.prepare("UPDATE rounds SET revision = 'new-rev', game = json_set(game, '$.ticket', 'replacement-ticket')").run()
      }
      return baseDb.batch(list)
    },
  }
  async function api(path, body, token = '', status = 200) {
    const res = await worker.fetch(
      new Request('https://example.org/api/rankings/' + path, {
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      }),
      { DB: racingDb },
    )
    assert.equal(res.status, status, path + ' returned ' + res.status)
    return res.json()
  }

  // H9 #1: Token rotation immediately before initial INSERT rejects with 401 and inserts 0 rows
  const p1 = await api('players', { name: 'AuthRace' }, '', 201)
  rotateBeforeInsert = true
  const authFailed = await api('stock/start', {}, p1.token, 401)
  assert.equal(authFailed.code, 'auth')
  assert.equal(conn.prepare('SELECT count(*) AS n FROM rounds').get().n, 0)

  // H9 #2: Ticket replaced immediately before duplicate active-round checkpoint batch -> 409
  const p2 = await api('players', { name: 'DupRace' }, '', 201)
  const started = await api('stock/start', {}, p2.token)
  await api('stock/hole', { ticket: started.ticket, index: 0, shots: Array(12).fill(bump) }, p2.token)
  replaceBeforeDupBatch = true
  const dupRaced = await api('stock/hole', { ticket: started.ticket, index: 0, shots: Array(12).fill(bump) }, p2.token, 409)
  assert.equal(dupRaced.code, 'conflict')

  // B1: Synthetic legacy finished row lacking holeShots & finalScore rejects conflicting finish with 409
  const p3 = await api('players', { name: 'LegacyFin' }, '', 201)
  const legacyStart = await api('stock/start', {}, p3.token)
  const legacyGame = { id: 'stock', ticket: legacyStart.ticket, winds: legacyStart.winds, done: true }
  conn
    .prepare("UPDATE rounds SET score = 99, game = ? WHERE board = 'stock' AND json_extract(game, '$.ticket') = ?")
    .run(JSON.stringify(legacyGame), legacyStart.ticket)
  const legacyRetry = await api(
    'stock/finish',
    { ticket: legacyStart.ticket, shots: Array(9 * 12).fill(bump), score: 108 },
    p3.token,
    409,
  )
  assert.equal(legacyRetry.code, 'finished')
})

test('client checkpoint queue (B4), stale-save guards (B5), malformed 200 handling (H8), and storage-blocked tokens (H11)', async (t) => {
  const course = rankedCourses.get('stock')
  const conn = new DatabaseSync(':memory:')
  t.after(() => conn.close())
  conn.exec(readFileSync(new URL('../drizzle/0000_clubhouse.sql', import.meta.url), 'utf8'))
  conn.exec(readFileSync(new URL('../drizzle/0001_hole_rankings.sql', import.meta.url), 'utf8'))
  const db = makeD1Shim(conn)
  const storage = memoryStorage()
  let token = ''
  const postedIndices = []
  let failOnceOnHole = -1

  async function workerRequest(path, body) {
    if (path === 'stock/hole' && body?.index === failOnceOnHole) {
      failOnceOnHole = -1
      throw new ApiError('Temporary 503', { kind: 'server', status: 503 })
    }
    if (path === 'stock/hole' && body) postedIndices.push(body.index)
    const res = await worker.fetch(
      new Request('https://example.org/api/rankings/' + path, {
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {}),
        },
      }),
      { DB: db },
    )
    const data = await res.json()
    if (!res.ok) {
      throw new ApiError(data.error || 'Error', {
        kind: res.status === 409 && (data.code === 'expired' || data.code === 'finished') ? 'expired' : 'server',
        status: res.status,
        code: data.code,
        data,
      })
    }
    return data
  }

  token = (await workerRequest('players', { name: 'QueueTester' })).token
  const started = await workerRequest('stock/start', {})
  const game = { ...started, player: 'QueueTester', shots: [], ackedHoles: 0 }

  // B4: Initial call with 0 completed holes must NOT permanently lock `_syncing`
  await syncRankedCheckpoints(course, game, { request: workerRequest, storage })
  assert.equal(game._syncing, null)

  // B4: Complete all 9 consecutive holes with a transient 503 on hole 2, then retry & finish
  failOnceOnHole = 2
  for (let h = 0; h < 9; h++) {
    game.shots.push(...Array(12).fill(bump))
    saveRanked(game, { storage })
    try {
      await syncRankedCheckpoints(course, game, { request: workerRequest, storage })
    } catch (err) {
      assert.equal(h, 2)
      assert.equal(err.status, 503)
      // Queue unlocked cleanly after failure; immediate retry drains hole 2!
      assert.equal(game._syncing, null)
      await syncRankedCheckpoints(course, game, { request: workerRequest, storage })
    }
  }
  // The last stroke sends the full transcript, never two racing requests.
  assert.deepEqual(postedIndices, [0, 1, 2, 3, 4, 5, 6, 7])
  assert.equal(game.ackedHoles, 8)
  const resumedCheck = await workerRequest('stock/start', { resume: true })
  assert.equal(resumedCheck.completedHoles, 8)

  // H8: Malformed HTTP 200 `{}` AND inconsistent finish (wrong player / impossible score 999)
  // must NOT clear local save
  await assert.rejects(
    () => submitRankedFinish(course, game, 108, { request: async () => ({}), storage }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  await assert.rejects(
    () =>
      submitRankedFinish(course, game, 108, {
        request: async () => ({ name: 'SomeoneElse', rank: 1, score: 999 }),
        storage,
      }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  await assert.rejects(
    () =>
      submitRankedFinish(course, game, 108, {
        request: async () => ({ name: 'QueueTester', rank: 1, score: 999 }),
        storage,
      }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  assert.equal(savedRanked('stock', { storage })?.ticket, game.ticket)

  // The worker has already posted the total, but the response gets lost.
  await workerRequest('stock/finish', { ticket: game.ticket, shots: game.shots, score: 108 })
  const beforeReload = savedRanked('stock', { storage })
  assert.equal(beforeReload.stage, 'finished')
  const board = await workerRequest('stock')
  assert.equal(board.activeRound, null)
  assert.equal(pruneStaleBoardSave('stock', board, beforeReload, { storage }), false)
  const restored = await executeRankedResume('stock', {
    storage, expectedPlayer: game.player, request: () => assert.fail('must confirm via /finish'),
  })
  assert.equal(restored.game.round.stage, 'finished')
  assert.equal(restored.game.ticket, game.ticket)
  const finishRes = await submitRankedFinish(course, restored.game, 108, { request: workerRequest, storage })
  assert.equal(finishRes.score, 108)
  assert.equal(savedRanked('stock', { storage }), null)

  // B4 Review 3: Restored completed 9-hole round finishes & clears save -> delayed checkpoint
  // resolving afterward MUST NOT resurrect the cleared finished save!
  const startedFinRace = await workerRequest('stock/start', {})
  const finRaceGame = {
    ...startedFinRace,
    player: 'QueueTester',
    shots: Array(8 * 12).fill(bump),
    ackedHoles: 0,
  }
  saveRanked(finRaceGame, { storage })
  let releaseDelayedHole
  const delayedCheckpoint = syncRankedCheckpoints(course, finRaceGame, {
    storage,
    request: () =>
      new Promise((resolve) => {
        releaseDelayedHole = () =>
          resolve({
            rows: [],
            counts: Array(13).fill(0),
            checkpoint: { index: 0, completedHoles: 9, holes: 9, acknowledged: true },
          })
      }),
  })
  // Simulate finish succeeding while the delayed checkpoint is in flight
  finRaceGame.shots.push(...Array(12).fill(bump))
  const directFinish = await workerRequest('stock/finish', {
    ticket: finRaceGame.ticket,
    shots: finRaceGame.shots,
    score: 108,
  })
  assert.equal(directFinish.score, 108)
  finRaceGame._finished = true
  clearRanked('stock', { ticket: finRaceGame.ticket, storage })
  assert.equal(savedRanked('stock', { storage }), null)
  releaseDelayedHole()
  await delayedCheckpoint
  assert.equal(savedRanked('stock', { storage }), null, 'late checkpoint must never resurrect cleared finished save')

  // B4: In-flight hole completion drains newly completed holes before resolving
  const started2 = await workerRequest('stock/start', {})
  const game2 = { ...started2, player: 'QueueTester', shots: Array(12).fill(bump), ackedHoles: 0 }
  saveRanked(game2, { storage })
  let releaseHole0
  const hole0Gate = new Promise((r) => {
    releaseHole0 = r
  })
  const gatedRequest = async (path, body) => {
    if (path === 'stock/hole' && body?.index === 0) await hole0Gate
    return workerRequest(path, body)
  }
  const drainPromise = syncRankedCheckpoints(course, game2, { request: gatedRequest, storage })
  // Complete hole 1 while hole 0 is still in flight
  game2.shots.push(...Array(12).fill(bump))
  releaseHole0()
  await drainPromise
  assert.equal(game2.ackedHoles, 2)

  // H8: Malformed `{}` AND out-of-bounds checkpoint (`completedHoles: 99` on 9-hole course)
  // must reject without advancing `ackedHoles`
  game2.shots.push(...Array(12).fill(bump))
  await assert.rejects(
    () => syncRankedCheckpoints(course, game2, { request: async () => ({}), storage }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  await assert.rejects(
    () =>
      syncRankedCheckpoints(course, game2, {
        request: async () => ({
          rows: [],
          counts: Array(13).fill(0),
          checkpoint: { index: 2, completedHoles: 99, holes: 9, acknowledged: true },
        }),
        storage,
      }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  assert.equal(game2.ackedHoles, 2)

  // B5 Sequence 1: Stale checkpoint A resolving AFTER explicit replacement B is saved must NEVER overwrite B
  const gameA = {
    id: 'stock',
    ticket: 'ticket-A',
    player: 'QueueTester',
    winds: started2.winds,
    shots: Array(12).fill(bump),
    ackedHoles: 0,
  }
  const gameB = {
    id: 'stock',
    ticket: 'ticket-B',
    player: 'QueueTester',
    winds: started2.winds,
    shots: [bump, bump],
    ackedHoles: 0,
  }
  clearRanked('stock', { storage })
  saveRanked(gameA, { storage })
  let resolveCheckpointA
  const syncA = syncRankedCheckpoints(course, gameA, {
    storage,
    request: () => new Promise((r) => { resolveCheckpointA = r }),
  })
  clearRanked('stock', { ticket: 'ticket-A', storage })
  saveRanked(gameB, { storage })
  resolveCheckpointA({
    rows: [],
    counts: Array(13).fill(0),
    checkpoint: { index: 0, completedHoles: 1, holes: 9, acknowledged: true },
  })
  await syncA
  assert.equal(savedRanked('stock', { storage })?.ticket, 'ticket-B')

  // B5 Review 3 exact sequence: Delayed SUCCESSFUL resume for A after replacement B is saved
  // MUST NOT launch A, and a subsequent shot save in obsolete A MUST NOT overwrite B!
  clearRanked('stock', { storage })
  saveRanked(gameA, { storage })
  let resolveResumeA
  const delayedResumeA = executeRankedResume('stock', {
    storage,
    expectedPlayer: 'QueueTester',
    request: () => new Promise((r) => { resolveResumeA = r }),
  })
  clearRanked('stock', { ticket: 'ticket-A', storage })
  saveRanked(gameB, { storage })
  resolveResumeA({
    id: 'stock',
    ticket: 'ticket-A',
    winds: started2.winds,
    completedHoles: 1,
    shots: Array(12).fill(bump),
  })
  const resumedObsolete = await delayedResumeA
  assert.equal(resumedObsolete, null, 'stale successful resume A must abort when B replaced it in storage')
  assert.equal(saveRanked({ ...gameA, shots: [...gameA.shots, bump] }, { storage }), false)
  assert.equal(savedRanked('stock', { storage })?.ticket, 'ticket-B')
  assert.equal(savedRanked('stock', { storage })?.shots.length, 2)

  // B5 Monotonicity: older same-ticket save with fewer shots cannot regress newer 4-shot save
  saveRanked({ ...gameB, shots: [bump, bump, bump, bump] }, { storage })
  saveRanked({ ...gameB, shots: [bump] }, { storage })
  assert.equal(savedRanked('stock', { storage })?.shots.length, 4)

  // B5 Sequence 2 & 3: Stale expiration for A preserves B; unknown expectedPlayer NEVER deletes player-owned save
  let rejectResumeA
  clearRanked('stock', { storage })
  saveRanked(gameA, { storage })
  const resumeA = executeRankedResume('stock', {
    storage,
    expectedPlayer: 'QueueTester',
    request: () => new Promise((_, rej) => { rejectResumeA = rej }),
  })
  clearRanked('stock', { ticket: 'ticket-A', storage })
  saveRanked(gameB, { storage })
  rejectResumeA(new ApiError('Expired', { kind: 'expired', status: 409, code: 'expired' }))
  await assert.rejects(() => resumeA, (err) => err.kind === 'expired')
  assert.equal(savedRanked('stock', { storage })?.ticket, 'ticket-B')

  // Unknown authenticated identity (expectedPlayer: null) must NOT delete QueueTester's local save on 409 expired
  await assert.rejects(
    () =>
      executeRankedResume('stock', {
        storage,
        expectedPlayer: null,
        request: async () => {
          throw new ApiError('Expired', { kind: 'expired', status: 409, code: 'expired' })
        },
      }),
    (err) => err.kind === 'expired',
  )
  assert.equal(savedRanked('stock', { storage })?.ticket, 'ticket-B')

  // H8: Resume returning `{}` OR mismatched course `back` + `completedHoles: 42` with no shots preserves B
  await assert.rejects(
    () => executeRankedResume('stock', { storage, request: async () => ({}) }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  await assert.rejects(
    () =>
      executeRankedResume('stock', {
        storage,
        request: async () => ({
          id: 'back',
          ticket: 'ticket-B',
          winds: started2.winds,
          completedHoles: 42,
          shots: [],
        }),
      }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  assert.equal(savedRanked('stock', { storage })?.ticket, 'ticket-B')

  // H8: Leaderboard with `activeRound: false` (not strict `null`) MUST NOT prune local save B
  const preB = savedRanked('stock', { storage })
  assert.equal(pruneStaleBoardSave('stock', { name: 'QueueTester', activeRound: false }, preB, { storage }), false)
  assert.equal(pruneStaleBoardSave('stock', { name: 'QueueTester' }, preB, { storage }), false)
  assert.equal(savedRanked('stock', { storage })?.ticket, 'ticket-B')
  assert.equal(pruneStaleBoardSave('stock', { name: 'QueueTester', activeRound: null }, preB, { storage }), true)
  assert.equal(savedRanked('stock', { storage }), null)

  // H11 Review 3: Quota-exhausted storage that RETURNS stale token A on getItem while THROWING on setItem
  // must keep the replacement credential B active in memory (taking precedence over stale A)!
  resetTokenMemory()
  const staleTokenA = 'a'.repeat(64)
  const freshTokenB = 'b'.repeat(64)
  const quotaStorage = {
    getItem: () => staleTokenA,
    setItem: () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    },
    removeItem: () => {},
  }
  assert.equal(readPlayerToken(quotaStorage), staleTokenA)
  assert.equal(writePlayerToken(freshTokenB, quotaStorage), false)
  assert.equal(readPlayerToken(quotaStorage), freshTokenB, 'in-memory replacement B must override stale readable A')
  resetTokenMemory()

  // B5 Review 4 #1: Delay resume A -> explicitly replace A with B (0 shots!) -> release A BEFORE B's first shot
  // -> obsolete A MUST abort launch, A shot write MUST fail, B saves 2 shots & resumes cleanly!
  const slotStorage = memoryStorage()
  writePlayerToken(staleTokenA, slotStorage)
  const roundA = {
    id: 'stock',
    ticket: 'ticket-A-rev4',
    player: 'QueueTester',
    winds: started2.winds,
    shots: Array(12).fill(bump),
    ackedHoles: 0,
  }
  saveRanked(roundA, { storage: slotStorage })
  let releaseResumeA4
  const delayedResumeA4 = executeRankedResume('stock', {
    storage: slotStorage,
    expectedPlayer: 'QueueTester',
    request: () => new Promise((r) => { releaseResumeA4 = r }),
  })
  // Explicit replacement claims slot for B IMMEDIATELY at 0 shots (no empty gap!)
  const roundB = await executeRankedReplace('stock', 'ticket-A-rev4', {
    storage: slotStorage,
    playerName: 'QueueTester',
    request: async () => ({ id: 'stock', ticket: 'ticket-B-rev4', winds: started2.winds }),
  })
  assert.equal(roundB.ticket, 'ticket-B-rev4')
  assert.equal(savedRanked('stock', { storage: slotStorage }), null, '0-shot claim stays hidden from lobby resume button')
  // Now release stale resume A BEFORE B takes its first shot
  releaseResumeA4({
    id: 'stock',
    ticket: 'ticket-A-rev4',
    winds: started2.winds,
    completedHoles: 1,
    shots: Array(12).fill(bump),
  })
  assert.equal(await delayedResumeA4, null, 'stale resume A must NOT launch after 0-shot replacement B claimed slot')
  assert.equal(saveRanked({ ...roundA, shots: [...roundA.shots, bump] }, { storage: slotStorage }), false)
  // Now B takes 2 shots and saves cleanly!
  roundB.shots.push(bump, bump)
  assert.equal(saveRanked(roundB, { storage: slotStorage }), true)
  assert.equal(savedRanked('stock', { storage: slotStorage })?.ticket, 'ticket-B-rev4')
  assert.equal(savedRanked('stock', { storage: slotStorage })?.shots.length, 2)

  // B5 Review 4 #2: Another tab rotates stored token from A to B while resume A is pending and expires
  // -> must NOT delete player A's local save!
  clearRanked('stock', { storage: slotStorage })
  writePlayerToken(staleTokenA, slotStorage)
  saveRanked(roundA, { storage: slotStorage })
  let rejectCrossTab
  const crossTabResume = executeRankedResume('stock', {
    storage: slotStorage,
    expectedPlayer: 'QueueTester',
    request: () => new Promise((_, rej) => { rejectCrossTab = rej }),
  })
  // Simulate another tab switching stored credential to player B
  slotStorage.setItem('astralinks.player', freshTokenB)
  rejectCrossTab(new ApiError('Expired', { kind: 'expired', status: 409, code: 'expired' }))
  await assert.rejects(() => crossTabResume, (err) => err.kind === 'expired')
  assert.equal(savedRanked('stock', { storage: slotStorage })?.ticket, 'ticket-A-rev4')

  // H8 Review 4 #1: Replacement returning the discarded ticket is rejected without clearing existing save
  await assert.rejects(
    () =>
      executeRankedReplace('stock', 'ticket-A-rev4', {
        storage: slotStorage,
        playerName: 'QueueTester',
        request: async () => ({ id: 'stock', ticket: 'ticket-A-rev4', winds: started2.winds }),
      }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  assert.equal(savedRanked('stock', { storage: slotStorage })?.ticket, 'ticket-A-rev4')

  // H8 Review 4 #2: Checkpoint naming another player OR claiming 9 completed holes when only 1 hole was played
  // is rejected without persisting 9 acknowledgements!
  const oneHoleGame = { ...roundA, ackedHoles: 0 }
  await assert.rejects(
    () =>
      syncRankedCheckpoints(course, oneHoleGame, {
        storage: slotStorage,
        request: async () => ({
          rows: [],
          counts: Array(13).fill(0),
          name: 'OtherPlayer',
          checkpoint: { index: 0, completedHoles: 1, holes: 9, acknowledged: true },
        }),
      }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  await assert.rejects(
    () =>
      syncRankedCheckpoints(course, oneHoleGame, {
        storage: slotStorage,
        request: async () => ({
          rows: [],
          counts: Array(13).fill(0),
          name: 'QueueTester',
          checkpoint: { index: 0, completedHoles: 9, holes: 9, acknowledged: true },
        }),
      }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  assert.equal(oneHoleGame.ackedHoles, 0)

  // H11 Review 4: Delayed recovery response after dialog closes STILL retains the rotated credential
  // (only skips if a genuinely newer auth already rotated preToken!)
  resetTokenMemory()
  const recStorage = memoryStorage()
  writePlayerToken(staleTokenA, recStorage)
  const rotatedTokenC = 'c'.repeat(64)
  let resolveRecovery
  const pendingRecovery = completeRecovery('deadbeef', {
    storage: recStorage,
    preToken: readPlayerToken(recStorage),
    request: () => new Promise((r) => { resolveRecovery = r }),
  })
  // Dialog closes here (no new auth happened) -> token must STILL be saved when server responds!
  resolveRecovery({ name: 'QueueTester', token: rotatedTokenC })
  const recOutcome = await pendingRecovery
  assert.equal(recOutcome.applied, true)
  assert.equal(recOutcome.persisted, true)
  assert.equal(readPlayerToken(recStorage), rotatedTokenC)

  // Conversely, if a genuinely newer auth already rotated the token while an older recovery was in flight,
  // the older recovery does NOT clobber the newer token AND retains the rotated token in pendingRecoveredAuth
  // so applying it later makes the recovered account active and accepted (200) by the Worker! (H11 Review 5)
  const newerTokenD = 'd'.repeat(64)
  const backupRes = await workerRequest('backup', {})
  assert.ok(backupRes.code)
  let releaseWorkerRecovery
  const workerRecPromise = completeRecovery(backupRes.code, {
    storage: recStorage,
    preToken: readPlayerToken(recStorage),
    request: async (path, body) => {
      const res = await workerRequest(path, body)
      await new Promise((r) => { releaseWorkerRecovery = r })
      return res
    },
  })
  // Wait for Worker recovery to consume code & rotate server token, then simulate concurrent auth switching to D
  await new Promise((r) => setTimeout(r, 15))
  writePlayerToken(newerTokenD, recStorage)
  releaseWorkerRecovery()
  const conflictOutcome = await workerRecPromise
  assert.equal(conflictOutcome.applied, false)
  assert.equal(conflictOutcome.conflict, true)
  assert.equal(conflictOutcome.pending, true)
  assert.equal(readPlayerToken(recStorage), newerTokenD, 'concurrent credential D must NOT be clobbered')
  assert.equal(getPendingRecovery()?.name, 'QueueTester', 'rotated recovery must remain retained')
  // Applying pending recovery activates the rotated token and Worker accepts it (200)!
  const switched = applyPendingRecovery(recStorage)
  assert.equal(switched?.name, 'QueueTester')
  assert.equal(getPendingRecovery(), null)
  token = readPlayerToken(recStorage)
  const authedBoard = await workerRequest('stock')
  assert.equal(authedBoard.name, 'QueueTester')

  // B5 Review 5 Race A: Delayed initial start (slot was empty at request start) MUST abort
  // without overwriting a newer replacement B's 2-shot save!
  const raceAStorage = memoryStorage()
  let releaseInitialStart
  const delayedInitialStart = executeRankedStart('stock', {
    storage: raceAStorage,
    playerName: 'QueueTester',
    request: () => new Promise((r) => { releaseInitialStart = r }),
  })
  // Meanwhile replacement B claims slot and saves 2 shots
  const replacementB = {
    id: 'stock',
    ticket: 'ticket-B-raceA',
    player: 'QueueTester',
    winds: started2.winds,
    shots: [bump, bump],
    ackedHoles: 0,
  }
  assert.equal(saveRanked(replacementB, { storage: raceAStorage }), true)
  releaseInitialStart({ id: 'stock', ticket: 'ticket-stale-initial', winds: started2.winds })
  assert.equal(await delayedInitialStart, null, 'delayed initial start must abort when slot is now occupied by B')
  assert.equal(savedRanked('stock', { storage: raceAStorage })?.ticket, 'ticket-B-raceA')
  assert.equal(savedRanked('stock', { storage: raceAStorage })?.shots.length, 2)

  // B5 Review 5 Race B: Another tab switches stored credentials from Alice to Bob BEFORE Resume;
  // server returns 409 expired for Bob (`name: 'TesterBob'`) -> Alice's 2-shot save MUST NOT be deleted!
  const bobAuth = await workerRequest('players', { name: 'TesterBob' })
  const raceBStorage = memoryStorage()
  const aliceSave = {
    id: 'stock',
    ticket: 'ticket-alice-2shots',
    player: 'TesterAlice',
    winds: started2.winds,
    shots: [bump, bump],
    ackedHoles: 0,
  }
  saveRanked(aliceSave, { storage: raceBStorage })
  // Switch stored token to Bob BEFORE Resume runs
  writePlayerToken(bobAuth.token, raceBStorage)
  token = bobAuth.token
  await assert.rejects(
    () =>
      executeRankedResume('stock', {
        storage: raceBStorage,
        expectedPlayer: 'TesterAlice',
        request: workerRequest,
      }),
    (err) => err instanceof ApiError && err.kind === 'expired' && err.player === 'TesterBob',
  )
  assert.equal(savedRanked('stock', { storage: raceBStorage })?.ticket, 'ticket-alice-2shots')
  assert.equal(savedRanked('stock', { storage: raceBStorage })?.shots.length, 2)

  // H8 Review 5: Replacement returning a different ticket that ALREADY has 1 completed hole & 12 valid shots
  // MUST be rejected without clearing/overwriting the existing 2-shot save!
  await assert.rejects(
    () =>
      executeRankedReplace('stock', 'ticket-alice-2shots', {
        storage: raceBStorage,
        playerName: 'TesterAlice',
        request: async () => ({
          id: 'stock',
          ticket: 'ticket-sneaky-preplayed',
          winds: started2.winds,
          completedHoles: 1,
          shots: Array(12).fill(bump),
        }),
      }),
    (err) => err instanceof ApiError && err.code === 'malformed',
  )
  assert.equal(savedRanked('stock', { storage: raceBStorage })?.ticket, 'ticket-alice-2shots')
  assert.equal(savedRanked('stock', { storage: raceBStorage })?.shots.length, 2)

  // B5 Review 6 (a): Delayed initial start on the SAME ticket MUST NOT erase 2 shots already saved
  const sameTicketStorage = memoryStorage()
  let releaseSameTicket
  const delayedSameStart = executeRankedStart('stock', {
    storage: sameTicketStorage,
    playerName: 'QueueTester',
    request: () => new Promise((r) => { releaseSameTicket = r }),
  })
  saveRanked(
    {
      id: 'stock',
      ticket: 'ticket-same-tab',
      player: 'QueueTester',
      winds: started2.winds,
      shots: [bump, bump],
      ackedHoles: 0,
    },
    { storage: sameTicketStorage },
  )
  releaseSameTicket({ id: 'stock', ticket: 'ticket-same-tab', winds: started2.winds, name: 'QueueTester' })
  assert.equal(await delayedSameStart, null, '0-shot start on same ticket must abort when shots already exist')
  assert.equal(savedRanked('stock', { storage: sameTicketStorage, player: 'QueueTester' })?.shots.length, 2)

  // B5 Review 6 (b): Bob starts a new ranked round after 409 expired on Alice's browser ->
  // Alice's 2-shot save stays completely intact in Alice's per-player slot AND Bob launches as Bob!
  const bobStarted = await executeRankedStart('stock', {
    storage: raceBStorage,
    playerName: 'TesterAlice', // even if caller had stale cached name Alice, server returns name: 'TesterBob'
    request: workerRequest,
  })
  assert.ok(bobStarted && bobStarted.player === 'TesterBob')
  bobStarted.shots.push(bump)
  assert.equal(saveRanked(bobStarted, { storage: raceBStorage }), true)
  assert.equal(savedRanked('stock', { storage: raceBStorage, player: 'TesterAlice' })?.ticket, 'ticket-alice-2shots')
  assert.equal(savedRanked('stock', { storage: raceBStorage, player: 'TesterAlice' })?.shots.length, 2)
  assert.equal(savedRanked('stock', { storage: raceBStorage, player: 'TesterBob' })?.ticket, bobStarted.ticket)
  assert.equal(savedRanked('stock', { storage: raceBStorage, player: 'TesterBob' })?.shots.length, 1)

  // B5 Review 6 (c): QuotaExceededError on localStorage.setItem during start still launches cleanly with storageWarning!
  const quotaStartStorage = {
    getItem: () => null,
    setItem: () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    },
    removeItem: () => {},
  }
  const quotaGame = await executeRankedStart('stock', {
    storage: quotaStartStorage,
    playerName: 'TesterBob',
    request: async () => ({ id: 'stock', ticket: 'ticket-quota-ok', winds: started2.winds, name: 'TesterBob' }),
  })
  assert.ok(quotaGame && quotaGame.ticket === 'ticket-quota-ok')
  assert.match(quotaGame.storageWarning || '', /could not save locally/i)

  // B5 Review 7 (a): Delayed start after an account switch MUST use the PRE-REQUEST snapshot for verifiedPlayer,
  // never reading a newer replacement ticket created while /start was in flight!
  const acctSwitchStorage = memoryStorage()
  let releaseDelayedSwitchStart
  const delayedSwitchStart = executeRankedStart('stock', {
    storage: acctSwitchStorage,
    playerName: 'TesterAlice', // caller still thinks it's Alice, token was switched to Bob
    request: () => new Promise((r) => { releaseDelayedSwitchStart = r }),
  })
  // While delayedSwitchStart is in flight, Bob creates a newer replacement round and saves 2 shots
  const bobNewerRound = {
    id: 'stock',
    ticket: 'ticket-bob-newer',
    player: 'TesterBob',
    winds: started2.winds,
    shots: [bump, bump],
    ackedHoles: 0,
  }
  assert.equal(saveRanked(bobNewerRound, { storage: acctSwitchStorage }), true)
  // Now the delayed start resolves returning verifiedPlayer = TesterBob with stale 0-shot ticket
  releaseDelayedSwitchStart({ id: 'stock', ticket: 'ticket-bob-stale', winds: started2.winds, name: 'TesterBob' })
  assert.equal(await delayedSwitchStart, null, 'delayed start after account switch must abort without erasing Bob newer save')
  assert.equal(savedRanked('stock', { storage: acctSwitchStorage, player: 'TesterBob' })?.ticket, 'ticket-bob-newer')
  assert.equal(savedRanked('stock', { storage: acctSwitchStorage, player: 'TesterBob' })?.shots.length, 2)

  // B5 Review 7 (b): Delayed resume on the same account MUST reconcile against the LATEST live local save
  // (not stale preLocal captured before await), AND divergent same-ticket saves MUST be rejected by saveRanked!
  const liveResumeStorage = memoryStorage()
  const ticketLive = 'ticket-live-resume'
  let releaseLiveResume
  const pendingLiveResume = executeRankedResume('stock', {
    storage: liveResumeStorage,
    expectedPlayer: 'TesterBob',
    request: () => new Promise((r) => { releaseLiveResume = r }),
  })
  // While resume is in flight, 2 shots are saved locally on the same ticket
  const liveGame = {
    id: 'stock',
    ticket: ticketLive,
    player: 'TesterBob',
    winds: started2.winds,
    shots: [bump, bump],
    ackedHoles: 0,
  }
  assert.equal(saveRanked(liveGame, { storage: liveResumeStorage }), true)
  releaseLiveResume({ id: 'stock', ticket: ticketLive, winds: started2.winds, completedHoles: 0, shots: [], name: 'TesterBob' })
  const restoredLive = await pendingLiveResume
  assert.ok(restoredLive && restoredLive.game.shots.length === 2, 'delayed resume must preserve shots saved while in flight')
  // Even if an obsolete 0-shot object tries to save 2 divergent shots on the same ticket, saveRanked MUST reject it!
  const divergentSameTicket = {
    id: 'stock',
    ticket: ticketLive,
    player: 'TesterBob',
    winds: started2.winds,
    shots: [{ ...bump, aim: 0.4 }, { ...bump, aim: 0.5 }],
    ackedHoles: 0,
  }
  assert.equal(saveRanked(divergentSameTicket, { storage: liveResumeStorage }), false)
  assert.deepEqual(
    savedRanked('stock', { storage: liveResumeStorage, player: 'TesterBob' })?.shots.map((s) => s.aim),
    [0, 0],
  )

  clearPendingRecovery()
  resetTokenMemory()
})

test('Resume recovers a committed replacement after a dropped response without mixing shots or players', async () => {
  const storage = memoryStorage()
  const winds = Array.from({ length: 9 }, () => ({ heading: 0, mph: 5 }))
  const old = { id: 'back', ticket: 'old', player: 'Alex', winds, shots: [bump] }
  assert.ok(saveRanked(old, { storage }))
  assert.ok(saveRanked({ ...old, player: 'Sam', ticket: 'other' }, { storage }))
  const server = { id: 'back', name: 'Alex', winds, ticket: 'new' }
  const resume = (request) => executeRankedResume('back', { storage, expectedPlayer: 'Alex', request })
  assert.equal(await resume(async () => ({ ...server, name: undefined })), null)
  assert.equal(savedRanked('back', { storage, player: 'Alex' }).ticket, 'old')
  const { game } = await resume(async () => server)
  assert.deepEqual(game.shots, [])
  assert.ok(saveRanked({ ...game, shots: [altBump] }, { storage }))
  assert.equal(saveRanked(old, { storage }), false)
  assert.equal(savedRanked('back', { storage, player: 'Alex' }).ticket, 'new')
  assert.equal(savedRanked('back', { storage, player: 'Sam' }).ticket, 'other')
})

test('only confirmed split scores for this route and stroke history can clear a finished card', async () => {
  const course = rankedCourses.get('full')
  const storage = memoryStorage()
  const game = {
    id: 'full', player: 'TurnTester', ticket: 'turn-test', ackedHoles: 8,
    winds: Array(18).fill({ mph: 0, heading: 0 }), shots: Array(9 * 12).fill(bump),
  }
  const front = { id: 'tideline', strokes: 108, rank: 3, score: 94, improved: false }
  const back = { id: 'back', strokes: 108, rank: 2, score: 108, improved: true }
  const checkpoint = {
    name: game.player, rows: [], counts: [],
    checkpoint: { acknowledged: true, index: 8, completedHoles: 9, holes: 18 },
  }
  const sync = (splits) => syncRankedCheckpoints(course, game, { storage, request: async () => ({ ...checkpoint, splits }) })
  assert.ok(saveRanked(game, { storage }))
  await assert.rejects(sync({ front: { ...front, id: 'timberfall' } }), { code: 'malformed' })
  await assert.rejects(sync({ front: { ...front, strokes: 107 } }), { code: 'malformed' })
  assert.equal(game.ackedHoles, 8)
  assert.equal(game.splits, undefined)
  await sync({ front })
  assert.equal(game.ackedHoles, 9)
  assert.deepEqual(game.splits.front, front)
  game.shots.push(...Array(9 * 12).fill(bump))
  assert.ok(saveRanked(game, { storage }))
  const finish = (splits) => submitRankedFinish(course, game, 216, {
    storage, request: async () => ({ name: game.player, score: 202, rank: 4, improved: false, splits }),
  })
  for (const data of [
    undefined,
    { front },
    { front, back: { ...back, rank: 0 } },
    { front, back: { ...back, score: 109 } },
    { front: { ...front, improved: true }, back },
  ]) {
    await assert.rejects(finish(data), { code: 'malformed' })
    assert.equal(savedRanked('full', { storage }).ticket, game.ticket)
  }
  const report = await finish({ front, back })
  assert.equal(report.score, 202)
  assert.equal(report.splits.back.improved, true)
  assert.equal(savedRanked('full', { storage }), null)
})

test('a stale or unauthenticated finish reply cannot erase a different player’s pending score', async () => {
  const storage = memoryStorage()
  const game = {
    id: 'stock', player: 'Owner', ticket: 'stale-ticket',
    winds: Array(9).fill({ mph: 0, heading: 0 }), shots: Array(9 * 12).fill(bump),
  }
  assert.ok(saveRanked(game, { storage }))
  const expire = async (name, changePlayer = false) => {
    await assert.rejects(submitRankedFinish(rankedCourses.get('stock'), game, 108, {
      storage, request: async () => {
        if (changePlayer) writePlayerToken('d'.repeat(64), storage)
        throw new ApiError('Expired', { status: 409, code: 'expired', kind: 'expired', data: { name } })
      },
    }), { code: 'expired' })
  }
  await expire('Other')
  await expire(undefined)
  await expire('Owner', true)
  assert.equal(savedRanked('stock', { storage }).ticket, game.ticket)
  await expire('Owner')
  assert.equal(savedRanked('stock', { storage }), null)
  resetTokenMemory()
})

test('a newer active ticket on the board takes precedence over an old finished card', async () => {
  const storage = memoryStorage()
  const winds = Array(9).fill({ heading: 0, mph: 0 })
  const old = { id: 'stock', ticket: 'old', player: 'SamePlayer', winds, shots: Array(108).fill(bump) }
  assert.ok(saveRanked(old, { storage }))
  const resumed = await executeRankedResume('stock', {
    storage, expectedPlayer: old.player, activeTicket: 'next',
    request: async () => ({ id: 'stock', name: old.player, ticket: 'next', winds, completedHoles: 1, shots: Array(12).fill(bump) }),
  })
  assert.equal(resumed.game.ticket, 'next')
  assert.equal(resumed.game.round.hole, 1)
  assert.equal(savedRanked('stock', { storage }).ticket, 'next')
})
