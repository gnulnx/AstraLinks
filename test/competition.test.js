import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { makeD1Shim, migrateD1 } from '../scripts/lib/d1-shim.mjs'
import { createGolfHost } from '../server/host.js'
import worker from '../sites/worker.js'
import { splitBoards } from '../src/golf/competition.js'
import { rankedCourses } from '../src/golf/course.js'

const bump = { aim: 0, club: 5, power: 0.001, timing: 0 }
const pickup = Array(12).fill(bump)
const penalties = Array(6).fill({ aim: Math.PI, club: 0, power: 1, timing: 0 })
const birdie = [
  { aim: -0.01, club: 1, power: 0.79, timing: 0 },
  { aim: 2.239, club: 5, power: 0.06, timing: 0 },
]

let client = 0
async function clubhouse(t, hosted) {
  t.mock.method(Math, 'random', () => 0.5)
  let connection, request, beforeBatch
  if (hosted) {
    connection = new DatabaseSync(':memory:')
    migrateD1(connection)
    const base = makeD1Shim(connection)
    const DB = {
      ...base,
      async batch(list) {
        const callback = beforeBatch
        beforeBatch = null
        if (callback) await callback()
        return base.batch(list)
      },
    }
    const ip = '192.0.2.' + ++client
    request = (path, options) => {
      const url = 'https://example.org/api/rankings/' + path
      options.headers['cf-connecting-ip'] = ip
      return worker.fetch(new Request(url, options), { DB })
    }
  } else {
    const dataDir = mkdtempSync(join(tmpdir(), 'rank-competition-'))
    const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
    const url = await host.listen()
    connection = new DatabaseSync(join(dataDir, 'clubhouse.sqlite'))
    t.after(async () => {
      await host.close()
      rmSync(dataDir, { recursive: true, force: true })
    })
    request = (path, options) => fetch(url + '/api/rankings/' + path, options)
  }
  t.after(() => connection.close())
  async function api(path, body, token, status = 200) {
    const response = await request(path, {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
    })
    assert.equal(response.status, status, path + ' returned ' + response.status)
    return response.json()
  }
  const { token } = await api('players', { name: 'Pine' }, '', 201)
  const play = (path, body, status) => api(path, body, token, status)
  const state = (board) =>
    connection.prepare(`SELECT game,updated${hosted ? ',revision' : ''} FROM rounds WHERE board=?`).get(board)
  return { api, play, state, connection, beforeCommit: (fn) => { beforeBatch = fn } }
}

test('each full route uses the same two ordered nines as its physical holes', () => {
  for (const [id, { holes }] of rankedCourses) {
    const nines = splitBoards(id)
    if (holes.length === 9) assert.equal(nines, undefined)
    else {
      assert.deepEqual(rankedCourses.get(nines.front).holes, holes.slice(0, 9))
      assert.deepEqual(rankedCourses.get(nines.back).holes, holes.slice(9))
    }
  }
  assert.equal(splitBoards('daily'), undefined)
})

