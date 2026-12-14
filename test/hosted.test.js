import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { once } from 'node:events'
import { WebSocket } from 'ws'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { localFeatures } from '../features.js'
import { createGolfHost } from '../server/host.js'
import worker from '../sites/worker.js'

test('local-only features cannot be turned on by hosted environment flags', () => {
  for (const mode of ['production', 'standalone', 'sites']) {
    assert.deepEqual(localFeatures(mode, { ASTRALINKS_LAN: '1', ASTRALINKS_BUILDER: '1' }), {
      lan: false,
      builder: false,
    })
  }
  assert.deepEqual(localFeatures('laptop', { ASTRALINKS_LAN: '0' }), { lan: false, builder: true })
  assert.deepEqual(localFeatures('development', { ASTRALINKS_BUILDER: '0' }), {
    lan: true,
    builder: false,
  })
})

test('disabling LAN closes the socket route on the local server', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'astra-flags-'))
  const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir, lan: false })
  t.after(async () => {
    await host.close()
    rmSync(dataDir, { recursive: true, force: true })
  })
  const url = await host.listen()
  const ws = new WebSocket(url.replace('http:', 'ws:') + '/socket')
  const [error] = await once(ws, 'error')
  assert.match(error.message, /404/)
})

test('hosted board migration, daily race, score replay, recovery and cleanup', async (t) => {
  const conn = new DatabaseSync(':memory:')
  t.after(() => conn.close())
  conn.exec(readFileSync(new URL('../drizzle/0000_clubhouse.sql', import.meta.url), 'utf8'))
  conn.exec(readFileSync(new URL('../drizzle/0001_hole_rankings.sql', import.meta.url), 'utf8'))
  // Run the actual Worker queries against SQLite using the D1 method signatures.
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
    assert.ok([status].flat().includes(response.status), path + ' returned ' + response.status)
    return response.json()
  }
  await api('players', { name: 'admin' }, 400)
  token = (await api('players', { name: 'Fairway' }, 201)).token
  await api('players', { name: 'fairway' }, 409)
  t.mock.method(Math, 'random', () => 0.5)
  const { date } = await api('daily')
  let game = await api('daily/start', { date })
  const input = { club: 5, aim: 0, power: 0.001, timing: 0 }
  const swing = { ticket: game.ticket, turn: 0, input }
  const results = await Promise.all([
    api('daily/shot', swing, [200, 409]),
    api('daily/shot', swing, [200, 409]),
  ])
  assert.ok(results.some((r) => r.round?.turn === 1))
  assert.equal((await api('daily/shot', swing)).round.turn, 1)
  for (let turn = 1; turn < 12; turn++) game = await api('daily/shot', { ...swing, turn })
  assert.equal(game.result.score, 12)
  assert.equal((await api('daily/hole?index=0')).personal.score, 12)
  assert.deepEqual((await api('daily/start', { date })).result, game.result)
  const { ticket } = await api('stock/start', {})
  const shots = Array(108).fill(input)
  await api('stock/finish', { ticket, shots, score: 9 }, 422)
  assert.equal((await api('stock/finish', { ticket, shots, score: 108 })).score, 108)
  assert.equal((await api('stock/hole', { ticket, index: 0, shots: shots.slice(0, 12) })).personal.score, 12)
  const front = await api('full/start', {})
  const approach = { aim: -0.01, club: 1, power: 0.79, timing: 0 }
  const putt = { aim: 2.239, club: 5, power: 0.06, timing: 0 }
  const hole = { index: 0, ticket: front.ticket, shots: [approach, putt] }
  await api('full/hole', { ...hole, shots: [approach] }, 422)
  assert.equal((await api('full/hole', hole)).personal.score, 2)
  assert.equal((await api('tideline/hole?index=0')).counts[2], 1)
  const [clip] = await api('top-shots')
  assert.deepEqual([clip.id, clip.index, clip.shot.highlight.label], ['tideline', 0, 'Pin seeker'])
  assert.deepEqual(clip.wind, front.winds[0])
  const { code } = await api('backup', {})
  const next = await api('recover', { code })
  assert.equal((await api('daily')).name, undefined)
  token = next.token
  assert.equal((await api('daily')).personal.rank, 1)
  await api('recover', { code }, 401)
  await api('delete', { confirm: 'Fairway' })
  assert.equal((await api('stock')).rows.length, 0)
  assert.deepEqual((await api('tideline/hole?index=0')).rows, [])
  assert.deepEqual(await api('top-shots'), [])
})
