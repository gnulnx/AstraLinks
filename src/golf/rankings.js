import './rankings.css'
import { dailyHole } from './daily.js'
import { routeFor } from './highlights.js'
import { rankedCourses, holeNumber } from './course.js'
import {
  safeStorage,
  savedRanked,
  saveRanked,
  clearRanked,
  reconcileRankedResume,
  extractCompletedHoles,
  formatHoleProgress,
} from './progress.js'

const $ = (id) => document.getElementById(id)
const official = new Map([['daily', dailyHole().course], ...rankedCourses])
const key = 'astralinks.player'
let diagnostics = null

export function setRankingsDiagnostics(diag) {
  diagnostics = diag
}

export class ApiError extends Error {
  constructor(message, { kind = 'server', status = null, code = null, data = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.kind = kind
    this.status = status
    this.code = code
    this.data = data
  }
}

function classifyError(status, code) {
  if (status === 401) return 'auth'
  if (status === 409) {
    if (code === 'expired' || code === 'finished') return 'expired'
    return 'conflict'
  }
  if (status === 400 || status === 404 || status === 413 || status === 415 || status === 422) {
    return 'invalid'
  }
  return 'server'
}

function readPlayerToken() {
  try {
    return safeStorage()?.getItem(key) || null
  } catch {
    return null
  }
}

function writePlayerToken(token) {
  try {
    const storage = safeStorage()
    if (!storage) return false
    if (token) storage.setItem(key, token)
    else storage.removeItem(key)
    return true
  } catch {
    return false
  }
}

async function api(path, body) {
  const token = readPlayerToken()
  const method = body ? 'POST' : 'GET'
  const url = '/api/rankings/' + path
  const reqId = diagnostics?.beginRequest(method, url) ?? null
  let status = null
  let ok = false
  let errorTag = null
  try {
    let response
    try {
      response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      })
    } catch (err) {
      errorTag = err?.name || 'network'
      throw new ApiError('Network error. Check your connection and try again.', {
        kind: 'network',
      })
    }
    status = response.status
    let data = null
    try {
      data = await response.json()
    } catch {
      data = null
    }
    if (!response.ok || !data) {
      const code = data?.code || null
      const kind = !response.ok ? classifyError(status, code) : 'server'
      errorTag = code || kind
      throw new ApiError(data?.error || 'Rankings unavailable. Check the game server.', {
        kind,
        status,
        code,
        data,
      })
    }
    ok = true
    return data
  } finally {
    diagnostics?.endRequest(reqId, { status, ok, error: errorTag })
  }
}

export function dailyShot(game, turn, input) {
  return api('daily/shot', { ticket: game.ticket, turn, input })
}

// Persist completed ranked hole checkpoints strictly in order, independent of leaderboard UI.
export function syncRankedCheckpoints(course, game) {
  if (!game || !course || game.id === 'daily' || !game.ticket) return Promise.resolve({ ackedHoles: 0 })
  if (game._syncing) return game._syncing
  const ticket = game.ticket
  const task = (async () => {
    const completed = extractCompletedHoles(course, game.winds, game.shots)
    let acked = Number.isInteger(game.ackedHoles) ? game.ackedHoles : 0
    let lastBoard = null
    while (acked < completed.length) {
      if (game.ticket !== ticket) break
      const index = acked
      const data = await api(game.id + '/hole', {
        ticket,
        index,
        shots: completed[index],
      })
      if (game.ticket !== ticket) break
      lastBoard = data
      const serverAcked = data?.checkpoint?.completedHoles
      acked = Number.isInteger(serverAcked) ? Math.max(acked + 1, serverAcked) : acked + 1
      game.ackedHoles = acked
      saveRanked(game)
    }
    return { ackedHoles: acked, lastBoard }
  })()
  game._syncing = task.finally(() => {
    if (game._syncing === task) game._syncing = null
  })
  return game._syncing
}