for (const hosted of [false, true]) {
  const label = hosted ? 'Sites D1' : 'SQLite'
  test(label + ': golfer belongs to the player and never changes scores, name or active rounds', async (t) => {
    const { api, play, state } = await clubhouse(t, hosted)
    const name = 'Pine'
    assert.deepEqual(await play('profile'), { name, golfer: 'grant', bests: [] })
    await api('profile', undefined, '', 401)
    await api('profile', { golfer: 'kai' }, '', 401)
    for (const golfer of [null, '', 'unknown', ['liv'], 0, '../maya']) await play('profile', { golfer }, 400)
    await api('players', { name: 'Birch', golfer: 'unknown' }, '', 400)
    const other = await api('players', { name: 'Birch', golfer: 'liv' }, '', 201)
    const { ticket } = await play('stock/start', {})
    await play('stock/hole', { ticket, index: 0, shots: pickup })
    const before = state('stock')
    for (let i = 0; i < 2; i++) {
      const result = await play('profile', { golfer: 'maya', name: 'Birch', player: 2, score: 1 })
      assert.deepEqual(result, { name, golfer: 'maya' })
    }
    assert.deepEqual(await play('profile'), { name, golfer: 'maya', bests: [] })
    assert.deepEqual(state('stock'), before)
    assert.deepEqual(await api('profile', undefined, other.token), { name: 'Birch', golfer: 'liv', bests: [] })
    const { code } = await play('backup', {})
    const { token } = await api('recover', { code })
    await play('profile', undefined, 401)
    await play('profile', { golfer: 'kai' }, 401)
    assert.deepEqual(await api('profile', undefined, token), { name, golfer: 'maya', bests: [] })
    assert.deepEqual(state('stock'), before)
    await api('delete', { confirm: name }, token)
    await api('profile', undefined, token, 401)
    const replacement = await api('players', { name }, '', 201)
    assert.deepEqual(await api('profile', undefined, replacement.token), { name, golfer: 'grant', bests: [] })
  })

  test(label + ': profile ranks match tied and improved scores and exclude daily results', async (t) => {
    const { api, play, connection } = await clubhouse(t, hosted)
    const insert = hosted
      ? "INSERT INTO rounds(board,player,score,revision,updated,game) VALUES(?,?,?,'r',0,'{}')"
      : 'INSERT INTO scores(board,player,score) VALUES(?,?,?)'
    await api('players', { name: 'Birch' }, '', 201)
    await api('players', { name: 'Oak' }, '', 201)
    const ids = connection.prepare('SELECT id FROM players ORDER BY id').all()
    const q = connection.prepare(insert)
    for (const [i, { id }] of ids.entries()) q.run('stock', id, i === 2 ? 29 : 30)
    q.run('2026-12-24', ids[0].id, 4)
    const { bests } = await play('profile')
    assert.deepEqual(bests, [{ board: 'stock', score: 30, rank: 2 }])
    assert.equal(bests[0].rank, (await play('stock')).personal.rank)
  })

  test(label + ': the turn banks a verified nine even if the player discards the rest', async (t) => {
    const { play, api, state } = await clubhouse(t, hosted)
    const other = await api('players', { name: 'Birch' }, '', 201)
    const front = await play('tideline/start', {})
    await play('tideline/hole', { ticket: front.ticket, index: 0, shots: pickup })
    const active = state('tideline')
    const { ticket } = await play('full/start', {})
    for (let index = 0; index < 8; index++) {
      const shots = index === 0 ? birdie : index === 1 ? penalties : pickup
      const ack = await play('full/hole', { ticket, index, shots, score: 1 })
      assert.equal(ack.splits, undefined)
    }
    const ninth = { ticket, index: 8, shots: pickup, score: 1, splits: { front: { strokes: 9 } } }
    await play('full/hole', { ...ninth, index: 9 }, 409)
    await play('full/hole', { ...ninth, shots: [bump] }, 422)
    await api('full/hole', ninth, other.token, 409)
    await api('full/hole', ninth, '', 401)
    assert.deepEqual((await play('tideline')).rows, [])
    await play('full/hole', ninth) // The reply is lost after commit.
    const ack = await play('full/hole', ninth)
    const split = { id: 'tideline', strokes: 98, score: 98, rank: 1, improved: true }
    assert.deepEqual(ack.splits, { front: split })
    assert.deepEqual((await play('profile')).bests, [{ board: 'tideline', score: 98, rank: 1 }])
    assert.equal(ack.result, undefined)
    const resume = await play('full/start', { resume: true })
    assert.deepEqual(resume.splits, ack.splits)
    assert.equal(resume.holeScores, undefined)
    assert.equal(resume.completedHoles, 9)
    assert.equal(resume.shots.length, 92, 'six penalty swings count as twelve strokes')
    assert.deepEqual(state('tideline'), active)
    assert.deepEqual((await play('full')).rows, [])
    assert.deepEqual((await play('back')).rows, [])
    await play('full/hole', { ...ninth, shots: penalties }, 409)
    await play('full/discard', { ticket })
    await play('full/hole', ninth, 409)
    const stale = await play('full/finish', { ticket, shots: [...resume.shots, ...Array(108).fill(bump)], score: 206 }, 409)
    assert.equal(stale.code, 'expired')
    assert.equal(stale.name, 'Pine')
    assert.deepEqual((await play('tideline')).personal, { name: 'Pine', score: 98, rank: 1 })
    let final
    for (let index = 1; index < 9; index++)
      final = await play('tideline/hole', { ticket: front.ticket, index, shots: pickup })
    assert.equal((await play('tideline')).activeRound, null)
    const nine = await play('tideline/finish', { ticket: front.ticket, shots: Array(108).fill(bump), score: 108 })
    assert.deepEqual(nine, { name: 'Pine', score: 98, rank: 1, improved: false })
    assert.deepEqual(final.result, nine)
    assert.equal((await play('full')).activeRound, null)
  })

  test(label + ': the final checkpoint posts all 18 and both nines without ending separate games', async (t) => {
    const { play, state } = await clubhouse(t, hosted)
    const front = await play('tideline/start', {})
    await play('tideline/finish', { ticket: front.ticket, shots: [...birdie, ...Array(96).fill(bump)], score: 98 })
    const saved = {}
    for (const board of ['tideline', 'back']) {
      const { ticket } = await play(board + '/start', {})
      await play(board + '/hole', { ticket, index: 0, shots: pickup })
      saved[board] = state(board)
    }
    const { ticket } = await play('full/start', {})
    for (let index = 0; index < 17; index++) {
      await play('full/hole', { ticket, index, shots: pickup })
    }
    assert.deepEqual((await play('full')).rows, [])
    assert.deepEqual((await play('back')).rows, [])
    const last = { ticket, index: 17, shots: penalties }
    await play('full/hole', last) // No /finish or successful delivery required.
    assert.equal((await play('full')).activeRound, null)
    await play('full/start', { resume: true }, 409)
    const ack = await play('full/hole', last)
    assert.deepEqual(ack.result, { name: 'Pine', score: 216, rank: 1, improved: true })
    assert.deepEqual(ack.splits, {
      front: { id: 'tideline', strokes: 108, score: 98, rank: 1, improved: false },
      back: { id: 'back', strokes: 108, score: 108, rank: 1, improved: true },
    })
    assert.deepEqual((await play('full/hole', { ticket, index: 8, shots: pickup })).splits, ack.splits)
    for (const board of ['tideline', 'back']) assert.deepEqual(state(board), saved[board])
    const finish = { ticket, shots: [...Array(17 * 12).fill(bump), ...penalties], score: 216 }
    await play('full/finish', { ...finish, score: 206 }, 422)
    await play('full/finish', { ...finish, shots: Array(216).fill(bump) }, 409)
    assert.deepEqual(await play('full/finish', finish), { ...ack.result, splits: ack.splits })
    assert.deepEqual((await play('full')).rows, [{ name: 'Pine', score: 216, rank: 1 }])
    assert.deepEqual((await play('profile')).bests, [
      { board: 'back', score: 108, rank: 1 },
      { board: 'full', score: 216, rank: 1 },
      { board: 'tideline', score: 98, rank: 1 },
    ])
    assert.equal((await play('back/hole?index=8')).personal.score, 12)
  })

  test(label + ': direct finishes verify missing checkpoints and keep Timberfall independent', async (t) => {
    const { api, play } = await clubhouse(t, hosted)
    const { ticket } = await play('timberfull/start', {})
    await play('timberfull/hole', { ticket, index: 0, shots: penalties })
    const finish = { ticket, shots: [...penalties, ...Array(204).fill(bump)], score: 216 }
    await play('timberfull/finish', { ...finish, shots: Array(216).fill(bump) }, 409)
    await play('timberfull/finish', { ...finish, score: 210 }, 422)
    for (const id of ['timberfall', 'timberback', 'timberfull']) assert.deepEqual((await play(id)).rows, [])
    await play('timberfull/finish', finish)
    const result = await play('timberfull/finish', finish)
    assert.deepEqual(result, {
      name: 'Pine', score: 216, rank: 1, improved: true,
      splits: {
        front: { id: 'timberfall', strokes: 108, score: 108, rank: 1, improved: true },
        back: { id: 'timberback', strokes: 108, score: 108, rank: 1, improved: true },
      },
    })
    for (const id of ['full', 'tideline', 'back', 'stock', 'daily']) assert.deepEqual((await play(id)).rows, [])
    const other = await api('players', { name: 'Birch' }, '', 201)
    for (const id of ['timberfall', 'timberback']) {
      assert.equal((await play(id)).activeRound, null)
      for (let i = 0; i < 9; i++) assert.equal((await play(id + '/hole?index=' + i)).personal.score, 12)
      const direct = await api(id + '/start', {}, other.token)
      await api(id + '/finish', { ticket: direct.ticket, shots: Array(108).fill(bump), score: 108 }, other.token)
      assert.deepEqual((await play(id)).rows.map((row) => row.rank), [1, 1])
    }
    assert.deepEqual((await play('timberfull')).rows, [{ name: 'Pine', score: 216, rank: 1 }])
  })

  test(label + ': a verified pre-upgrade finish acknowledges only the total it actually posted', async (t) => {
    const { play, connection, state } = await clubhouse(t, hosted)
    for (const [id, count] of [['full', 18], ['stock', 9]]) {
      const { ticket } = await play(id + '/start', {})
      const score = 12 * count
      const prior = { name: 'Pine', score, rank: 1, improved: true }
      const old = {
        ...JSON.parse(state(id).game),
        completedHoles: count,
        holeShots: Array(count).fill(pickup),
        done: true,
        finalScore: score,
        ...(hosted ? { improved: true } : { result: prior }),
      }
      if (hosted) {
        connection.prepare('UPDATE rounds SET game=?,score=? WHERE board=?').run(JSON.stringify(old), score, id)
      } else {
        connection.prepare('UPDATE rounds SET game=? WHERE board=?').run(JSON.stringify(old), id)
        connection.prepare('INSERT INTO scores SELECT board,player,? FROM rounds WHERE board=?').run(score, id)
      }
      const finish = { ticket, shots: old.holeShots.flat(), score }
      const received = await play(id + '/finish', finish)
      assert.deepEqual(received, count === 18 ? { ...prior, legacyTotalOnly: true } : prior)
      const wrong = { ...finish, shots: [...penalties, ...finish.shots.slice(12)] }
      await play(id + '/finish', wrong, 409)
      const stale = await play(id + '/finish', { ...finish, ticket: 'old' }, 409)
      assert.equal(stale.code, 'expired')
      assert.equal(stale.name, 'Pine')
    }
    for (const id of ['tideline', 'back']) assert.deepEqual((await play(id)).rows, [])
  })

  test(label + ': a legacy active nine auto-posts on its last checkpoint', async (t) => {
    const { play, connection } = await clubhouse(t, hosted)
    const { ticket } = await play('stock/start', {})
    for (let index = 0; index < 8; index++) {
      await play('stock/hole', { ticket, index, shots: index ? pickup : penalties })
    }
    // A pre-upgrade final checkpoint could already have been accepted
    // while the browser was waiting to issue /finish.
    connection.prepare(`UPDATE rounds SET game=json_set(
      json_remove(game,'$.holeScores'),'$.holeShots[#]',json(?),'$.completedHoles',9)
      WHERE board='stock'`).run(JSON.stringify(pickup))
    const last = { ticket, index: 8, shots: pickup }
    const ack = await play('stock/hole', last)
    assert.deepEqual(ack.result, { name: 'Pine', score: 108, rank: 1, improved: true })
    assert.equal(ack.splits, undefined)
    assert.equal((await play('stock')).activeRound, null)
    assert.deepEqual((await play('stock/hole', last)).result, ack.result)
    const finish = { ticket, shots: [...penalties, ...Array(96).fill(bump)], score: 108 }
    assert.deepEqual(await play('stock/finish', finish), ack.result)
  })
}

