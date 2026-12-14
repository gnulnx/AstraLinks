import { rankedCourses, tideline } from '../src/golf/course.js'
import { newRound, takeShot } from '../src/golf/round.js'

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
  if (id === 'full') {
    const front = tideline.holes.length
    return { key: index < front ? 'tideline:' + index : 'back:' + (index - front), hole }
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
    aim: input.aim,
    club: input.club,
    power: input.power,
    timing: input.timing,
    spin: input.spin ?? 'none',
  }
}

export function checkpointHole(game, index, shots) {
  if (!game || game.done || game.result) return false
  const expected = game.completedHoles ?? 0
  if (index !== expected || !Array.isArray(shots)) return false
  const holeShots = Array.isArray(game.holeShots) ? game.holeShots.slice(0, expected) : []
  holeShots.push(shots.map(sanitizeShot))
  game.holeShots = holeShots
  game.completedHoles = expected + 1
  return true
}

export function activeRankedSummary(game, course) {
  if (!game || game.done || game.result) return null
  return {
    completedHoles: game.completedHoles ?? 0,
    holes: course.holes.length,
  }
}

export function publicGame(game) {
  const { highlight, holeShots, ...response } = game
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