function render(board, course, intro) {
  const par = course.holes.reduce((n, h) => n + h.par, 0)
  $('boardInfo').textContent =
    course.holes.length + ' holes   /   Par ' + par + '   /   Best score per player'
  const daily = board.date && dailyHole(Date.parse(board.date))
  const header = $('boardDate')
  header.textContent = daily ? 'Daily Hole  /  ' + board.date + ' UTC' : 'AstraLinks  /  All time'
  $('boardTitle').textContent = daily ? daily.hole.name : 'Leaderboard'
  if (intro) {
    header.textContent = 'Ranked round  /  ' + course.holes.length + ' holes'
    $('boardTitle').textContent = course.name
  }
  if (daily) {
    $('board').style.setProperty('--daily-art', 'url("/golf/holes/' + daily.hole.layout + '.webp")')
    $('boardInfo').textContent =
      'Par ' +
      daily.hole.par +
      '  ·  ' +
      daily.wind.mph +
      ' mph  ·  One attempt per player. Resets at midnight UTC.'
  }
  const table = document.createElement('table')
  function row(items, headerRow = false) {
    const tr = table.insertRow()
    for (const value of items) {
      const cell = document.createElement(headerRow ? 'th' : 'td')
      cell.textContent = value
      tr.append(cell)
    }
    return tr
  }
  row(['Rank', 'Player', 'Strokes', 'To par'], true)
  for (const { rank, name, score } of board.rows) {
    const diff = score - par
    const tr = row([rank, name, score, diff === 0 ? 'E' : diff > 0 ? '+' + diff : diff])
    if (name === board.name) tr.className = 'mine'
  }
  $('standings').replaceChildren(table)
  if (!board.rows.length) {
    const empty = document.createElement('div')
    empty.className = 'first-tee'
    empty.textContent = daily ? 'First on the tee' : 'Set the course record'
    const detail = document.createElement('p')
    detail.textContent = daily
      ? 'Same hole, same wind for everyone today.'
      : course.holes.length === 1
        ? 'Finish this hole in ranked play to take the first spot.'
        : 'Finish a ranked round to take the first spot.'
    empty.append(detail)
    $('standings').append(empty)
  }
  $('claim').hidden = $('handle').disabled = Boolean(board.name) || (!daily && !intro)
  $('myRank').hidden = !board.name
  const best = board.personal
  $('myRank').textContent = board.name
    ? board.name +
      '  ·  ' +
      (best ? '#' + best.rank + '  /  Best ' + best.score : 'No ranked score yet')
    : ''
  $('rankStart').hidden = Boolean(daily && best)
  $('rankStart').textContent = daily
    ? board.active
      ? 'Resume daily'
      : 'Play today’s hole'
    : board.resumable
      ? 'Resume ranked round'
      : intro
        ? 'Start ranked round'
        : 'Play ranked'
  $('rankDiscard').hidden = Boolean(daily || !board.resumable)
  $('rankDiscard').textContent = 'Start new round'
  $('backup').hidden = !board.name
  $('recover').hidden = Boolean(board.name)
  $('dailyPractice').hidden = !daily
  $('playerTools').hidden = false
}