test('Sites D1: standalone finish racing a better 18-hole split cannot overwrite the better PB', async (t) => {
  const { play, beforeCommit } = await clubhouse(t, true)
  const nine = await play('tideline/start', {})
  const full = await play('full/start', {})
  const finish = { ticket: nine.ticket, shots: Array(108).fill(bump), score: 108 }
  beforeCommit(async () => {
    // The standalone request has already read a null best when this commits.
    const result = await play('full/finish', {
      ticket: full.ticket, shots: [...birdie, ...Array(204).fill(bump)], score: 206,
    })
    assert.equal(result.splits.front.score, 98)
  })
  const ack = await play('tideline/finish', finish)
  assert.deepEqual(ack, { name: 'Pine', score: 98, rank: 1, improved: false })
  assert.deepEqual(await play('tideline/finish', finish), ack)
  assert.equal((await play('tideline')).personal.score, 98)
  assert.equal((await play('tideline/hole?index=0')).personal.score, 2)
})

test('Sites D1: discard, token rotation or a failing statement cannot leave a partial finish', async (t) => {
  const { play, api, beforeCommit, connection } = await clubhouse(t, true)
  const { ticket } = await play('full/start', {})
  const finish = { ticket, shots: [...birdie, ...Array(204).fill(bump)], score: 206 }
  const empty = async () => {
    for (const board of ['full', 'tideline', 'back']) assert.deepEqual((await play(board)).rows, [])
    assert.deepEqual((await play('tideline/hole?index=0')).rows, [])
    assert.deepEqual(await play('top-shots'), [])
  }
  connection.exec(`CREATE TRIGGER fail_late BEFORE INSERT ON hole_scores WHEN new.hole='back:8'
    BEGIN SELECT raise(ABORT, 'injected failure'); END`)
  await assert.rejects(play('full/finish', finish), /injected failure/)
  connection.exec('DROP TRIGGER fail_late')
  await empty()
  assert.equal((await play('full')).activeRound.ticket, ticket)
  beforeCommit(() => play('full/discard', { ticket }))
  await play('full/finish', finish, 409)
  await empty()
  const next = await play('full/start', {})
  const { code } = await play('backup', {})
  let recovered
  beforeCommit(async () => { recovered = await api('recover', { code }) })
  await play('full/finish', { ...finish, ticket: next.ticket }, 401)
  await empty()
  assert.equal((await api('full', undefined, recovered.token)).activeRound.ticket, next.ticket)
})

