import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGolfHost } from '../server/host.js'
import worker from '../sites/worker.js'
import { rankedCourses } from '../src/golf/course.js'
import {
  replayRankedProgress,
  reconcileRankedResume,
  savedRanked,
  saveRanked,
  clearRanked,
  formatHoleProgress,
  extractCompletedHoles,
} from '../src/golf/progress.js'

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

function makeD1Shim(conn) {
  return {
    prepare(sql) {
      return {
        bind(...args) {
          const q = conn.prepare(sql)
          return {
            first: () => q.get(...args),
            run: () => q.run(...args),
            all: () => ({ results: q.all(...args) }),
          }
        },
      }
    },
    batch(list) {
      conn.exec('BEGIN')
      try {
        const results = list.map((q) => q.all())
        conn.exec('COMMIT')
        return results
      } catch (error) {
        conn.exec('ROLLBACK')
        throw error
      }
    },
  }
}

async function runBackendContract(label, createClient) {
  test(label + ': enforces checkpoints, replacement protection, finish consistency, and concurrency', async (t) => {
    const api = await createClient(t)
    const { token } = await api('players', { name: 'ContractUser' }, '', 201)
    assert.equal((await api('stock', undefined, token)).activeRound, undefined)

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

    // 7. H2: Concurrent identical /finish -> idempotent/serialized, single board row, no corruption
    const validShots = [...resumed.shots, ...Array(8 * 12).fill(bump)]
    const [f1, f2] = await Promise.all([
      api('stock/finish', { ticket: resumed.ticket, shots: validShots, score: 108 }, token, [200, 409]),
      api('stock/finish', { ticket: resumed.ticket, shots: validShots, score: 108 }, token, [200, 409]),
    ])
    const winners = [f1, f2].filter((r) => r.score === 108)
    assert.ok(winners.length >= 1, 'at least one concurrent finish must succeed')
    assert.equal((await api('stock', undefined, token)).rows.length, 1)
    // Post-finish /finish with conflicting shots is rejected with 409
    await api('stock/finish', { ticket: resumed.ticket, shots: tamperedShots, score: 108 }, token, 409)

    // 8. Post-finish invariants: no activeRound, resume returns 409 expired,
    // matching hole replay is idempotent 200, conflicting hole is rejected 409 finished
    assert.equal((await api('stock', undefined, token)).activeRound, undefined)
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
