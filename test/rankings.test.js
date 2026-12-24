import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGolfHost } from '../server/host.js'
import { tidelineBack, tideline } from '../src/golf/course.js'
import { newRound, takeShot } from '../src/golf/round.js'

test('rankings reserve handles, verify rounds and keep tied best scores across restarts', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rank-'))
  const server = () => createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
  let host = server()
  let url = await host.listen()
  t.after(async () => {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  async function api(path, body, token = '', status = 200) {
    const res = await fetch(url + '/api/rankings/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
    assert.equal(res.status, status)
    if (res.ok) return res.json()
  }
  const claim = (name) => api('players', { name }, '', 201)
  const a = await claim('Fore')
  await api('players', { name: 'fore' }, '', 409)
  await api('players', { name: '<br>' }, '', 400)
  await api('custom/start', {}, a.token, 404)
  await api('stock/start', {}, '', 401)
  const b = await claim('Ace')
  for (const { token } of [a, b]) {
    const { ticket, winds } = await api('stock/start', {}, token)
    assert.equal(winds.length, 9)
    const finish = (shots, score, status) =>
      api('stock/finish', { ticket, shots, score }, token, status)
    await finish([], 9, 422)
    const shots = Array(108).fill({ club: 5, aim: 0, power: 0.001, timing: 0 })
    await finish(shots, 9, 422)
    const posted = await finish(shots, 108, 200)
    assert.equal(posted.rank, 1)
    assert.equal(posted.improved, true)
    assert.deepEqual(await finish(shots, 108, 200), posted)
  }
  await host.close()
  host = server()
  url = await host.listen()
  const board = await api('stock', undefined, a.token)
  assert.deepEqual(
    board.rows.map((r) => [r.rank, r.name, r.score]),
    [
      [1, 'Ace', 108],
      [1, 'Fore', 108],
    ],
  )
  assert.equal(board.personal.name, 'Fore')
  for (const [id, count] of [['back', 9], ['full', 18]]) {
    if (tidelineBack.holes.length < 9) {
      await api(id + '/start', {}, a.token, 404)
      continue
    }
    const { ticket, winds } = await api(id + '/start', {}, a.token)
    assert.equal(winds.length, count)
    const shots = Array(count * 12).fill({ club: 5, aim: 0, power: 0.001, timing: 0 })
    const result = await api(id + '/finish', { ticket, shots, score: shots.length }, a.token)
    assert.equal(result.score, shots.length)
    assert.deepEqual((await api(id)).rows.map((r) => r.name), [a.name])
  }
  assert.deepEqual((await api('tideline')).rows, [{ name: a.name, rank: 1, score: 108 }])
})

test('hole boards verify strokes, share physical holes, and retain only their highest-quality clip', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'hole-rank-'))
  const server = () => createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
  let host = server()
  let url = await host.listen()
  t.after(async () => {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  async function api(path, { body, token, status = 200 } = {}) {
    const response = await fetch(url + '/api/rankings/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    })
    assert.equal(response.status, status, path)
    if (response.ok) return response.json()
  }
  t.mock.method(Math, 'random', () => 0.5)
  const players = []
  for (const name of ['Albatross', 'Birdie', 'Chipper', 'Driver', 'Eagle', 'Fairway']) {
    players.push(await api('players', { body: { name }, status: 201 }))
  }
  const board = 'tideline/hole?index=0'
  const bump = { club: 5, aim: 0, power: 0.001, timing: 0 }
  const fake = { ...bump, highlight: { label: 'Fake', quality: 1e10 } }
  for (const player of players) {
    const { token } = player
    const { ticket } = await api('tideline/start', { body: {}, token })
    const body = { ticket, index: 0, shots: Array(12).fill(fake) }
    await api('tideline/hole', { token, body })
  }
  const trailing = players.at(-1)
  const crowded = await api(board, { token: trailing.token })
  assert.equal(crowded.rows.length, 5)
  assert.equal(crowded.counts[12], 6)
  assert.ok(crowded.rows.every(({ rank }) => rank === 1))
  assert.deepEqual(crowded.personal, { name: trailing.name, score: 12, rank: 1 })
  assert.deepEqual(await api('top-shots'), [])

  const { token } = trailing
  const { ticket: stale } = await api('full/start', { body: {}, token })
  // B3: Normal start while an active round exists returns 409; explicit discardTicket replaces it.
  await api('full/start', { body: {}, token, status: 409 })
  const { ticket, winds } = await api('full/start', { body: { discardTicket: stale }, token })
  const approach = { aim: -0.01, club: 1, power: 0.79, timing: 0 }
  const putt = { aim: 2.239, club: 5, power: 0.06, timing: 0 }
  const lowClip = { aim: 0, club: 1, power: 0.78, timing: 0 }
  const body = { ticket, index: 0, shots: [approach, putt] }
  await api('full/hole', { body, status: 401 })
  await api('full/hole', { token, body: { ...body, ticket: stale }, status: 409 })
  await api('full/hole', { token, body: { ...body, shots: [approach] }, status: 422 })
  await api('full/hole', { token, body: { ...body, shots: [...body.shots, bump] }, status: 422 })
  await api('full/hole', { token, body: { ...body, index: { toString: 'bad' } }, status: 404 })
  assert.equal((await api('full/hole', { token, body })).personal.score, 2)
  // B1: Conflicting shots for an already-accepted hole on the same ticket are rejected.
  await api('full/hole', { token, body: { ...body, shots: [lowClip, ...Array(11).fill(bump)] }, status: 409 })
  // H1: Skipping ahead out of order on an active round is rejected.
  await api('full/hole', { token, body: { ...body, index: 9, shots: Array(12).fill(bump) }, status: 409 })
  // A worse score on a new round does not overwrite the better personal hole record or clip.
  const { ticket: nextTicket } = await api('full/start', { body: { discardTicket: ticket }, token })
  const worse = await api('full/hole', {
    token,
    body: { ticket: nextTicket, index: 0, shots: [lowClip, ...Array(11).fill(bump)] },
  })
  assert.equal(worse.personal.score, 2)
  assert.equal(worse.counts[12], 5)
  assert.deepEqual(worse.rows.map(({ rank }) => rank), [1, 2, 2, 2, 2])
  // Back-nine route shares physical hole 9 with full Tideline.
  const { ticket: backTicket } = await api('back/start', { body: {}, token })
  const back = await api('back/hole', { token, body: { ticket: backTicket, index: 0, shots: Array(12).fill(bump) } })
  assert.equal(back.personal.score, 12)
  assert.deepEqual((await api('full/hole?index=9')).rows, back.rows)
  assert.deepEqual((await api('stock/hole?index=0')).rows, [])

  await host.close()
  host = server()
  url = await host.listen()
  const persisted = await api(board, { token })
  assert.deepEqual(persisted.rows, worse.rows)
  assert.deepEqual(persisted.counts, worse.counts)
  assert.deepEqual(persisted.personal, worse.personal)
  const clipCourse = { holes: [tideline.holes[0]] }
  const shot = takeShot(clipCourse, { ...newRound(clipCourse), wind: winds[0] }, approach)
  assert.deepEqual(await api('top-shots'), [
    { id: 'tideline', index: 0, wind: winds[0], shot, name: trailing.name },
  ])
  assert.deepEqual(await api('delete', { token, body: { confirm: trailing.name } }), { removed: true })
  assert.deepEqual(await api('top-shots'), [])
  assert.equal((await api(board, { token })).counts[2], 0)
})

test('rankings returns JSON errors for malformed and oversized bodies', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'rank-body-'))
  const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
  t.after(async () => {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  const url = (await host.listen()) + '/api/rankings/players'
  const post = (body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
  for (const [body, status, error] of [
    ['{"name":', 400, 'Invalid request.'],
    [JSON.stringify({ name: 'a'.repeat(32768) }), 413, 'Request is too large.'],
  ]) {
    const response = await post(body)
    assert.equal(response.status, status)
    assert.match(response.headers.get('content-type'), /^application\/json/)
    assert.deepEqual(await response.json(), { error })
  }
  assert.equal((await post(JSON.stringify({ name: 'Windward' }))).status, 201)
})
