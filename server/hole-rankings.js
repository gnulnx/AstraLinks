import { rankedCourses, practiceRoute } from '../src/golf/course.js'
import { newRound, nextHole, takeShot } from '../src/golf/round.js'

const maxStrokes = 12
const maxClips = 27
const maxClipBytes = 32 * 1024
const encoder = new TextEncoder()

// Full rounds and the Daily Hole share the same boards as the physical nines.
export function rankedHole(id, index, daily) {
  if (!Number.isInteger(index) || index < 0) return
  const hole = (daily?.course || rankedCourses.get(id))?.holes[index]
  if (!hole) return
  if (daily) return { key: 'tideline:' + daily.index, hole }
  if (rankedCourses.get(id).holes.length === 18) {
    return { key: practiceRoute(hole.layout) + ':' + (index % 9), hole }
  }
  return { key: id + ':' + index, hole }
}

export function queryHoleIndex(value) {
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN
}

export function betterHighlight(best, shot) {
  const quality = shot?.highlight?.quality
  if (!Number.isFinite(quality) || (best && quality <= best.quality)) return best
  const clip = JSON.stringify(shot)
  return encoder.encode(clip).length <= maxClipBytes ? { quality, clip } : best
}

export function replayHole(hole, wind, shots) {
  if (!wind || !Array.isArray(shots) || shots.length > maxStrokes) return
  const course = { holes: [hole] }
  const round = { ...newRound(course), wind }
  let highlight
  for (const input of shots) {
    if (!Number.isFinite(input?.timing)) return
    const shot = takeShot(course, round, input)
    if (!shot) return
    highlight = betterHighlight(highlight, shot)
  }
  if (round.stage === 'card') return { score: round.players[0].scores[0], wind, highlight }
}

export function dailySwing(course, game, input) {
  const { ball, strokes } = game.round.players[0]
  const shot = takeShot(course, game.round, input)
  if (!shot) return false
  const { aim, club, power, timing, spin } = input
  game.last = { aim, club, power, timing, spin }
  const better = betterHighlight(game.highlight, shot)
  if (better !== game.highlight)
    game.highlight = { quality: better.quality, input: game.last, ball, strokes }
  return true
}

export function dailyHoleResult(daily, game) {
  const score = game.round.players[0].scores[0]
  const { highlight: candidate } = game
  delete game.highlight
  let highlight
  if (candidate) {
    const round = { ...newRound(daily.course), wind: daily.wind }
    const { ball, strokes, input } = candidate
    Object.assign(round.players[0], { ball, strokes })
    highlight = betterHighlight(undefined, takeShot(daily.course, round, input))
  }
  return { score, wind: daily.wind, highlight }
}

export function sanitizeShot(input) {
  return {
    ...(input.trainMs !== undefined && { trainMs: input.trainMs }),
    aim: input.aim,
    club: input.club,
    power: input.power,
    timing: input.timing,
    spin: input.spin ?? 'none',
  }
}

export function shotsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i],
      y = b[i]
    if (
      !x ||
      !y ||
      x.aim !== y.aim ||
      x.club !== y.club ||
      x.power !== y.power ||
      x.timing !== y.timing ||
      x.trainMs !== y.trainMs ||
      (x.spin ?? 'none') !== (y.spin ?? 'none')
    )
      return false
  }
  return true
}

export function splitAndReplayRanked(course, winds, shots) {
  if (
    !course ||
    !Array.isArray(winds) ||
    winds.length !== course.holes.length ||
    !Array.isArray(shots) ||
    shots.length > maxStrokes * course.holes.length
  )
    return null
  const round = newRound(course)
  const holeShots = []
  const holeResults = []
  let current = []
  let highlight
  for (const raw of shots) {
    if (!raw || !Number.isFinite(raw.timing)) return null
    const holeIdx = round.hole
    round.wind = winds[holeIdx]
    const clean = sanitizeShot(raw)
    const shot = takeShot(course, round, clean)
    if (!shot) return null
    highlight = betterHighlight(highlight, shot)
    current.push(clean)
    if (round.stage === 'card') {
      holeShots.push(current)
      holeResults.push({
        index: holeIdx,
        score: round.players[0].scores[holeIdx],
        wind: winds[holeIdx],
        highlight,
      })
      current = []
      highlight = undefined
      nextHole(course, round)
    }
  }
  if (round.stage !== 'finished' || holeShots.length !== course.holes.length) return null
  return {
    score: round.players[0].scores.reduce((a, b) => a + b, 0),
    holeShots,
    holeResults,
  }
}

export function evaluateHoleSubmission(game, course, hole, index, shots) {
  if (!Array.isArray(shots) || shots.length > maxStrokes) {
    return { ok: false, status: 422, code: 'invalid', error: 'Hole could not be verified.' }
  }
  const cleanShots = []
  for (const input of shots) {
    if (!input || !Number.isFinite(input.timing)) {
      return { ok: false, status: 422, code: 'invalid', error: 'Hole could not be verified.' }
    }
    cleanShots.push(sanitizeShot(input))
  }
  const result = replayHole(hole.hole, game.winds?.[index], cleanShots)
  if (!result) {
    return { ok: false, status: 422, code: 'invalid', error: 'Hole could not be verified.' }
  }
  const finished = Boolean(game.done || game.result)
  const existing = Array.isArray(game.holeShots) ? game.holeShots[index] : undefined
  if (finished) {
    if (existing && shotsEqual(existing, cleanShots)) {
      return {
        ok: true,
        idempotent: true,
        finished: true,
        result,
        completedHoles: game.completedHoles ?? course.holes.length,
      }
    }
    return { ok: false, status: 409, code: 'finished', error: 'Round already finished.' }
  }
  const expected = game.completedHoles ?? 0
  if (index < expected) {
    if (existing && shotsEqual(existing, cleanShots)) {
      return { ok: true, idempotent: true, finished: false, result, completedHoles: expected }
    }
    return {
      ok: false,
      status: 409,
      code: 'conflict',
      error: 'Hole already completed with different shots.',
    }
  }
  if (index > expected) {
    return {
      ok: false,
      status: 409,
      code: 'out_of_order',
      error: 'Previous hole must be saved before submitting this hole.',
      completedHoles: expected,
    }
  }
  return {
    ok: true,
    idempotent: false,
    finished: false,
    result,
    cleanShots,
    nextCompletedHoles: expected + 1,
  }
}

