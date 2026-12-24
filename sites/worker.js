import { dailyHole } from '../src/golf/daily.js'
import { rankedCourses as courses } from '../src/golf/course.js'
import { newRound, nextHole, newWind } from '../src/golf/round.js'
import { replay, handleError } from '../src/golf/verification.js'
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
} from '../server/hole-rankings.js'

const hex = (data) =>
  Array.from(new Uint8Array(data), (n) => n.toString(16).padStart(2, '0')).join('')
const secret = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)))
const digest = async (key) =>
  hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const fail = (msg, status = 400, extra = undefined) =>
  reply(extra ? { error: msg, ...extra } : { error: msg }, status)
const expired = () => fail('Round expired. Reopen the board.', 409, { code: 'expired' })
const week = 7 * 86400000

// Soft limits per running Worker. The database also checks the round revision
// so two tabs cannot commit two different outcomes for the same turn.
const limits = new Map()
let resetAt = 0
function limited(request, route) {
  const now = Date.now()
  if (now >= resetAt) {
    limits.clear()
    resetAt = now + 60000
  }
  const profile = route === 'players' || route === 'recover'
  const key =
    (request.headers.get('cf-connecting-ip') || 'unknown') + (profile ? '/profile' : '/round')
  const n = (limits.get(key) || 0) + 1
  limits.set(key, n)
  return n > (profile ? 10 : 120)
}

