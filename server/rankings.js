import { replay, handleError } from '../src/golf/verification.js'
import { Router, json } from 'express'
import { randomBytes, createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { newRound, nextHole, newWind } from '../src/golf/round.js'
import { rankedCourses as courses } from '../src/golf/course.js'
import { dailyHole } from '../src/golf/daily.js'
import {
  activeRankedSummary,
  checkpointHole,
  dailyHoleResult,
  dailySwing,
  evaluateFinishSubmission,
  evaluateHoleSubmission,
  holeBoard,
  holeCounts,
  holePersonal,
  holeRows,
  holeWrites,
  publicGame,
  queryHoleIndex,
  rankedHole,
  topShotReel,
  topShots,
} from './hole-rankings.js'

const secret = () => randomBytes(32).toString('hex')
const digest = (key) => createHash('sha256').update(key).digest('hex')
const week = 7 * 86400000

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
function openDatabase(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, 'clubhouse.sqlite'))
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS players(
      id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, token TEXT UNIQUE, recovery TEXT UNIQUE
    );
    CREATE TABLE IF NOT EXISTS scores(
      board TEXT, player INTEGER REFERENCES players, score INTEGER, PRIMARY KEY(board,player)
    );
    CREATE INDEX IF NOT EXISTS best ON scores(board,score);
    CREATE TABLE IF NOT EXISTS rounds(
      board TEXT, player INTEGER REFERENCES players, updated INTEGER, game TEXT,
      PRIMARY KEY(board,player)
    );
    CREATE TABLE IF NOT EXISTS hole_scores(
      hole TEXT NOT NULL, player INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
      score INTEGER NOT NULL, PRIMARY KEY(hole,player)
    );
    CREATE INDEX IF NOT EXISTS hole_best ON hole_scores(hole,score);
    CREATE INDEX IF NOT EXISTS hole_player ON hole_scores(player);
    CREATE TABLE IF NOT EXISTS top_shots(
      hole TEXT PRIMARY KEY NOT NULL, player INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
      quality REAL NOT NULL, wind TEXT NOT NULL, shot TEXT NOT NULL
    );
  `)
  // Import only once. An old token must never become valid again after recovery.
  transaction(db, () => {
    if (db.prepare('PRAGMA user_version').get().user_version) return
    let legacy = []
    try {
      legacy = JSON.parse(readFileSync(join(directory, 'players.json'), 'utf8'))
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
    for (const p of legacy) {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO players(name,token) VALUES(?,?)')
        .run(p.name, p.key)
      for (const [board, score] of Object.entries(p.best)) {
        if (courses.has(board))
          db.prepare('INSERT INTO scores VALUES(?,?,?)').run(board, lastInsertRowid, score)
      }
    }
    db.exec('PRAGMA user_version = 1')
  })
  return db
}

function writeLimit() {
  const buckets = new Map()
  let until = 0
  return (req, res, next) => {
    if (req.method !== 'POST') return next()
    if (Date.now() >= until) {
      buckets.clear()
      until = Date.now() + 60000
    }
    const identity = ['/players', '/recover'].includes(req.path.toLowerCase().replace(/\/$/, ''))
    const key = req.ip + (identity ? '/identity' : '/play')
    const count = (buckets.get(key) || 0) + 1
    buckets.set(key, count)
    if (count > (identity ? 10 : 120))
      return res.status(429).json({ error: 'Too many requests. Try again in a minute.' })
    next()
  }
}

export function rankings(directory, clock = Date.now) {
  const router = Router()
  const db = openDatabase(directory)
  router.close = () => db.close()
  const query = (sql) => db.prepare(sql)
  const best = (board, player) =>
    query(`SELECT p.name,s.score,
    1+(SELECT count(*) FROM scores WHERE board=s.board AND score<s.score) AS rank
    FROM scores s JOIN players p ON p.id=s.player WHERE s.board=? AND s.player=?`).get(
      board,
      player,
    )
  const gameFor = (board, player) => {
    const row = query('SELECT game FROM rounds WHERE board=? AND player=? AND updated>?').get(
      board,
      player,
      clock() - week,
    )
    return row && JSON.parse(row.game)
  }
  function save(board, player, game) {
    query('INSERT OR REPLACE INTO rounds VALUES(?,?,?,?)').run(
      board,
      player,
      clock(),
      JSON.stringify(game),
    )
  }
  function record(board, player, score) {
    const improved =
      query(`INSERT INTO scores VALUES(?,?,?)
      ON CONFLICT(board,player) DO UPDATE SET score=excluded.score WHERE excluded.score < scores.score`).run(
        board,
        player,
        score,
      ).changes > 0
    return { improved, ...best(board, player) }
  }
  function readHole(key, player) {
    return holeBoard(
      query(holeRows).all(key),
      query(holeCounts).all(key),
      player,
      player && query(holePersonal).get(key, player.id),
    )
  }
  function recordHole(key, player, result) {
    for (const { statement, values } of holeWrites(key, player.id, result)) query(statement).run(...values)
  }
  router.use(
    (req, res, next) => {
      res.set('Cache-Control', 'no-store')
      if (req.method === 'POST' && !req.is('application/json')) return res.sendStatus(415)
      next()
    },
    writeLimit(),
    json({ limit: '32kb' }),
  )
  router.use((req, res, next) => {
    const token = digest(req.get('authorization')?.replace(/^Bearer /, '') || '')
    req.player = query('SELECT id,name,token FROM players WHERE token=?').get(token)
    next()
  })
  router.post('/players', (req, res) => {
    const name = req.body?.name
    const error = handleError(name)
    if (error) return res.status(400).json({ error })
    const token = secret()
    if (
      !query('INSERT OR IGNORE INTO players(name,token) VALUES(?,?)').run(name, digest(token))
        .changes
    )
      return res.status(409).json({ error: 'That nickname is taken. Try another.' })
    res.status(201).json({ token, name })
  })
  router.post('/backup', (req, res) => {
    if (!req.player) return res.sendStatus(401)
    const code = randomBytes(16).toString('hex')
    query('UPDATE players SET recovery=? WHERE id=?').run(digest(code), req.player.id)
    res.json({ code })
  })
  router.post('/recover', (req, res) => {
    const code = String(req.body?.code || '')
      .trim()
      .toLowerCase()
    const token = secret()
    const row = query(
      'UPDATE players SET token=?, recovery=NULL WHERE recovery=? RETURNING name',
    ).get(digest(token), digest(code))
    if (!row) return res.status(401).json({ error: 'Invalid or already used recovery code.' })
    res.json({ token, name: row.name })
  })
  router.post('/delete', (req, res) => {
    if (!req.player) return res.sendStatus(401)
    if (req.body?.confirm !== req.player.name)
      return res.status(400).json({ error: 'Confirm your public name.' })
    const removed = transaction(db, () => {
      if (!query('SELECT id FROM players WHERE id=? AND token=?').get(req.player.id, req.player.token)) return false
      query('DELETE FROM rounds WHERE player=?').run(req.player.id)
      query('DELETE FROM scores WHERE player=?').run(req.player.id)
      return query('DELETE FROM players WHERE id=?').run(req.player.id).changes > 0
    })
    if (!removed) return res.sendStatus(401)
    res.json({ removed })
  })
  router.param('id', (req, res, next, id) => {
    if (id === 'daily') req.daily = dailyHole(clock())
    else if (!courses.has(id)) return res.sendStatus(404)
    if (req.method === 'POST' && !req.player)
      return res.status(401).json({ error: 'Open rankings and sign in again.' })
    req.board = req.daily?.date || id
    next()
  })
  router.get('/top-shots', (req, res) => {
    res.json(topShotReel(query(topShots).all()))
  })
  router.get('/:id/hole', (req, res) => {
    const hole = rankedHole(req.params.id, queryHoleIndex(req.query.index), req.daily)
    if (!hole) return res.status(404).json({ error: 'Unknown hole.' })
    res.json(readHole(hole.key, req.player))
  })
  router.get('/:id', (req, res) => {
    const { board, player, daily } = req
    const rows = query(`SELECT name, score, rank() OVER (ORDER BY score) AS rank FROM scores
      JOIN players ON players.id=player WHERE board=? ORDER BY score,name LIMIT 50`).all(board)
    const personal = player && best(board, player.id)
    const existing = player ? gameFor(board, player.id) : null
    const active = daily && !personal && existing
    const activeRound = !daily ? activeRankedSummary(existing, courses.get(board), true) : null
    res.json({
      rows,
      personal,
      name: player?.name,
      date: daily?.date,
      active: Boolean(active),
      ...(!daily && player ? { activeRound: activeRound || null } : {}),
    })
  })
  router.post('/:id/start', (req, res) => {
    const {
      board,
      daily,
      player,
      params: { id },
    } = req
    if (daily && req.body?.date !== board)
      return res
        .status(409)
        .json({ error: 'A new Daily Hole is ready. Reopen the board.', code: 'expired' })
    const resume = !daily && req.body?.resume === true
    const discardTicket = !daily && typeof req.body?.discardTicket === 'string' ? req.body.discardTicket : null
    const course = daily ? daily.course : courses.get(id)
    const outcome = transaction(db, () => {
      if (!query('SELECT id FROM players WHERE id=? AND token=?').get(player.id, player.token))
        return { status: 401, body: { error: 'Open rankings and sign in again.', code: 'auth' } }
      query('DELETE FROM rounds WHERE updated<?').run(clock() - week)
      const existing = gameFor(board, player.id)
      if (daily && existing) return { status: 200, body: publicGame(existing) }
      const hasActive = Boolean(existing && !existing.done && !existing.result)
      if (resume) {
        if (!hasActive)
          return {
            status: 409,
            body: { error: 'No active ranked round to resume.', code: 'expired', name: player.name },
          }
        return { status: 200, body: { ...publicGame(existing), name: player.name } }
      }
      if (!daily && hasActive && discardTicket !== existing.ticket) {
        return {
          status: 409,
          body: {
            error: 'An active ranked round is already in progress on this course.',
            code: 'active_round',
            activeRound: activeRankedSummary(existing, course, true),
          },
        }
      }
      const winds = daily ? [daily.wind] : course.holes.map(newWind)
      const next = { id, ticket: secret(), revision: secret(), winds }
      if (daily) {
        next.date = board
        next.round = { ...newRound(daily.course), wind: daily.wind }
      }
      save(board, player.id, next)
      return { status: 200, body: { ...publicGame(next), name: player.name } }
    })
    res.status(outcome.status).json(outcome.body)
  })
  const expired = (res) =>
    res.status(409).json({ error: 'Round expired. Reopen the board.', code: 'expired' })
  router.post('/:id/discard', (req, res) => {
    const { board, daily, player } = req
    const ticket = req.body?.ticket
    if (daily) return res.status(404).json({ error: 'Daily attempts cannot be discarded.' })
    if (typeof ticket !== 'string' || !ticket) return res.status(400).json({ error: 'Missing round ticket.' })
    const removed = query(`DELETE FROM rounds WHERE board=? AND player=?
      AND json_extract(game,'$.ticket')=? AND NOT coalesce(json_extract(game,'$.done'),0)
      AND json_extract(game,'$.result') IS NULL
      AND EXISTS (SELECT 1 FROM players WHERE id=rounds.player AND token=?)`).run(
      board, player.id, ticket, player.token,
    )
    if (!removed.changes)
      return res.status(409).json({ error: 'That round is no longer active.', code: 'expired', name: player.name })
    res.json({ id: board, ticket, name: player.name, discarded: true })
  })
  router.post('/:id/hole', (req, res) => {
    const { board, daily, player } = req
    const { index, ticket, shots } = req.body || {}
    const hole = rankedHole(req.params.id, index, daily)
    if (!hole || daily) return res.status(404).json({ error: 'Unknown hole.', code: 'invalid' })
    const course = courses.get(board)
    const snapshot = gameFor(board, player.id)
    if (!snapshot || snapshot.ticket !== ticket) return expired(res)
    const evalResult = evaluateHoleSubmission(snapshot, course, hole, index, shots)
    if (!evalResult.ok) {
      return res.status(evalResult.status).json({
        error: evalResult.error,
        code: evalResult.code,
        ...(evalResult.completedHoles !== undefined ? { completedHoles: evalResult.completedHoles } : {}),
      })
    }
    const expectedRevision = snapshot.revision ?? null
    const outcome = transaction(db, () => {
      if (!query('SELECT id FROM players WHERE id=? AND token=?').get(player.id, player.token))
        return { status: 401, body: { error: 'Open rankings and sign in again.', code: 'auth' } }
      const fresh = gameFor(board, player.id)
      if (!fresh || fresh.ticket !== ticket)
        return { status: 409, body: { error: 'Round expired. Reopen the board.', code: 'expired' } }
      const freshRevision = fresh.revision ?? null
      if (!evalResult.idempotent) {
        if (freshRevision !== expectedRevision) {
          return {
            status: 409,
            body: { error: 'This round changed in another tab. Reopen the board.', code: 'conflict' },
          }
        }
        const recheck = evaluateHoleSubmission(fresh, course, hole, index, shots)
        if (!recheck.ok) {
          return {
            status: recheck.status,
            body: {
              error: recheck.error,
              code: recheck.code,
              ...(recheck.completedHoles !== undefined ? { completedHoles: recheck.completedHoles } : {}),
            },
          }
        }
        if (!recheck.idempotent) {
          if (!checkpointHole(fresh, index, recheck.cleanShots)) {
            return {
              status: 409,
              body: { error: 'This round changed in another tab. Reopen the board.', code: 'conflict' },
            }
          }
          fresh.revision = secret()
          save(board, player.id, fresh)
          recordHole(hole.key, player, recheck.result)
        }
      } else if (evalResult.finished) {
        // Legitimate delayed hole submission matching the finished round's verified shots.
        recordHole(hole.key, player, evalResult.result)
      }
      return {
        status: 200,
        body: {
          ...readHole(hole.key, player),
          checkpoint: {
            index,
            completedHoles: fresh.completedHoles ?? evalResult.completedHoles ?? course.holes.length,
            holes: course.holes.length,
            acknowledged: true,
          },
        },
      }
    })
    res.status(outcome.status).json(outcome.body)
  })
  // A daily attempt advances one accepted swing at a time. Retries can only
  // replay the last acknowledgement, never replace an earlier swing.
  router.post('/:id/shot', (req, res) => {
    const { daily, board, player } = req
    if (!daily) return res.sendStatus(404)
    const { ticket, turn, input } = req.body || {}
    const response = transaction(db, () => {
      const game = gameFor(board, player.id)
      if (!game || game.ticket !== ticket) return
      if (game.round.turn === turn + 1 && game.last) return game
      if (game.result || turn !== game.round.turn || !Number.isFinite(input?.timing)) return
      if (!dailySwing(daily.course, game, input)) return
      if (game.round.stage === 'card') {
        const result = dailyHoleResult(daily, game)
        game.result = record(board, player.id, result.score)
        recordHole(rankedHole('daily', 0, daily).key, player, result)
        nextHole(daily.course, game.round)
      }
      save(board, player.id, game)
      return game
    })
    if (!response) return expired(res)
    res.json(publicGame(response))
  })
  router.post('/:id/finish', (req, res) => {
    const { board, player } = req
    if (req.daily) return expired(res)
    const ticket = req.body?.ticket
    const course = courses.get(board)
    const snapshot = gameFor(board, player.id)
    if (!snapshot || snapshot.ticket !== ticket) return expired(res)
    const evalResult = evaluateFinishSubmission(snapshot, course, req.body?.shots, req.body?.score)
    if (!evalResult.ok)
      return res.status(evalResult.status).json({ error: evalResult.error, code: evalResult.code })
    if (evalResult.idempotent && snapshot.result) return res.json(snapshot.result)
    const expectedRevision = snapshot.revision ?? null
    const outcome = transaction(db, () => {
      if (!query('SELECT id FROM players WHERE id=? AND token=?').get(player.id, player.token))
        return { status: 401, body: { error: 'Open rankings and sign in again.', code: 'auth' } }
      const fresh = gameFor(board, player.id)
      if (!fresh || fresh.ticket !== ticket)
        return { status: 409, body: { error: 'Round expired. Reopen the board.', code: 'expired' } }
      if (fresh.result) {
        const recheck = evaluateFinishSubmission(fresh, course, req.body?.shots, req.body?.score)
        if (!recheck.ok) return { status: recheck.status, body: { error: recheck.error, code: recheck.code } }
        return { status: 200, body: fresh.result }
      }
      if ((fresh.revision ?? null) !== expectedRevision) {
        return {
          status: 409,
          body: { error: 'This round changed in another tab. Reopen the board.', code: 'conflict' },
        }
      }
      const prevCompleted = fresh.completedHoles ?? 0
      fresh.holeShots = evalResult.holeShots
      fresh.completedHoles = course.holes.length
      fresh.finalScore = evalResult.score
      fresh.done = true
      fresh.revision = secret()
      fresh.result = record(board, player.id, evalResult.score)
      // B4: Atomically populate any individual-hole leaderboard records not yet checkpointed.
      for (let h = prevCompleted; h < course.holes.length; h++) {
        const entry = rankedHole(board, h)
        if (entry && evalResult.holeResults?.[h]) {
          recordHole(entry.key, player, evalResult.holeResults[h])
        }
      }
      save(board, player.id, fresh)
      return { status: 200, body: fresh.result }
    })
    res.status(outcome.status).json(outcome.body)
  })
  // Reject bad request bodies with a JSON error instead of Express's default
  // handler, which logs a stack trace for every malformed client request.
  router.use((err, req, res, next) => {
    if (res.headersSent || !(err.status >= 400 && err.status < 500)) return next(err)
    res.status(err.status).json({
      error: err.type === 'entity.too.large' ? 'Request is too large.' : 'Invalid request.',
    })
  })
  return router
}
