import { Router, json } from 'express'
import { randomBytes, createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { newRound, nextHole, takeShot, newWind } from '../src/golf/round.js'
import { tideline, coastalNine } from '../src/golf/course.js'

const courses = new Map([
  ['tideline', tideline],
  ['stock', coastalNine],
])
const secret = () => randomBytes(32).toString('hex')
const digest = (key) => createHash('sha256').update(key).digest('hex')

// Recompute the score from the issued winds and the actual swing inputs.
// No course geometry, hole totals or player identity are taken from the scorecard.
function replay(course, winds, shots) {
  if (!Array.isArray(shots) || shots.length > 12 * course.holes.length) return
  const round = newRound(course)
  for (const shot of shots) {
    round.wind = winds[round.hole]
    if (!shot || !Number.isFinite(shot.timing) || !takeShot(course, round, shot)) return
    if (round.stage === 'card') nextHole(course, round)
  }
  if (round.stage === 'finished') return round.players[0].scores.reduce((a, b) => a + b, 0)
}

export function rankings(directory) {
  const router = Router()
  const path = join(directory, 'players.json')
  let players = []
  try {
    players = JSON.parse(readFileSync(path, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  // Single-process local host. Replace the file atomically after each personal best.
  function save(next) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(path + '.tmp', JSON.stringify(next), { mode: 0o600 })
    renameSync(path + '.tmp', path)
    players = next
  }
  const rounds = new Map()
  function standings(id, key) {
    const me = players.find((p) => p.key === key)
    let rank = 0,
      last
    const rows = players
      .filter((p) => p.best[id])
      .sort((a, b) => a.best[id] - b.best[id] || a.name.localeCompare(b.name))
      .map((p, i) => {
        const score = p.best[id]
        if (last !== score) rank = i + 1
        last = score
        return { rank, name: p.name, score }
      })
    return {
      name: me?.name,
      rows: rows.slice(0, 50),
      personal: rows.find((r) => r.name === me?.name),
    }
  }
  router.use(json({ limit: '32kb' }))
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method === 'POST' && !req.is('application/json')) return res.sendStatus(415)
    req.key = digest(req.get('authorization')?.replace(/^Bearer /, '') || '')
    next()
  })
  router.post('/players', (req, res) => {
    const name = req.body?.name
    if (typeof name !== 'string' || !/^[A-Za-z0-9_]{3,16}$/.test(name))
      return res.status(400).json({ error: 'Use 3–16 letters, numbers or underscores.' })
    if (players.some((p) => p.name.toLowerCase() === name.toLowerCase()))
      return res.status(409).json({ error: 'That username is taken. Try another.' })
    const token = secret()
    save([...players, { name, key: digest(token), best: {} }])
    res.status(201).json({ token, name })
  })
  router.param('id', (req, res, next, id) => {
    if (!courses.has(id)) return res.sendStatus(404)
    next()
  })
  router.get('/:id', (req, res) => res.json(standings(req.params.id, req.key)))
  router.post('/:id/start', (req, res) => {
    if (!players.some((p) => p.key === req.key)) return res.sendStatus(401)
    const id = req.params.id
    const game = { id, ticket: secret(), winds: courses.get(id).holes.map(newWind) }
    rounds.set(req.key, game)
    res.json(game)
  })
  router.post('/:id/finish', (req, res) => {
    const game = rounds.get(req.key)
    if (!game || game.id !== req.params.id || game.ticket !== req.body?.ticket)
      return res.status(409).json({ error: 'Round expired. Start a fresh ranked round.' })
    if (game.result) return res.json(game.result)
    const score = replay(courses.get(game.id), game.winds, req.body.shots)
    if (!score || score !== req.body.score)
      return res.status(422).json({ error: 'Score could not be verified.' })
    const player = players.find((p) => p.key === req.key)
    const improved = score < (player.best[game.id] ?? Infinity)
    if (improved)
      save(players.map((p) => (p === player ? { ...p, best: { ...p.best, [game.id]: score } } : p)))
    game.result = { improved, ...standings(game.id, req.key).personal }
    res.json(game.result)
  })
  return router
}
