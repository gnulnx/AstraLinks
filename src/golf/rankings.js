import './rankings.css'
import { dailyHole } from './daily.js'
import { routeFor } from './highlights.js'
import { rankedCourses, holeNumber } from './course.js'
const $ = (id) => document.getElementById(id)
const official = new Map([['daily', dailyHole().course], ...rankedCourses])
const key = 'astralinks.player'
async function api(path, body) {
  const token = localStorage.getItem(key)
  const response = await fetch('/api/rankings/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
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
    : intro ? 'Start ranked round' : 'Play ranked'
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
    revision = 0
  const status = $('boardStatus')
  const picker = $('boardHole')
  picker.onchange = () => open(id, false, picker.value)
  function busy(flag) {
    for (const el of document.querySelectorAll(
      '#boardCourses button, #rankStart, #playerTools button, #useCode',
    ))
      el.disabled = flag
  }
  async function open(courseId, direct = false, selected = '') {
    intro = direct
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
    $('rankEntry').hidden = $('playerTools').hidden = $('recovery').hidden = true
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
      const hole = route.holes[selected]
      if (hole && data.personal && !data.rows.some((row) => row.name === data.name)) data.rows.push(data.personal)
      render(data, hole ? { holes: [hole] } : route, intro)
      if (hole) {
        $('boardInfo').textContent = 'Par ' + hole.par + '  /  Top 5  /  Best score per player'
        $('rankStart').textContent = 'Play ranked round'
      }
      $('rankEntry').hidden = false
      status.textContent = ''
      if (intro && data.name && dialog.open) await play(version)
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
      if (version === revision) await open(id, intro)
    } catch (err) {
      if (version === revision) status.textContent = err.message
    } finally {
      if (version === revision) busy(false)
    }
  }
  $('rankEntry').onsubmit = async (e) => {
    e.preventDefault()
    if ($('rankStart').disabled) return
    if (needsNickname && !intro && id !== 'daily') return open(id, true)
    await play(revision)
  }
  async function play(version) {
    busy(true)
    status.textContent = 'Preparing the first tee…'
    try {
      if (needsNickname) {
        const name = $('handle').value.trim()
        const player = await api('players', { name })
        localStorage.setItem(key, player.token)
        if (version !== revision) return
        needsNickname = false
        render({ ...player, date, rows: [] }, official.get(id), intro)
      }
      const game = await api(id + '/start', { date })
      if (version !== revision || !dialog.open) return
      dialog.close()
      start({ ...game, shots: [] })
    } catch (err) {
      if (version === revision) status.textContent = err.message
    } finally {
      if (version === revision) busy(false)
    }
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