export function evaluateFinishSubmission(game, course, shots, expectedScore) {
  const replayed = splitAndReplayRanked(course, game.winds, shots)
  if (!replayed || replayed.score !== expectedScore) {
    return { ok: false, status: 422, code: 'invalid', error: 'Score could not be verified.' }
  }
  const checkedCount = game.completedHoles ?? 0
  for (let h = 0; h < checkedCount; h++) {
    if (!Array.isArray(game.holeShots?.[h]) || !shotsEqual(replayed.holeShots[h], game.holeShots[h])) {
      return {
        ok: false,
        status: 409,
        code: 'conflict',
        error: 'Submitted round does not match previously verified holes.',
      }
    }
  }
  if (game.done || game.result) {
    // B1: Legacy finished rows lacking complete verified holeShots history cannot prove
    // shot equality; reject retries explicitly instead of accepting conflicting histories.
    const hasCompleteHistory =
      Array.isArray(game.holeShots) &&
      game.holeShots.length === course.holes.length &&
      game.holeShots.every((hs, h) => Array.isArray(hs) && shotsEqual(replayed.holeShots[h], hs))
    const scoreMatches = game.finalScore === undefined || game.finalScore === replayed.score
    if (!hasCompleteHistory || !scoreMatches) {
      return {
        ok: false,
        status: 409,
        code: 'finished',
        error: 'Round already finished.',
      }
    }
    return {
      ok: true,
      idempotent: true,
      score: replayed.score,
      holeShots: replayed.holeShots,
      holeResults: replayed.holeResults,
    }
  }
  return {
    ok: true,
    idempotent: false,
    score: replayed.score,
    holeShots: replayed.holeShots,
    holeResults: replayed.holeResults,
  }
}

export function checkpointHole(game, index, cleanShots) {
  const expected = game.completedHoles ?? 0
  if (game.done || game.result || index !== expected || !Array.isArray(cleanShots)) return false
  const holeShots = Array.isArray(game.holeShots) ? game.holeShots.slice(0, expected) : []
  holeShots.push(cleanShots)
  game.holeShots = holeShots
  game.completedHoles = expected + 1
  return true
}

export function activeRankedSummary(game, course, includeTicket = false) {
  if (!game || game.done || game.result) return null
  return {
    completedHoles: game.completedHoles ?? 0,
    holes: course.holes.length,
    ...(includeTicket ? { ticket: game.ticket } : {}),
  }
}

export function publicGame(game) {
  const { highlight, holeShots, revision, finalScore, ...response } = game
  if (Array.isArray(holeShots)) {
    response.shots = holeShots.flat()
    response.completedHoles = game.completedHoles ?? holeShots.length
  }
  return response
}

export const holeRows = `SELECT name, score, rank() OVER (ORDER BY score) AS rank
  FROM hole_scores JOIN players ON players.id=player WHERE hole=?
  ORDER BY score, lower(name) LIMIT 5`
export const holeCounts = `SELECT score, count(*) AS count FROM hole_scores
  WHERE hole=? GROUP BY score`
export const holePersonal = `SELECT name,s.score,
  1+(SELECT count(*) FROM hole_scores WHERE hole=s.hole AND score<s.score) AS rank
  FROM hole_scores s JOIN players ON players.id=s.player WHERE s.hole=? AND s.player=?`

export function holeBoard(rows, totals, player, personal) {
  const counts = Array(maxStrokes + 1).fill(0)
  for (const { score, count } of totals) counts[score] = count
  return { rows, counts, name: player?.name, personal: personal || undefined }
}

export function holeWrites(hole, player, { score, wind, highlight }, guard) {
  const where = guard ? 'WHERE EXISTS (' + guard.statement + ')' : 'WHERE true'
  const values = guard?.values || []
  const writes = [
    {
      statement: `INSERT INTO hole_scores(hole,player,score) SELECT ?,?,? ${where}
      ON CONFLICT(hole,player) DO UPDATE SET score=excluded.score WHERE excluded.score<hole_scores.score`,
      values: [hole, player, score, ...values],
    },
  ]
  if (highlight) {
    writes.push({
      statement: `INSERT INTO top_shots(hole,player,quality,wind,shot) SELECT ?,?,?,?,? ${where}
      ON CONFLICT(hole) DO UPDATE SET player=excluded.player,quality=excluded.quality,
      wind=excluded.wind,shot=excluded.shot WHERE excluded.quality>top_shots.quality`,
      values: [hole, player, highlight.quality, JSON.stringify(wind), highlight.clip, ...values],
    })
  }
  return writes
}

export const topShots = `SELECT hole,wind,shot,name FROM top_shots
  JOIN players ON players.id=player ORDER BY quality DESC,hole LIMIT ${maxClips}`

export function topShotReel(rows) {
  return rows.map(({ hole, wind, shot, name }) => {
    const [id, index] = hole.split(':')
    return { id, index: Number(index), wind: JSON.parse(wind), shot: JSON.parse(shot), name }
  })
}