export async function rankings(request, db, route) {
  const write = request.method === 'POST'
  if (!write && request.method !== 'GET') return fail('Unsupported method', 405)
  let body
  if (write) {
    if (!request.headers.get('content-type')?.startsWith('application/json'))
      return fail('Expected JSON', 415)
    if (Number(request.headers.get('content-length')) > 32768)
      return fail('Scorecard too large', 413)
    if (limited(request, route)) return fail('Try again in a minute.', 429)
    const raw = await request.text()
    if (raw.length > 32768) return fail('Scorecard too large', 413)
    try {
      body = JSON.parse(raw)
    } catch {
      return fail('Invalid request')
    }
    if (!body || typeof body !== 'object') return fail('Invalid request')
  }
  const sql = (statement, ...values) => db.prepare(statement).bind(...values)
  if (!write && route === 'top-shots') {
    const { results } = await sql(topShots).all()
    return reply(topShotReel(results))
  }
  if (write && route === 'players') {
    const error = handleError(body.name)
    if (error) return fail(error)
    const token = secret()
    const row = await sql(
      'INSERT OR IGNORE INTO players(name,normalized,token) VALUES(?,?,?) RETURNING name',
      body.name,
      body.name.toLowerCase(),
      await digest(token),
    ).first()
    return row
      ? reply({ name: row.name, token }, 201)
      : fail('That nickname is taken. Try another.', 409)
  }
  if (write && route === 'recover') {
    const token = secret()
    const code = String(body.code || '')
      .trim()
      .toLowerCase()
    const row = await sql(
      'UPDATE players SET token=?, recovery=NULL WHERE recovery=? RETURNING name',
      await digest(token),
      await digest(code),
    ).first()
    return row
      ? reply({ token, name: row.name })
      : fail('Invalid or already used recovery code.', 401)
  }
  const token = request.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
  const key = token && (await digest(token))
  const player = key && (await sql('SELECT id,name FROM players WHERE token=?', key).first())
  if (write && !player) return fail('Restore your player on the leaderboard.', 401)
  if (write && route === 'backup') {
    const code = secret(16)
    await sql('UPDATE players SET recovery=? WHERE id=?', await digest(code), player.id).run()
    return reply({ code })
  }
  if (write && route === 'delete' && body.confirm === player.name) {
    await db.batch([
      sql(
        'DELETE FROM rounds WHERE player=? AND EXISTS (SELECT 1 FROM players WHERE id=? AND token=?)',
        player.id,
        player.id,
        key,
      ),
      sql('DELETE FROM players WHERE id=? AND token=?', player.id, key),
    ])
    return reply({ removed: true })
  }
  const [id, action, extra] = route.split('/')
  const daily = id === 'daily' ? dailyHole() : null
  const board = daily?.date || id
  const course = daily?.course || courses.get(id)
  if (!course || extra !== undefined || (!write && action && action !== 'hole'))
    return fail('Unknown board', 404)
  const index = write ? body.index : queryHoleIndex(new URL(request.url).searchParams.get('index'))
  const hole = action === 'hole' && rankedHole(id, index, daily)
  if (action === 'hole' && (!hole || (write && daily))) return fail('Unknown hole.', 404)
  const holeReads = () => [
    sql(holeRows, hole.key),
    sql(holeCounts, hole.key),
    ...(player ? [sql(holePersonal, hole.key, player.id)] : []),
  ]
  const holeReply = ([rows, counts, personal]) =>
    reply(holeBoard(rows.results, counts.results, player, personal?.results[0]))
  if (!write && hole) return holeReply(await db.batch(holeReads()))
  // A competing start, swing or deletion must not be able to commit a stale replay.
  const guardRound = (condition, ...values) => ({
    statement: `SELECT 1 FROM rounds r JOIN players p ON p.id=r.player
      WHERE r.board=? AND r.player=? AND ${condition} AND p.token=?`,
    values: [board, player.id, ...values, key],
  })
  const writeHole = (which, result, guard) =>
    holeWrites(which.key, player.id, result, guard).map(({ statement, values }) => sql(statement, ...values))
  const best = () =>
    sql(
      `SELECT name,score,1+(SELECT count(*) FROM rounds WHERE board=r.board AND score<r.score) AS rank
    FROM rounds r JOIN players ON players.id=r.player WHERE board=? AND player=? AND score IS NOT NULL`,
      board,
      player.id,
    ).first()
  const get = () =>
    sql(
      'SELECT game,revision,score,updated FROM rounds WHERE board=? AND player=? AND updated>?',
      board,
      player.id,
      Date.now() - week,
    ).first()
  const getAny = () =>
    sql(
      'SELECT game,revision,score,updated FROM rounds WHERE board=? AND player=?',
      board,
      player.id,
    ).first()
  if (!write) {
    const { results: rows } = await sql(
      `SELECT name,score,rank() OVER (ORDER BY score) AS rank FROM rounds
      JOIN players ON players.id=player WHERE board=? AND score IS NOT NULL ORDER BY score,normalized LIMIT 50`,
      board,
    ).all()
    const personal = player && (await best())
    const currentRow = player && (await get())
    const existingGame = currentRow ? JSON.parse(currentRow.game) : null
    const active = daily && player && !personal && Boolean(existingGame)
    const activeRound = !daily ? activeRankedSummary(existingGame, course, true) : null
    return reply({
      name: player?.name,
      personal,
      rows,
      date: daily?.date,
      active: Boolean(active),
      ...(!daily && player ? { activeRound: activeRound || null } : {}),
    })
  }
  if (action === 'start') {
    if (daily && body.date !== board) return expired()
    if (daily) {
      const game = { id, ticket: secret(), winds: [daily.wind], date: board, round: { ...newRound(course), wind: daily.wind } }
      const row = await sql(
        `INSERT INTO rounds(board,player,revision,updated,game)
        SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM players WHERE id=? AND token=?)
        ON CONFLICT(board,player) DO NOTHING RETURNING game`,
        board,
        player.id,
        secret(),
        Date.now(),
        JSON.stringify(game),
        player.id,
        key,
      ).first()
      if (!row) {
        const stillAuth = await sql('SELECT id FROM players WHERE id=? AND token=?', player.id, key).first()
        if (!stillAuth) return fail('Open rankings and sign in again.', 401, { code: 'auth' })
      }
      const existing = row || (await get())
      if (!existing) return fail('Open rankings and sign in again.', 401, { code: 'auth' })
      const started = JSON.parse(existing.game)
      if (started.done) started.result = { ...(await best()), improved: started.improved }
      return reply(publicGame(started))
    }
    const existingRow = await getAny()
    const now = Date.now()
    const parsed = existingRow ? JSON.parse(existingRow.game) : null
    const unexpired = Boolean(existingRow && existingRow.updated > now - week)
    const hasActive = Boolean(unexpired && parsed && !parsed.done && !parsed.result)
    if (body.resume === true) {
      if (!hasActive) return fail('No active ranked round to resume.', 409, { code: 'expired', name: player.name })
      return reply({ ...publicGame(parsed), name: player.name })
    }
    const discardTicket = typeof body.discardTicket === 'string' ? body.discardTicket : null
    if (hasActive && discardTicket !== parsed.ticket) {
      return fail('An active ranked round is already in progress on this course.', 409, {
        code: 'active_round',
        activeRound: activeRankedSummary(parsed, course, true),
      })
    }
    const game = { id, ticket: secret(), winds: course.holes.map(newWind) }
    const nextRevision = secret()
    if (!existingRow) {
      // H9: Guard initial round insertion with current player/token check at commit time.
      const inserted = await sql(
        `INSERT INTO rounds(board,player,revision,updated,game)
        SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM players WHERE id=? AND token=?)
        ON CONFLICT(board,player) DO NOTHING RETURNING game`,
        board,
        player.id,
        nextRevision,
        now,
        JSON.stringify(game),
        player.id,
        key,
      ).first()
      if (!inserted) {
        const stillAuth = await sql('SELECT id FROM players WHERE id=? AND token=?', player.id, key).first()
        if (!stillAuth) return fail('Open rankings and sign in again.', 401, { code: 'auth' })
        const raced = await get()
        const racedGame = raced ? JSON.parse(raced.game) : null
        if (racedGame && !racedGame.done && !racedGame.result) {
          return fail('An active ranked round is already in progress on this course.', 409, {
            code: 'active_round',
            activeRound: activeRankedSummary(racedGame, course, true),
          })
        }
        return fail('This round changed in another tab. Reopen the board.', 409, { code: 'conflict' })
      }
      return reply({ ...publicGame(JSON.parse(inserted.game)), name: player.name })
    }
    const replaced = hasActive
      ? await sql(
          `UPDATE rounds SET revision=?,updated=?,game=?
          WHERE board=? AND player=? AND revision=? AND json_extract(game,'$.ticket')=?
          AND EXISTS (SELECT 1 FROM players WHERE id=rounds.player AND token=?) RETURNING game`,
          nextRevision,
          now,
          JSON.stringify(game),
          board,
          player.id,
          existingRow.revision,
          discardTicket,
          key,
        ).first()
      : await sql(
          `UPDATE rounds SET revision=?,updated=?,game=?
          WHERE board=? AND player=? AND revision=?
          AND EXISTS (SELECT 1 FROM players WHERE id=rounds.player AND token=?) RETURNING game`,
          nextRevision,
          now,
          JSON.stringify(game),
          board,
          player.id,
          existingRow.revision,
          key,
        ).first()
    if (!replaced)
      return fail('This round changed in another tab. Reopen the board.', 409, { code: 'conflict' })
    return reply({ ...publicGame(JSON.parse(replaced.game)), name: player.name })
  }
  const current = await get()
  if (action === 'discard') {
    if (daily) return fail('Daily attempts cannot be discarded.', 404)
    const { ticket } = body
    if (typeof ticket !== 'string' || !ticket) return fail('Missing round ticket.')
    const active = current && JSON.parse(current.game)
    if (!active || active.ticket !== ticket || active.done || active.result)
      return fail('That round is no longer active.', 409, { code: 'expired', name: player.name })
    // The hosted row also holds the player's best score. Expire only the game
    // and change its revision so a pending checkpoint cannot restore it.
    const discarded = await sql(
      `UPDATE rounds SET revision=?,updated=0,game='{}'
      WHERE board=? AND player=? AND revision=? AND json_extract(game,'$.ticket')=?
      AND EXISTS (SELECT 1 FROM players WHERE id=rounds.player AND token=?) RETURNING player`,
      secret(), board, player.id, current.revision, ticket, key,
    ).first()
    if (!discarded) return fail('This round changed. Reopen the board.', 409, { code: 'conflict' })
    return reply({ id, ticket, name: player.name, discarded: true })
  }
  if (!current) return expired()
  const game = JSON.parse(current.game)
  if (game.ticket !== body.ticket) return expired()
  if (hole) {
    const evalResult = evaluateHoleSubmission(game, course, hole, index, body.shots)
    if (!evalResult.ok) {
      return fail(evalResult.error, evalResult.status, {
        code: evalResult.code,
        ...(evalResult.completedHoles !== undefined ? { completedHoles: evalResult.completedHoles } : {}),
      })
    }
    if (evalResult.idempotent) {
      if (evalResult.finished) {
        // Legitimate delayed retry matching the finished round's verified hole shots.
        const guard = guardRound("json_extract(r.game,'$.ticket')=?", body.ticket)
        const writes = writeHole(hole, evalResult.result, guard)
        const [active, ...results] = await db.batch([
          sql(guard.statement, ...guard.values),
          ...writes,
          ...holeReads(),
        ])
        if (!active.results.length) return expired()
        const [rows, counts, personal] = results.slice(writes.length)
        return reply({
          ...holeBoard(rows.results, counts.results, player, personal?.results[0]),
          checkpoint: {
            index,
            completedHoles: evalResult.completedHoles,
            holes: course.holes.length,
            acknowledged: true,
          },
        })
      }
      // H9: Verify authenticated player, ticket, and revision inside the duplicate-ack batch.
      const activeGuard = guardRound(
        "r.revision=? AND json_extract(r.game,'$.ticket')=?",
        current.revision,
        body.ticket,
      )
      const [stillActive, rows, counts, personal] = await db.batch([
        sql(activeGuard.statement, ...activeGuard.values),
        ...holeReads(),
      ])
      if (!stillActive.results.length) {
        const stillAuth = await sql('SELECT id FROM players WHERE id=? AND token=?', player.id, key).first()
        if (!stillAuth) return fail('Open rankings and sign in again.', 401, { code: 'auth' })
        return fail('This round changed in another tab. Reopen the board.', 409, { code: 'conflict' })
      }
      return reply({
        ...holeBoard(rows.results, counts.results, player, personal?.results[0]),
        checkpoint: {
          index,
          completedHoles: evalResult.completedHoles,
          holes: course.holes.length,
          acknowledged: true,
        },
      })
    }
    if (!checkpointHole(game, index, evalResult.cleanShots)) {
      return fail('This round changed in another tab. Reopen the board.', 409, { code: 'conflict' })
    }
    const nextRevision = secret()
    const updateRound = sql(
      `UPDATE rounds SET revision=?,updated=?,game=?
      WHERE board=? AND player=? AND revision=? AND json_extract(game,'$.ticket')=?
      AND EXISTS (SELECT 1 FROM players WHERE id=rounds.player AND token=?) RETURNING player`,
      nextRevision,
      Date.now(),
      JSON.stringify(game),
      board,
      player.id,
      current.revision,
      body.ticket,
      key,
    )
    // Couple hole leaderboard writes to the exact new revision so checkpoint and
    // hole standings commit together or neither commits.
    const guard = guardRound('r.revision=?', nextRevision)
    const writes = writeHole(hole, evalResult.result, guard)
    const [updated, ...results] = await db.batch([updateRound, ...writes, ...holeReads()])
    if (!updated.results.length) {
      return fail('This round changed in another tab. Reopen the board.', 409, { code: 'conflict' })
    }
    const [rows, counts, personal] = results.slice(writes.length)
    return reply({
      ...holeBoard(rows.results, counts.results, player, personal?.results[0]),
      checkpoint: {
        index,
        completedHoles: evalResult.nextCompletedHoles,
        holes: course.holes.length,
        acknowledged: true,
      },
    })
  }
  let score
  let dailyResult
  let finishEval
  let prevCompletedHoles = 0
  if (daily && action === 'shot') {
    if (game.last && game.round.turn === body.turn + 1) {
      if (game.done) game.result = { ...(await best()), improved: true }
      return reply(publicGame(game))
    }
    const input = body.input
    if (game.done || game.round.turn !== body.turn || !Number.isFinite(input?.timing))
      return expired()
    if (!dailySwing(course, game, input)) return fail('Invalid swing', 422, { code: 'invalid' })
    if (game.round.stage === 'card') {
      dailyResult = dailyHoleResult(daily, game)
      score = dailyResult.score
      nextHole(course, game.round)
    }
  } else if (!daily && action === 'finish') {
    finishEval = evaluateFinishSubmission(game, course, body.shots, body.score)
    if (!finishEval.ok) return fail(finishEval.error, finishEval.status, { code: finishEval.code })
    if (finishEval.idempotent && game.done) return reply({ ...(await best()), improved: game.improved })
    prevCompletedHoles = game.completedHoles ?? 0
    score = finishEval.score
    game.holeShots = finishEval.holeShots
    game.completedHoles = course.holes.length
    game.finalScore = score
  } else return fail('Invalid action', 404, { code: 'invalid' })
  game.done = Boolean(score)
  game.improved = game.done && (current.score === null || score < current.score)
  const revision = secret()
  const update = sql(
    `UPDATE rounds SET revision=?,updated=?,game=?,score=?
    WHERE board=? AND player=? AND revision=?
    AND EXISTS (SELECT 1 FROM players WHERE id=rounds.player AND token=?) RETURNING player`,
    revision,
    Date.now(),
    JSON.stringify(game),
    game.improved ? score : current.score,
    board,
    player.id,
    current.revision,
    key,
  )
  let updated
  if (dailyResult) {
    const guard = guardRound('r.revision=?', revision)
    const writes = writeHole(rankedHole('daily', 0, daily), dailyResult, guard)
    const [result] = await db.batch([update, ...writes])
    updated = result.results[0]
  } else if (finishEval?.holeResults) {
    // B4: Atomically populate any uncheckpointed individual-hole leaderboard entries in the finish batch.
    const guard = guardRound('r.revision=?', revision)
    const holeWriteStatements = []
    for (let h = prevCompletedHoles; h < course.holes.length; h++) {
      const entry = rankedHole(id, h)
      if (entry && finishEval.holeResults[h]) {
        holeWriteStatements.push(...writeHole(entry, finishEval.holeResults[h], guard))
      }
    }
    const [result] = await db.batch([update, ...holeWriteStatements])
    updated = result.results[0]
  } else updated = await update.first()
  if (!updated)
    return fail('This round changed in another tab. Reopen the board.', 409, { code: 'conflict' })
  if (game.done) game.result = { ...(await best()), improved: game.improved }
  return reply(daily ? publicGame(game) : game.result)
}

export default {
  async fetch(request, env) {
    const { pathname, origin } = new URL(request.url)
    const prefix = '/api/rankings/'
    if (pathname.startsWith(prefix)) return rankings(request, env.DB, pathname.slice(prefix.length))
    if (pathname === '/' || pathname === '/index.html') {
      const html = __CLUBHOUSE_HTML__.replaceAll(
        'content="/art/astralinks.jpg"',
        'content="' + origin + '/art/astralinks.jpg"',
      )
      return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' },
      })
    }
    if (pathname === '/socket') return new Response('Not found', { status: 404 })
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 })
  },
}