export function rankings(menu, start, practice) {
  const dialog = $('board')
  let id,
    date,
    intro,
    needsNickname,
    playerName = null,
    resumableInfo = null,
    confirmingDiscard = false,
    revision = 0
  const status = $('boardStatus')
  const picker = $('boardHole')
  picker.onchange = () => open(id, false, picker.value)

  function busy(flag) {
    for (const el of document.querySelectorAll(
      '#boardCourses button, #rankStart, #rankDiscard, #playerTools button, #useCode',
    ))
      el.disabled = flag
  }

  function buildResumableInfo(courseId, activeRound, name) {
    if (courseId === 'daily' || !activeRound) return null
    const course = official.get(courseId)
    if (!course) return null
    const local = savedRanked(courseId, { player: name })
    const localMatches = Boolean(local && (!activeRound.ticket || local.ticket === activeRound.ticket))
    const holeIdx = localMatches
      ? local.hole
      : Math.min(course.holes.length - 1, activeRound.completedHoles ?? 0)
    return {
      label: formatHoleProgress(course, holeIdx),
      ticket: activeRound.ticket || local?.ticket || null,
      completedHoles: activeRound.completedHoles ?? 0,
      source: localMatches ? 'local' : 'server',
    }
  }

  function applyResumableUI(info, message = '') {
    resumableInfo = info
    confirmingDiscard = false
    $('rankStart').textContent = info
      ? 'Resume ranked round'
      : intro
        ? 'Start ranked round'
        : 'Play ranked'
    $('rankDiscard').hidden = !info || id === 'daily'
    $('rankDiscard').textContent = 'Start new round'
    status.textContent =
      message ||
      (info
        ? 'Active ranked round at ' + info.label + '. Resume or start a new round.'
        : '')
  }

  async function open(courseId, direct = false, selected = '') {
    intro = direct
    confirmingDiscard = false
    const version = ++revision
    const switchingCourse = id !== (official.has(courseId) ? courseId : 'tideline')
    if (switchingCourse || selected === '') resumableInfo = null
    id = official.has(courseId) ? courseId : 'tideline'
    const route = official.get(id)
    picker.hidden = intro || id === 'daily'
    picker.replaceChildren(new Option('Full course standings', ''))
    route.holes.forEach((h, i) => picker.add(new Option('Hole ' + holeNumber(route, i) + ' · ' + h.name, i)))
    picker.value = selected
    dialog.dataset.course = id
    dialog.classList.toggle('rank-intro', intro)
    dialog.classList.remove('restoring')
    dialog.scrollTop = 0
    for (const btn of $('boardCourses').children)
      btn.setAttribute('aria-pressed', String(btn.value === id))
    $('rankEntry').hidden = $('playerTools').hidden = $('recovery').hidden = $('rankDiscard').hidden = true
    $('recoveryCode').value = ''
    $('boardTitle').textContent = intro ? official.get(id).name : id === 'daily' ? 'Daily Hole' : 'Leaderboard'
    $('boardDate').textContent = 'AstraLinks'
    $('boardInfo').textContent = ''
    $('standings').replaceChildren()
    status.textContent = intro ? 'Preparing the first tee…' : 'Loading leaderboard…'
    if (!dialog.open) dialog.showModal()
    busy(false)
    try {
      const hasToken = Boolean(readPlayerToken())
      let data
      if (intro && !hasToken) {
        data = { rows: [] }
      } else if (selected === '') {
        data = await api(id)
      } else {
        // Keep active-round check consistent across course and individual-hole views (B3).
        const [holeData, courseData] = await Promise.all([
          api(id + '/hole?index=' + selected),
          hasToken ? api(id).catch(() => null) : Promise.resolve(null),
        ])
        data = { ...holeData, activeRound: courseData?.activeRound }
      }
      if (version !== revision) return
      date = data.date
      playerName = data.name || null
      needsNickname = !data.name
      if (id !== 'daily' && data.name) {
        if (data.activeRound) {
          resumableInfo = buildResumableInfo(id, data.activeRound, data.name)
        } else if (selected === '') {
          // Confirmed server has no active round for this course; prune any stale local save.
          const stale = savedRanked(id, { player: data.name })
          if (stale) clearRanked(id, { ticket: stale.ticket })
          resumableInfo = null
        }
      } else {
        resumableInfo = null
      }
      const hole = route.holes[selected]
      if (hole && data.personal && !data.rows.some((row) => row.name === data.name)) data.rows.push(data.personal)
      render({ ...data, resumable: Boolean(resumableInfo) }, hole ? { holes: [hole] } : route, intro)
      if (hole && !resumableInfo) {
        $('boardInfo').textContent = 'Par ' + hole.par + '  /  Top 5  /  Best score per player'
        $('rankStart').textContent = 'Play ranked round'
      } else if (hole) {
        $('boardInfo').textContent = 'Par ' + hole.par + '  /  Top 5  /  Best score per player'
      }
      $('rankEntry').hidden = false
      status.textContent = resumableInfo
        ? 'Active ranked round at ' + resumableInfo.label + '. Resume or start a new round.'
        : ''
      if (intro && data.name && !resumableInfo && dialog.open) await play(version, { resume: false })
    } catch (err) {
      if (version === revision) status.textContent = err.message
    }
  }

  const tabs = { tideline: 'Front 9', back: 'Back 9', full: 'Full 18' }
  for (const [value, course] of official) {
    const btn = document.createElement('button')
    btn.value = value
    btn.textContent = (official.has('full') && tabs[value]) || course.name
    btn.onclick = () => open(value)
    $('boardCourses').append(btn)
  }
  $('daily').onclick = () => open('daily')
  $('dailyPractice').onclick = () => {
    dialog.close()
    practice(dailyHole(Date.parse(date)))
  }
  $('playRanked').onclick = () => open(menu.current().id, true)
  $('rankings').onclick = () => open(menu.current().id)
  $('boardClose').onclick = () => dialog.close()
  dialog.onclose = () => {
    revision++
    $('recoveryCode').value = ''
  }
  const code = $('recoveryCode')
  function showCode(value = '') {
    dialog.classList.add('restoring')
    $('recovery').hidden = false
    $('recoveryLabel').textContent = value
      ? 'Keep this code private. Restoring signs out the old device. A new code replaces the old one.'
      : 'Enter your private recovery code'
    $('useCode').hidden = code.readOnly = Boolean(value)
    code.value = value
    code.focus()
    code.select()
  }
  $('cancelCode').onclick = () => {
    dialog.classList.remove('restoring')
    status.textContent = ''
    $('recovery').hidden = true
    code.value = ''
  }
  $('recover').onclick = () => showCode()
  $('backup').onclick = async () => {
    const version = revision
    busy(true)
    try {
      const data = await api('backup', {})
      if (version === revision) showCode(data.code)
    } catch (err) {
      if (version === revision) status.textContent = err.message
    } finally {
      if (version === revision) busy(false)
    }
  }
  $('recovery').onsubmit = async (e) => {
    e.preventDefault()
    if (code.readOnly) return
    const version = revision
    busy(true)
    try {
      const data = await api('recover', { code: code.value })
      writePlayerToken(data.token)
      clearRanked()
      if (version === revision) await open(id, intro)
    } catch (err) {
      if (version === revision) status.textContent = err.message
    } finally {
      if (version === revision) busy(false)
    }
  }
  $('rankDiscard').onclick = async () => {
    if ($('rankDiscard').disabled || !resumableInfo) return
    if (!confirmingDiscard) {
      confirmingDiscard = true
      $('rankDiscard').textContent = 'Confirm discard & start new'
      status.textContent =
        'Starting a new round replaces your unfinished ranked round (posted hole scores stay on the board). Click again to confirm or Resume to keep playing.'
      return
    }
    const discardTicket = resumableInfo.ticket
    confirmingDiscard = false
    await play(revision, { resume: false, discardTicket })
  }
  $('rankEntry').onsubmit = async (e) => {
    e.preventDefault()
    if ($('rankStart').disabled) return
    if (needsNickname && !intro && id !== 'daily') return open(id, true)
    confirmingDiscard = false
    await play(revision, { resume: Boolean(resumableInfo) })
  }

  async function play(version, { resume = false, discardTicket = null } = {}) {
    busy(true)
    status.textContent = resume ? 'Resuming ranked round…' : 'Preparing the first tee…'
    try {
      if (needsNickname) {
        const name = $('handle').value.trim()
        const player = await api('players', { name })
        writePlayerToken(player.token)
        playerName = player.name
        if (version !== revision) return
        needsNickname = false
        render({ ...player, date, rows: [] }, official.get(id), intro)
      }
      const payload =
        id === 'daily'
          ? { date }
          : resume
            ? { resume: true }
            : discardTicket
              ? { discardTicket }
              : {}
      const game = await api(id + '/start', payload)
      if (version !== revision || !dialog.open) return
      if (id === 'daily') {
        dialog.close()
        start({ ...game, shots: [] })
        return
      }
      if (resume) {
        const course = official.get(id)
        const local = savedRanked(id, { player: playerName })
        const restored = reconcileRankedResume(course, game, local)
        if (!restored) {
          if (local) clearRanked(id, { ticket: local.ticket })
          applyResumableUI(null, 'Could not restore round progress. Start a new ranked round.')
          return
        }
        dialog.close()
        const resumedGame = { ...restored.game, player: playerName, round: restored.round }
        start(resumedGame)
        if (resumedGame.shots.length) syncRankedCheckpoints(course, resumedGame).catch(() => {})
        return
      }
      if (discardTicket) clearRanked(id, { ticket: discardTicket })
      dialog.close()
      start({ ...game, player: playerName, shots: [], holeStart: 0, ackedHoles: 0 })
    } catch (err) {
      if (version !== revision) return
      if (err instanceof ApiError && err.code === 'active_round' && err.data?.activeRound) {
        applyResumableUI(
          buildResumableInfo(id, err.data.activeRound, playerName),
          'An active ranked round is already in progress (' +
            buildResumableInfo(id, err.data.activeRound, playerName).label +
            '). Resume it or confirm Start new round.',
        )
        return
      }
      if (resume && err instanceof ApiError && err.kind === 'expired') {
        const local = savedRanked(id, { player: playerName })
        if (local) clearRanked(id, { ticket: local.ticket })
        applyResumableUI(null, err.message)
        return
      }
      status.textContent = err.message
    } finally {
      if (version === revision) busy(false)
    }
  }

  open.resume = async (courseId, isCurrent = () => true) => {
    const route = official.get(courseId)
    if (!route || courseId === 'daily') return false
    const local = savedRanked(courseId)
    let game
    try {
      game = await api(courseId + '/start', { resume: true })
    } catch (err) {
      // B2: Only clear local ranked save on confirmed terminal expiration, NEVER on transient network/5xx errors.
      if (err instanceof ApiError && err.kind === 'expired' && local) {
        clearRanked(courseId, { ticket: local.ticket })
      }
      throw err
    }
    if (!isCurrent()) return false
    const restored = reconcileRankedResume(route, game, local)
    if (!restored) {
      if (local) clearRanked(courseId, { ticket: local.ticket })
      throw new ApiError('This ranked round can no longer be resumed. Start a new round from Leaderboard.', {
        kind: 'expired',
        code: 'expired',
      })
    }
    const resumedGame = {
      ...restored.game,
      player: local?.player || playerName,
      round: restored.round,
    }
    start(resumedGame)
    if (resumedGame.shots.length) syncRankedCheckpoints(route, resumedGame).catch(() => {})
    return true
  }

  return open
}

