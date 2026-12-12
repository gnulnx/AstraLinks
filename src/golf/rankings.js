import './rankings.css'
import { tideline, coastalNine } from './course.js'
const $ = (id) => document.getElementById(id)
const official = new Map([
  ['tideline', tideline],
  ['stock', coastalNine],
])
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
function render(board, course) {
  const par = course.holes.reduce((n, h) => n + h.par, 0)
  $('boardInfo').textContent =
    course.holes.length + ' holes   /   Par ' + par + '   /   Best solo round per player'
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
    empty.textContent = 'Set the course record'
    const detail = document.createElement('p')
    detail.textContent = 'Finish a ranked round to take the first spot.'
    empty.append(detail)
    $('standings').append(empty)
  }
  $('claim').hidden = $('handle').disabled = Boolean(board.name)
  $('myRank').hidden = !board.name
  const best = board.personal
  $('myRank').textContent = board.name
    ? board.name +
      '  ·  ' +
      (best ? '#' + best.rank + '  /  Best ' + best.score : 'No ranked score yet')
    : ''
  $('rankStart').textContent = board.name ? 'Play ranked' : 'Claim & play'
}
export function rankings(menu, start) {
  const dialog = $('board')
  let id,
    revision = 0
  const status = $('boardStatus')
  function busy(flag) {
    for (const el of document.querySelectorAll('#boardCourses button, #rankStart'))
      el.disabled = flag
  }
  async function open(courseId) {
    const version = ++revision
    id = official.has(courseId) ? courseId : 'tideline'
    dialog.dataset.course = id
    for (const btn of $('boardCourses').children)
      btn.setAttribute('aria-pressed', String(btn.value === id))
    $('rankEntry').hidden = true
    $('boardInfo').textContent = ''
    $('standings').replaceChildren()
    status.textContent = 'Loading rankings…'
    if (!dialog.open) dialog.showModal()
    busy(false)
    try {
      const data = await api(id)
      if (version !== revision) return
      render(data, official.get(id))
      $('rankEntry').hidden = false
      status.textContent = ''
    } catch (err) {
      if (version === revision) status.textContent = err.message
    }
  }
  for (const [value, course] of official) {
    const btn = document.createElement('button')
    btn.value = value
    btn.textContent = course.name
    btn.onclick = () => open(value)
    $('boardCourses').append(btn)
  }
  $('rankings').onclick = () => open(menu.current().id)
  $('boardClose').onclick = () => dialog.close()
  dialog.onclose = () => {
    revision++
  }
  $('rankEntry').onsubmit = async (e) => {
    e.preventDefault()
    const version = revision
    busy(true)
    status.textContent = 'Preparing the first tee…'
    try {
      if (!$('handle').disabled) {
        const name = $('handle').value.trim()
        const player = await api('players', { name })
        localStorage.setItem(key, player.token)
        if (version !== revision) return
        render({ ...player, rows: [] }, official.get(id))
      }
      const game = await api(id + '/start', {})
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
