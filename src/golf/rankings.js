import './rankings.css'
import { dailyHole } from './daily.js'
import { routeFor } from './highlights.js'
import { rankedCourses, holeNumber } from './course.js'
import { savedRanked, clearRanked, reconcileRankedResume } from './progress.js'
const $ = (id) => document.getElementById(id)
const official = new Map([['daily', dailyHole().course], ...rankedCourses])
const key = 'astralinks.player'
let diagnostics = null
export function setRankingsDiagnostics(diag) {
  diagnostics = diag
}
async function api(path, body) {
  const token = localStorage.getItem(key)
  const method = body ? 'POST' : 'GET'
  const url = '/api/rankings/' + path
  const reqId = diagnostics?.beginRequest(method, url) ?? null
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
    diagnostics?.endRequest(reqId, { status: null, ok: false, error: err?.name || 'network' })
    throw err
  }
  diagnostics?.endRequest(reqId, { status: response.status, ok: response.ok })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data)
    throw new Error(data?.error || 'Rankings unavailable. Check the game server.')
  return data
}
export function dailyShot(game, turn, input) {
  return api('daily/shot', { ticket: game.ticket, turn, input })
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
  function row(items, header = false) {
    const tr = table.insertRow()
    for (const value of items) {
      const cell = document.createElement(header ? 'th' : 'td')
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
      : course.holes.length === 1 ? 'Finish this hole in ranked play to take the first spot.' : 'Finish a ranked round to take the first spot.'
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
    ? board.active ? 'Resume daily' : 'Play today’s hole'
    : board.resumable
      ? 'Resume ranked round'
      : intro ? 'Start ranked round' : 'Play ranked'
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
  function resumableFor(courseId, data) {
    if (courseId === 'daily' || !data?.name) return null
    const serverActive = data.activeRound
    if (!serverActive) {
      // Server no longer has an active round for this course; drop any stale local cache.
      clearRanked(courseId)
      return null
    }
    const local = savedRanked(courseId)
    const course = official.get(courseId)
    if (local && local.shots.length > 0) {
      return {
        hole: holeNumber(course, local.hole),
        holes: course.holes.length,
        source: 'local',
      }
    }
    if (serverActive.completedHoles > 0) {
      const nextIndex = Math.min(course.holes.length - 1, serverActive.completedHoles)
      return {
        hole: holeNumber(course, nextIndex),
        holes: course.holes.length,
        source: 'server',
      }
    }
    return null
  }
  async function open(courseId, direct = false, selected = '') {
    intro = direct
    confirmingDiscard = false
    resumableInfo = null
    const version = ++revision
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
      const data = intro && !localStorage.getItem(key) ? { rows: [] } : await api(selected === '' ? id : id + '/hole?index=' + selected)
      if (version !== revision) return
      date = data.date
      needsNickname = !data.name
      resumableInfo = selected === '' ? resumableFor(id, data) : null
      const hole = route.holes[selected]
      if (hole && data.personal && !data.rows.some((row) => row.name === data.name)) data.rows.push(data.personal)
      render({ ...data, resumable: Boolean(resumableInfo) }, hole ? { holes: [hole] } : route, intro)
      if (hole) {
        $('boardInfo').textContent = 'Par ' + hole.par + '  /  Top 5  /  Best score per player'
        $('rankStart').textContent = 'Play ranked round'
      }
      $('rankEntry').hidden = false
      status.textContent = resumableInfo
        ? 'Active ranked round at Hole ' + resumableInfo.hole + ' of ' + resumableInfo.holes + '. Resume or start a new round.'
        : ''
      if (intro && data.name && !resumableInfo && dialog.open) await play(version, false)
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
      localStorage.setItem(key, data.token)
      clearRanked()
      if (version === revision) await open(id, intro)
    } catch (err) {
      if (version === revision) status.textContent = err.message
    } finally {
      if (version === revision) busy(false)
    }
  }
  $('rankDiscard').onclick = async () => {
    if ($('rankDiscard').disabled) return
    if (!confirmingDiscard) {
      confirmingDiscard = true
      $('rankDiscard').textContent = 'Confirm discard & start new'
      status.textContent =
        'Starting a new round replaces your unfinished ranked round (posted hole scores stay on the board). Click again to confirm or Resume to keep playing.'
      return
    }
    confirmingDiscard = false
    clearRanked(id)
    await play(revision, false)
  }
  $('rankEntry').onsubmit = async (e) => {
    e.preventDefault()
    if ($('rankStart').disabled) return
    if (needsNickname && !intro && id !== 'daily') return open(id, true)
    confirmingDiscard = false
    await play(revision, Boolean(resumableInfo))
  }
  async function play(version, resume = false) {
    busy(true)
    status.textContent = resume ? 'Resuming ranked round…' : 'Preparing the first tee…'
    try {
      if (needsNickname) {
        const name = $('handle').value.trim()
        const player = await api('players', { name })
        localStorage.setItem(key, player.token)
        if (version !== revision) return
        needsNickname = false
        render({ ...player, date, rows: [] }, official.get(id), intro)
      }
      const game = await api(id + '/start', resume ? { resume: true } : { date })
      if (version !== revision || !dialog.open) return
      if (id === 'daily') {
        dialog.close()
        start({ ...game, shots: [] })
        return
      }
      if (resume) {
        const course = official.get(id)
        const restored = reconcileRankedResume(course, game, savedRanked(id))
        if (!restored) {
          clearRanked(id)
          status.textContent = 'Could not restore round progress. Start a new ranked round.'
          resumableInfo = null
          $('rankStart').textContent = 'Start ranked round'
          $('rankDiscard').hidden = true
          return
        }
        dialog.close()
        start({ ...restored.game, round: restored.round })
        return
      }
      clearRanked(id)
      dialog.close()
      start({ ...game, shots: [], holeStart: 0 })
    } catch (err) {
      if (version === revision) status.textContent = err.message
    } finally {
      if (version === revision) busy(false)
    }
  }
  open.resume = async (courseId) => {
    const route = official.get(courseId)
    if (!route || courseId === 'daily') return false
    const game = await api(courseId + '/start', { resume: true })
    const restored = reconcileRankedResume(route, game, savedRanked(courseId))
    if (!restored) {
      clearRanked(courseId)
      throw new Error('This ranked round can no longer be resumed. Start a new round from Leaderboard.')
    }
    start({ ...restored.game, round: restored.round })
    return true
  }
  return open
}

export function postScore(wrap, game, round) {
  const note = document.createElement('p')
  note.className = 'posted'
  wrap.append(note)
  const score = round.players[0].scores.reduce((a, b) => a + b, 0)
  async function submit() {
    note.textContent = 'Checking your score…'
    try {
      const result = await api(game.id + '/finish', {
        ticket: game.ticket,
        shots: game.shots,
        score,
      })
      clearRanked(game.id)
      note.textContent =
        (result.improved ? 'Personal best!  ' : '') +
        result.name +
        '  ·  Rank #' +
        result.rank +
        '  ·  Best ' +
        result.score
    } catch (err) {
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
  const body = ranked && ranked.id !== 'daily'
    ? { ticket: ranked.ticket, index, shots: ranked.shots.slice(ranked.holeStart ?? 0) }
    : undefined
  const path = route.id + '/hole' + (body ? '' : '?index=' + index)
  const box = document.createElement('section')
  box.className = 'hole-board'
  wrap.append(box)
  async function load() {
    box.textContent = 'Loading hole standings…'
    try {
      const { rows, counts, name } = await api(path, body)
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
