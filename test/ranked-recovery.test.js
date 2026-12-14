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

test('replayRankedProgress and reconcileRankedResume preserve mid-hole and server-verified progress', () => {
  const course = rankedCourses.get('stock')
  const winds = course.holes.map(() => ({ heading: 0.5, mph: 7 }))
  const hole1Shots = Array(12).fill(bump)
  const hole2Partial = [bump, bump]

  const replayed = replayRankedProgress(course, winds, [...hole1Shots, ...hole2Partial])
  assert.ok(replayed)
  assert.equal(replayed.round.hole, 1)
  assert.equal(replayed.round.players[0].scores.length, 1)
  assert.equal(replayed.round.players[0].strokes, 2)
  assert.equal(replayed.holeStart, 12)

  // Matching ticket reconciles local mid-hole shots on top of server hole checkpoint
  const serverGame = { id: 'stock', ticket: 't-123', winds, shots: hole1Shots, completedHoles: 1 }
  const localSave = { id: 'stock', ticket: 't-123', winds, shots: [...hole1Shots, ...hole2Partial] }
  const resumedLocal = reconcileRankedResume(course, serverGame, localSave)
  assert.equal(resumedLocal.source, 'local')
  assert.equal(resumedLocal.round.hole, 1)
  assert.equal(resumedLocal.round.players[0].strokes, 2)
  assert.equal(resumedLocal.game.shots.length, 14)

  // Mismatched ticket or corrupted local shots fall back safely to server-verified hole checkpoint
  const resumedServer = reconcileRankedResume(course, serverGame, {
    ...localSave,
    ticket: 'old-ticket',
  })
  assert.equal(resumedServer.source, 'server')
  assert.equal(resumedServer.round.hole, 1)
  assert.equal(resumedServer.round.players[0].strokes, 0)
  assert.equal(resumedServer.game.shots.length, 12)

  // Storage round-trip and expiry pruning
  const storage = memoryStorage()
  assert.equal(saveRanked({ id: 'stock', ticket: 't-123', winds, shots: hole2Partial }, { storage, now: 1000 }), true)
  const loaded = savedRanked('stock', { storage, now: 2000 })
  assert.equal(loaded.ticket, 't-123')
  assert.equal(loaded.shots.length, 2)
  assert.equal(savedRanked('stock', { storage, now: 1000 + 8 * 86400000 }), null)
  clearRanked('stock', { storage })
  assert.equal(savedRanked(null, { storage }), null)
})

test('local Node rankings server checkpoints ranked holes and resumes cleanly to verified finish', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rank-resume-'))
  const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
  const url = await host.listen()
  t.after(async () => {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  async function api(path, body, token = '', status = 200) {
    const res = await fetch(url + '/api/rankings/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    })
    assert.equal(res.status, status, path + ' -> ' + res.status)
    return res.json()
  }

  const { token } = await api('players', { name: 'Resumer' }, '', 201)
  assert.equal((await api('stock', undefined, token)).activeRound, undefined)

  // Start ranked round and complete hole 0
  const started = await api('stock/start', {}, token)
  const hole0Shots = Array(12).fill(bump)
  await api('stock/hole', { ticket: started.ticket, index: 0, shots: hole0Shots }, token)

  // Board GET now reports activeRound with completedHoles === 1
  const board = await api('stock', undefined, token)
  assert.deepEqual(board.activeRound, { completedHoles: 1, holes: 9 })

  // Resume returns exact same ticket, winds, and verified hole 0 shots
  const resumed = await api('stock/start', { resume: true }, token)
  assert.equal(resumed.ticket, started.ticket)
  assert.deepEqual(resumed.winds, started.winds)
  assert.equal(resumed.completedHoles, 1)
  assert.equal(resumed.shots.length, 12)

  // Finish remaining 8 holes and verify full server replay succeeds
  const allShots = [...resumed.shots, ...Array(8 * 12).fill(bump)]
  const finished = await api('stock/finish', { ticket: resumed.ticket, shots: allShots, score: 108 }, token)
  assert.equal(finished.score, 108)
  assert.equal((await api('stock', undefined, token)).activeRound, undefined)
  await api('stock/start', { resume: true }, token, 409)
})

test('hosted Sites Worker checkpoints ranked holes and resumes cleanly with D1 parity', async (t) => {
  const conn = new DatabaseSync(':memory:')
  t.after(() => conn.close())
  conn.exec(readFileSync(new URL('../drizzle/0000_clubhouse.sql', import.meta.url), 'utf8'))
  conn.exec(readFileSync(new URL('../drizzle/0001_hole_rankings.sql', import.meta.url), 'utf8'))
  const db = {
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
  let token = ''
  async function api(path, body, status = 200) {
    const response = await worker.fetch(
      new Request('https://example.org/api/rankings/' + path, {
        method: body ? 'POST' : 'GET',
        body: JSON.stringify(body),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      }),
      { DB: db },
    )
    assert.equal(response.status, status, path + ' returned ' + response.status)
    return response.json()
  }

  token = (await api('players', { name: 'WorkerResume' }, 201)).token
  const started = await api('stock/start', {})
  const hole0Shots = Array(12).fill(bump)
  await api('stock/hole', { ticket: started.ticket, index: 0, shots: hole0Shots })

  const board = await api('stock')
  assert.deepEqual(board.activeRound, { completedHoles: 1, holes: 9 })

  const resumed = await api('stock/start', { resume: true })
  assert.equal(resumed.ticket, started.ticket)
  assert.equal(resumed.completedHoles, 1)
  assert.equal(resumed.shots.length, 12)

  const allShots = [...resumed.shots, ...Array(8 * 12).fill(bump)]
  const finished = await api('stock/finish', { ticket: resumed.ticket, shots: allShots, score: 108 })
  assert.equal(finished.score, 108)
  assert.equal((await api('stock')).activeRound, undefined)
  await api('stock/start', { resume: true }, 409)
})
