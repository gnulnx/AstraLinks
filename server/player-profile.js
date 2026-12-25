import { rankedCourses } from '../src/golf/course.js'
import { defaultGolfer } from '../src/golf/roster.js'

// The hosted database keeps bests beside the live round. Only read posted
// scores on permanent boards. A tie has the same rank as on the leaderboard.
export const profileBoards = [...rankedCourses.keys()]
function query(table) {
  return `SELECT p.name, p.golfer, s.board, s.score,
    1 + (SELECT count(*) FROM ${table} r WHERE r.board=s.board AND r.score<s.score) AS rank
    FROM players p LEFT JOIN ${table} s ON s.player=p.id AND s.score IS NOT NULL
      AND s.board IN (${profileBoards.map(() => '?').join(',')})
    WHERE p.token=? ORDER BY s.board`
}
export const hostedProfile = query('rounds')
export const localProfile = query('scores')
export const updateGolfer = 'UPDATE players SET golfer=? WHERE token=? RETURNING name,golfer'

export function playerProfile(rows) {
  if (!rows.length) return null
  return {
    name: rows[0].name,
    golfer: rows[0].golfer ?? defaultGolfer,
    bests: rows.filter((row) => row.board).map(({ board, score, rank }) => ({ board, score, rank })),
  }
}