test('Sites D1: identical final and turn retries converge, competing histories cannot both post', async (t) => {
  const { play, beforeCommit } = await clubhouse(t, true)
  const { ticket } = await play('full/start', {})
  for (let index = 0; index < 8; index++) await play('full/hole', { ticket, index, shots: pickup })
  const ninth = { ticket, index: 8, shots: penalties }
  let winner
  beforeCommit(async () => { winner = await play('full/hole', ninth) })
  const duplicate = await play('full/hole', ninth)
  assert.deepEqual(duplicate, winner)
  const finish = { ticket, shots: [...Array(96).fill(bump), ...penalties, ...Array(108).fill(bump)], score: 216 }
  const competing = { ...finish, shots: [...Array(96).fill(bump), ...penalties, ...penalties, ...Array(96).fill(bump)] }
  beforeCommit(async () => { winner = await play('full/finish', finish) })
  await play('full/finish', competing, 409)
  assert.deepEqual(await play('full/finish', finish), winner)
  assert.deepEqual((await play('full/hole', ninth)).splits, winner.splits)
  assert.equal((await play('full')).rows.length, 1)
})

test('adding the golfer choice preserves previously registered players and their scores on both hosts', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'profile-upgrade-'))
  const token = '7'.repeat(64)
  const key = createHash('sha256').update(token).digest('hex')
  const headers = { authorization: 'Bearer ' + token }
  const expected = { name: 'Pine', golfer: 'grant', bests: [{ board: 'full', score: 67, rank: 1 }] }
  const file = join(dataDir, 'clubhouse.sqlite')
  const legacy = new DatabaseSync(file)
  legacy.exec(`CREATE TABLE players(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, token TEXT UNIQUE, recovery TEXT UNIQUE);
    CREATE TABLE scores(board TEXT,player INTEGER REFERENCES players,score INTEGER,PRIMARY KEY(board,player));
    PRAGMA user_version=1;`)
  legacy.prepare("INSERT INTO players VALUES(1,'Pine',?,NULL)").run(key)
  legacy.exec("INSERT INTO scores VALUES('full',1,67)")
  legacy.close()
  const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
  t.after(async () => {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  const url = (await host.listen()) + '/api/rankings/profile'
  assert.deepEqual(await (await fetch(url, { headers })).json(), expected)

  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const migrate = (file) => db.exec(readFileSync(new URL('../drizzle/' + file, import.meta.url), 'utf8'))
  migrate('0000_clubhouse.sql')
  migrate('0001_hole_rankings.sql')
  db.prepare("INSERT INTO players VALUES(1,'Pine','pine',?,NULL)").run(key)
  db.exec("INSERT INTO rounds VALUES('full',1,'revision',0,'{}',67)")
  migrate('0002_player_golfer.sql')
  const response = await worker.fetch(new Request(url, { headers }), { DB: makeD1Shim(db) })
  assert.deepEqual(await response.json(), expected)
})