export function postScore(wrap, game, round) {
  const note = document.createElement('p')
  note.className = 'posted'
  wrap.append(note)
  const score = round.players[0].scores.reduce((a, b) => a + b, 0)
  const ticket = game.ticket
  const courseId = game.id
  async function submit() {
    note.textContent = 'Checking your score…'
    try {
      const result = await api(courseId + '/finish', {
        ticket,
        shots: game.shots,
        score,
      })
      clearRanked(courseId, { ticket })
      note.textContent =
        (result.improved ? 'Personal best!  ' : '') +
        result.name +
        '  ·  Rank #' +
        result.rank +
        '  ·  Best ' +
        result.score
    } catch (err) {
      if (err instanceof ApiError && err.kind === 'expired') {
        clearRanked(courseId, { ticket })
      }
      const retry = document.createElement('button')
      retry.textContent = 'Retry'
      retry.onclick = submit
      note.replaceChildren(err.message + ' ', retry)
    }
  }
  submit()
}

export const topShots = () => api('top-shots')

export function holeStandings(wrap, course, round, ranked) {
  const route = ranked || routeFor(course, round.hole)
  if (!route) return
  const index = ranked ? round.hole : route.index
  const scores = round.players.map((p) => p.scores[round.hole])
  const isRankedCourse = Boolean(ranked && ranked.id !== 'daily')
  const box = document.createElement('section')
  box.className = 'hole-board'
  wrap.append(box)
  async function load() {
    box.textContent = 'Loading hole standings…'
    try {
      let data
      if (isRankedCourse) {
        const synced = await syncRankedCheckpoints(course, ranked)
        data =
          synced.lastBoard && synced.ackedHoles === index + 1
            ? synced.lastBoard
            : await api(route.id + '/hole?index=' + index)
      } else {
        data = await api(route.id + '/hole?index=' + index)
      }
      const { rows, counts, name } = data
      const heading = document.createElement('strong')
      heading.textContent = 'Hole leaderboard  /  ' + counts.reduce((a, b) => a + b, 0) + ' ranked'
      box.replaceChildren(heading)
      function line(rank, player, score, highlight) {
        const row = document.createElement('div')
        if (highlight) row.className = 'current-score'
        for (const value of [rank ? '#' + rank : '–', player, score]) {
          const cell = document.createElement('span')
          cell.textContent = value
          row.append(cell)
        }
        box.append(row)
      }
      const leaders = rows.slice(0, 3).map((row) => ({ ...row }))
      scores.forEach((score, i) => {
        const mine = ranked && leaders.find((r) => r.name === name && r.score === score)
        if (mine) mine.current = true
        else {
          const rank = 1 + counts.slice(0, score).reduce((a, b) => a + b, 0)
          const label = ranked ? name + ' · This round' : scores.length > 1 ? 'Player ' + (i + 1) : 'You'
          leaders.push({ rank: rows.length ? rank : null, name: label, score, current: true })
        }
      })
      leaders.sort((a, b) => a.score - b.score)
      let separated = false
      for (const row of leaders) {
        if (!separated && rows.length > 3 && row.current && row.score > rows[3].score) {
          const gap = document.createElement('small')
          gap.textContent = '•••'
          box.append(gap)
          separated = true
        }
        line(row.rank, row.name, row.score, row.current)
      }
      if (!ranked) box.append('Comparison only · Play ranked to post')
    } catch {
      const retry = document.createElement('button')
      retry.textContent = 'Retry'
      retry.onclick = load
      box.replaceChildren('Hole standings unavailable. ', retry)
    }
  }
  load()
}
