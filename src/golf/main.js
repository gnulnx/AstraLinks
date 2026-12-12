import { rankings, postScore } from './rankings.js'
import { scorecard } from './scorecard.js'
import { clubhouse } from './clubhouse.js'
import { roundDisplay, clubPicker } from './display.js'
import { playbackFraction, CENTER, puttMeter, swingTiming, STRIKE_MS } from './swing.js'
import { createScene, HOLE_FLYOVER_MS } from './scene.js'
import { isCoastal } from './cove.js'
import { tideline, coastalNine, distance, lie, bearing } from './course.js'
import {
  clubs,
  newRound,
  takeShot,
  nextHole,
  sampleShot,
  setupShot,
  playingDistance,
  range,
  windAt,
} from './round.js'
import { makeEditor, library } from './editor.js'
import { yardageMap } from './map.js'
import { PROTOCOL_VERSION } from '../protocol.js'

const $ = (id) => document.getElementById(id),
  modal = $('modal')
let ranked = null
let course = tideline,
  round,
  scene,
  screen = 'lobby',
  aim = 0,
  club = 0,
  spin = 'none',
  flight = null,
  flyoverStart = null,
  loadedHole = -1,
  swingState = null,
  puttScale = null,
  suggestedPower = 1
let socket = null,
  seat = -1,
  match = '',
  phase = '',
  invite = '',
  frame = 0,
  lock = false,
  waitingForSettle = false
let dialogKey = '',
  audioContext
const chart=yardageMap($('radar'))
const display = roundDisplay($('game'), $('fullscreen'))
const bag = clubPicker($('club'), $('clubList'), clubs, chooseClub)
function chooseClub(index) {
  club = index
  if (club === 5) spin = 'none'
  updateControls()
  suggestPower()
  updateSwing()
  readout()
}
for (const id of ['stop', 'spin']) {
  $(id).onclick = () => {
    spin = spin === id ? 'none' : id
    updateControls()
  }
}
const sessionKey = 'astralinks.seat'
function storedToken() {
  try {
    return sessionStorage.getItem(sessionKey)
  } catch {
    return null
  }
}
function storeToken(value) {
  try {
    if (value) sessionStorage.setItem(sessionKey, value)
    else sessionStorage.removeItem(sessionKey)
  } catch {}
}
function sound(putt) {
  try {
    audioContext ??= new AudioContext()
    audioContext.resume().catch(() => {})
    const o = audioContext.createOscillator(),
      v = audioContext.createGain(),
      t = audioContext.currentTime
    o.type = 'triangle'
    o.frequency.setValueAtTime(putt ? 330 : 970, t)
    o.frequency.exponentialRampToValueAtTime(90, t + 0.08)
    v.gain.setValueAtTime(0.13, t)
    v.gain.exponentialRampToValueAtTime(0.001, t + 0.1)
    o.connect(v)
    v.connect(audioContext.destination)
    o.start(t)
    o.stop(t + 0.1)
  } catch {}
}
function switchScreen(s) {
  if (s !== 'game') {
    $('game').classList.remove('clean-view')
    display.exit()
    resetSwing()
  }
  screen = s
  for (const id of ['lobby', 'game', 'editor']) $(id).hidden = id !== s
}
const menu = clubhouse(library, selection => { course = selection })
menu.load('tideline', new URLSearchParams(location.search).get('practice'))
$('routing').onclick = () => $('routeCard').showModal()
function closeDialog() {
  if (modal.open) modal.close()
  dialogKey = ''
}
function dialog(key, kicker, title, content, actions) {
  stopFlyover()
  if (modal.open && dialogKey === key) return
  dialogKey = key
  modal.classList.remove('score-sheet')
  $('modalKicker').textContent = kicker
  $('modalTitle').textContent = title
  $('modalBody').replaceChildren(content)
  $('modalActions').replaceChildren()
  for (const [name, action] of actions) {
    const b = document.createElement('button')
    b.textContent = name
    b.onclick = action
    $('modalActions').append(b)
  }
  if (!modal.open) modal.showModal()
}
modal.oncancel = (e) => e.preventDefault()
const para = (text) =>
  Object.assign(document.createElement('p'), { textContent: text })
function leave(message = '') {
  stopFlyover()
  const ws = socket
  socket = null
  if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'leave', match }))
  if (ws) ws.close()
  storeToken(null)
  cancelAnimationFrame(frame)
  frame = 0
  seat = -1
  match = ''
  round = null
  ranked = null
  spin = 'none'
  flight = null
  waitingForSettle = false
  lock = false
  phase = ''
  loadedHole = -1
  closeDialog()
  switchScreen('lobby')
  menu.restore()
  $('message').textContent = message
  if (location.search) history.replaceState(null, '', location.pathname)
}
document.querySelector('header .arc').addEventListener('click', (event) => {
  if (!round && screen !== 'editor') return
  event.preventDefault()
  if (screen === 'editor') {
    $('back').click()
    if (screen === 'editor') return
    location.assign('/')
    return
  }
  dialog(
    'exit',
    'ASTRALINKS',
    'Return to the clubhouse?',
    para('This will end your round.'),
    [
      [
        'Keep playing',
        () => {
          closeDialog()
          sync()
        },
      ],
      [
        'Clubhouse',
        () => {
          leave()
          location.assign('/')
        },
      ],
    ],
  )
})
const openEditor = makeEditor(
  (id) => {
    menu.load(id)
    switchScreen('lobby')
    $('message').textContent = 'Course saved. Ready to tee off.'
  },
  () => switchScreen('lobby'),
)
$('builder').onclick = () => {
  const entry = menu.current()
  if (entry.course === tideline) openEditor(coastalNine)
  else openEditor(entry.course, entry.course === coastalNine ? '' : entry.id)
  switchScreen('editor')
}
function playingSurface() {
  switchScreen('game')
  try {
    scene ??= createScene($('world'))
  } catch (e) {
    console.error(e)
    leave(
      'The 3D course needs WebGL 2. Enable browser hardware acceleration and reopen AstraLinks.',
    )
    return false
  }
  if (!frame) frame = requestAnimationFrame(animate)
  return true
}
const hole = () => course.holes[round.hole]
const player = () => round.players[round.active]
const canPreview = () =>
  !flight &&
  !waitingForSettle &&
  !lock &&
  round?.stage === 'play' &&
  (!socket || phase === 'ready')
const ownTurn = () =>
  canPreview() && flyoverStart === null && (!socket || seat === round.active)
function updateControls() {
  $('game').classList.toggle('scouting', Boolean(round && flyoverStart !== null))
  $('game').classList.toggle('tracking', Boolean(round && flight))
  const canSwing = ownTurn()
  $('swing').disabled = !canSwing
  for (const id of ['club', 'left', 'right']) $(id).disabled = !canSwing || Boolean(swingState)
  for (const id of ['stop', 'spin']) {
    $(id).disabled = $('club').disabled || club === 5
    $(id).setAttribute('aria-pressed', String(spin === id))
  }
  if ($('club').disabled) bag.close()
  const flyoverButton = $('flyover')
  flyoverButton.disabled = !canPreview() || Boolean(swingState)
  flyoverButton.querySelector('span').textContent = flyoverStart === null ? 'Fly over hole' : 'End flyover'
}
function stopFlyover() {
  if (flyoverStart === null) return
  flyoverStart = null
  updateControls()
  if (document.activeElement === $('flyover') && ownTurn()) $('swing').focus({preventScroll:true})
}
function aimChange(degrees) {
  aim += (degrees * Math.PI) / 180
  readout()
}
function updateSwing(position = CENTER, shownPower = suggestedPower) {
  const phase = swingState?.phase ?? 'idle'
  const meter = $('swingMeter')
  if (meter.dataset.phase !== phase) {
    meter.dataset.phase = phase
    const [label, hint, action] = {
      idle: ['Swing timing', 'Space or tap to start', 'Start swing'],
      power: ['Backswing', 'Press again to set power', 'Set power'],
      strike: ['Downswing', 'Press at the green line', 'Strike ball'],
    }[phase]
    $('swingPhase').textContent = label
    $('swingHint').textContent = hint
    $('swing').querySelector('span').textContent = action
  }
  $('swingNeedle').style.left = position * 100 + '%'
  const percent = Math.round(shownPower * 100) + '%'
  $('powerVal').value = phase === 'idle' ? percent + ' suggested' : percent
}
function resetSwing(hint) {
  swingState = null
  updateSwing()
  if (hint) $('swingHint').textContent = hint
  updateControls()
}
function suggestPower() {
  const { ball } = player(), h = hole()
  const rise = scene.elevationAt(h.pin) - scene.elevationAt(ball)
  const yards = playingDistance(distance(ball, h.pin), rise, clubs[club])
  const full = range(h, ball, clubs[club])
  const puttYards = playingDistance(distance(ball, h.pin), rise, clubs[5])
  puttScale = puttMeter(puttYards, range(h, ball, clubs[5]))
  suggestedPower = club === 5 ? puttScale.suggested : Math.max(.03, Math.min(1, yards / full))
  $('powerTarget').style.left = (CENTER + (1 - CENTER) * suggestedPower) * 100 + '%'
}
function readout() {
  const degrees = Math.round(
    ((aim - bearing(player().ball, hole().pin)) * 180) / Math.PI,
  )
  $('angle').value = ((degrees + 540) % 360) - 180 + '°'
  const wind = windAt(round)
  const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  const direction = compass[(Math.round(wind.heading * 4 / Math.PI) + 8) % 8]
  $('wind').textContent = wind.mph + ' mph toward ' + direction
  $('windArrow').style.transform = 'rotate(' + (wind.heading - aim) + 'rad)'
  if (!flight) {
    const ball = player().ball, h = hole()
    const ranges = clubs.map(c => range(h, ball, c))
    ranges[5] *= puttScale.maximum
    bag.select(club, ranges)
    const yards = ranges[club]
    chart.aim(h,ball,aim,yards,club===5)
    $('radar').setAttribute('aria-label',club===5?'Green with downhill arrows and straight putt line':'Full '+clubs[club].name+' line, '+Math.round(yards)+' yards without wind')
  }
}
function refresh(reset = true) {
  if (!round) return
  const h = hole(),
    p = player(),
    d = distance(p.ball, h.pin)
  if (loadedHole !== round.hole) {
    stopFlyover()
    scene.setHole(h)
    loadedHole = round.hole
  }
  if (!canPreview()) stopFlyover()
  const rise = scene.elevationAt(h.pin) - scene.elevationAt(p.ball)
  if (reset && !flight) {
    ;({ aim, club } = setupShot(h, p.ball, rise))
    suggestPower()
    resetSwing()
  }
  readout()
  $('courseLabel').textContent = isCoastal(h) ? 'TIDELINE LINKS  /  MAINE' : course.name.toUpperCase()
  $('holeLabel').textContent = h.name
  $('holeStats').textContent = course.holes.length === 1 && Number.isInteger(course.practice)
    ? 'HOLE ' + String(course.practice).padStart(2,'0') + '  /  PRACTICE  ·  PAR ' + h.par
    :
    'HOLE ' +
    String(round.hole + 1).padStart(2, '0') +
    ' / ' +
    String(course.holes.length).padStart(2, '0') +
    '   ·   PAR ' +
    h.par
  $('ownership').classList.toggle('solo', !socket && !ranked)
  $('ownership').textContent = flight
    ? 'BALL IN PLAY'
    : socket
      ? (seat === round.active ? 'YOUR TURN · ' : 'WATCHING · ') +
        'P' +
        (round.active + 1)
      : ranked ? 'RANKED ROUND' : 'SOLO ROUND'
  $('shotStats').textContent = flight
    ? 'Following shot'
    : 'Stroke ' +
      (p.strokes + 1) +
      ' · ' +
      (d<10?d.toFixed(1):Math.round(d)) +
      ' yd · ' +
      lie(h, p.ball)
  const yardsUp = club===5 ? Math.round(rise*36) : Math.round(rise)
  $('elevation').textContent = flight || !yardsUp ? '' : Math.abs(yardsUp) + (club===5?' in ':' yd ') + (yardsUp > 0 ? 'uphill' : 'downhill')
  $('lastShot').textContent = flight ? '' : round.last
  if (!ownTurn() && swingState) resetSwing()
  updateControls()

}
function showCard() {
  const done = round.stage === 'finished'
  const { wrap, art } = scorecard(course, round)
  if (!done && socket && seat === 1)
    wrap.append(para('Player 1 advances the round.'))
  if (done && ranked) postScore(wrap, ranked, round)
  const actions = done
    ? [['Clubhouse', () => leave()]]
    : socket && seat === 1
      ? []
      : [
          [
            round.hole === course.holes.length - 1
              ? 'Finish round'
              : 'Next hole',
            () => {
              if (socket) {
                send({ type: 'next' })
                return
              }
              nextHole(course, round)
              if (ranked) round.wind = ranked.winds[round.hole]
              closeDialog()
              sync()
            },
          ],
        ]
  if (done && ranked) {
    const id = ranked.id
    actions.unshift(['Rankings', () => { leave(); openBoard(id) }])
  }
  if (!done) actions.push(['Leave round', () => leave()])
  dialog(
    'card' + round.turn + done,
    course.name + (course.practice ? '  /  Practice' : '  /  Scorecard'),
    done ? 'Round complete' : hole().name,
    wrap,
    actions,
  )
  modal.classList.add('score-sheet')
  $('modalHead').style.setProperty('--scenery', 'url("' + art + '")')
  if (done || !socket || seat === 0) $('modalActions').firstElementChild.classList.add('primary')
}
function sync() {
  refresh()
  if (socket && phase === 'offline') {
    dialog(
      'offline',
      'LAN ROUND',
      'Connection paused',
      para('Waiting for the other player to reconnect.'),
      [['Leave round', () => leave()]],
    )
    return
  }
  if (!flight && !waitingForSettle && round.stage !== 'play') {
    showCard()
    return
  }
  if (!['exit', 'help'].includes(dialogKey)) closeDialog()
}
function animate(now) {
  frame = 0
  if (screen !== 'game' || !round) return
  if (swingState?.input) {
    if (now >= swingState.contact) strike(swingState.input, now)
  } else if (swingState) {
    const timing = swingTiming(swingState, now)
    if (timing.expired) resetSwing('Timing window missed. Start again.')
    else if (!ownTurn() || modal.open) resetSwing()
    else updateSwing(timing.position, timing.pull ?? swingState.pull)
  }
  const shot = flight?.shot
  const elapsed = flight ? Math.max(0, now - flight.start) : -1
  let ball = player().ball,
    direction = aim,
    mode = 'aim',
    flyover = null,
    fraction = 0
  if (flight) {
    fraction = playbackFraction(shot, elapsed)
    ball = sampleShot(shot, fraction)
    chart.follow(hole(),shot,ball)
    direction = flight.shot.aim
    mode = 'flight'
    if (fraction >= 1) {
      flight = null
      sync()
    }
  } else if (flyoverStart !== null) {
    const progress = (now - flyoverStart) / HOLE_FLYOVER_MS
    if (progress >= 1) stopFlyover()
    else {
      mode = 'flyover'
      flyover = Math.max(0, progress)
    }
  }
  scene.render(ball, direction, now / 1000, {
    mode, wind: windAt(round), flyover, shot, fraction, club, swingState, elapsed,
  })
  frame = requestAnimationFrame(animate)
}
function send(data) {
  if (socket?.readyState !== 1 || !round) return
  socket.send(JSON.stringify({ ...data, turn: round.turn, match }))
}
$('help').onclick = () =>
  dialog(
    'help',
    'SHOT CONTROLS',
    'How to play',
    para(
      'Press F for full screen and H to hide or restore the controls. V toggles the flyover. ↑ ↓ change clubs and ← → aim. Select Stop to check the next shot or Spin to draw it back on short grass. Tap again to clear. The elevation readout compares the ball and pin. The gold line shows full club range from this lie in still air. Allow for wind, elevation and rollout. Arrows on the putting map point downhill. Aim high on the slope and watch your pace. Use Space or tap the swing button three times to start the backswing, set power, and strike at the green line. Early strikes pull left and late strikes push right. The gold tick marks suggested power. On putts, halfway back is the suggested pace unless the putter is at its limit. Read the break yourself.',
    ),
    [
      [
        'Back to round',
        () => {
          closeDialog()
          sync()
        },
      ],
    ],
  )
function swing() {
  if (!ownTurn() || modal.open || swingState?.input) return
  const now = performance.now()
  if (!swingState) {
    swingState = { phase: 'power', start: now, meter: club === 5 ? puttScale : null }
    updateControls()
    updateSwing(CENTER, 0)
    return
  }
  const timing = swingTiming(swingState, now)
  if (timing.expired) return resetSwing('Timing window missed. Start again.')
  if (swingState.phase === 'power') {
    const { meter } = swingState
    const pull = Math.max(.01, timing.pull)
    const power = meter ? Math.max(.001, timing.power) : pull
    swingState = { phase: 'strike', start: now, power, pull, meter }
    updateSwing(swingTiming(swingState, now).position, pull)
    return
  }
  const input = { type: 'swing', aim, club, spin, power: swingState.power, timing: timing.error }
  // Lock in the player's timing now, but start the shot and sound together
  // on the first rendered contact frame, including very early strikes.
  const release = 74 + Math.max(0, STRIKE_MS - (now - swingState.start)) * .32
  swingState = { ...swingState, input, release, contact: now + release }
}
function strike(input, now) {
  spin = 'none'
  resetSwing()
  sound(club === 5)
  if (socket) {
    lock = true
    send(input)
    refresh(false)
    return
  }
  const shot = takeShot(course, round, input)
  if (shot) {
    if (ranked) ranked.shots.push(input)
    flight = { shot, start: now }
    refresh(false)
  }
}
const openBoard = rankings(menu, (game) => {
  menu.load(game.id)
  startSolo(game)
})
$('solo').onclick = () => startSolo(null)
function startSolo(game) {
  if (!playingSurface()) return
  ranked = game
  round = newRound(course)
  if (ranked) round.wind = ranked.winds[0]
  loadedHole = -1
  sync()
}
$('left').onclick = () => aimChange(-1)
$('right').onclick = () => aimChange(1)
$('swing').onclick = swing
$('flyover').onclick = () => {
  if (flyoverStart !== null) {
    stopFlyover()
  } else if (canPreview() && !swingState && !modal.open) {
    flyoverStart = performance.now()
    updateControls()
  }
}
$('exitGame').onclick = () =>
  dialog(
    'exit',
    'CLUBHOUSE',
    'Leave this round?',
    para(
      socket
        ? 'Leaving closes the round for both players.'
        : 'Your current scorecard will close.',
    ),
    [
      [
        'Keep playing',
        () => {
          closeDialog()
          sync()
        },
      ],
      ['Leave round', () => leave()],
    ],
  )
document.addEventListener('keydown', (e) => {
  if (screen !== 'game' || modal.open) return
  if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    if (!e.repeat) $('flyover').click()
    return
  }
  if (!$('clubList').hidden) return
  if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (!e.repeat) $('game').classList.toggle('clean-view')
    return
  }
  if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault()
    if (!e.repeat) display.change()
    return
  }
  if (e.key === 'Escape' && display.full() && !swingState && flyoverStart === null) {
    display.exit()
    return
  }
  if (e.key === 'Escape' && flyoverStart !== null) {
    e.preventDefault()
    stopFlyover()
    return
  }
  if (!ownTurn()) return
  const active = document.activeElement
  if (e.code === 'Space' && active?.id !== 'flyover' && !['SELECT', 'INPUT'].includes(active?.tagName)) {
    e.preventDefault()
    if (!e.repeat) swing()
  } else if (e.key === 'Escape' && swingState) {
    resetSwing()
  } else if (!swingState && !['SELECT', 'INPUT'].includes(active?.tagName)) {
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      chooseClub(Math.max(0, Math.min(clubs.length - 1, club + (e.key === 'ArrowUp' ? -1 : 1))))
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      aimChange(e.key === 'ArrowLeft' ? -1 : 1)
    }
  }
})
window.addEventListener('blur', () => {
  if (swingState) resetSwing()
})
function connect(token = storedToken()) {
  phase = 'waiting'
  lock = false
  invite = ''
  loadedHole = -1
  dialog(
    'connect',
    'LAN ROUND',
    'Connecting…',
    para('Joining the round.'),
    [['Cancel', () => leave()]],
  )
  const ws = new WebSocket(
    (location.protocol === 'https:' ? 'wss:' : 'ws:') +
      '//' +
      location.host +
      '/socket',
  )
  socket = ws
  ws.onopen = () =>
    ws.send(
      JSON.stringify({
        type: 'join',
        protocol: PROTOCOL_VERSION,
        game: 'golf',
        token,
        course: token ? undefined : course,
      }),
    )
  ws.onmessage = (e) => {
    if (socket !== ws) return
    const m = JSON.parse(e.data)
    if (m.type === 'seat') {
      seat = m.seat
      match = m.match
      course = m.course
      invite = m.invite
      storeToken(m.token)
      return
    }
    if (m.type === 'ended' && m.reason === 'finished') {
      socket = null
      storeToken(null)
      return
    }
    if (m.type === 'ended' || m.type === 'full' || m.type === 'replaced') {
      const msg =
        m.type === 'full'
          ? 'Both golf seats are occupied.'
          : m.type === 'replaced'
            ? 'Your seat was opened in another tab.'
            : m.reason === 'expired'
              ? 'Your reserved seat expired. Start a new round.'
              : 'The LAN round has ended.'
      leave(msg)
      return
    }
    if (m.type !== 'golf') return
    phase = m.phase
    lock = false
    if (!m.round) {
      const wrap = document.createElement('div')
      wrap.append(
        para(
          'Open this address on a second computer connected to the same network.',
        ),
      )
      const field = document.createElement('input')
      field.readOnly = true
      field.value = invite
      field.setAttribute('aria-label', 'LAN invite address')
      field.onclick = () => field.select()
      wrap.append(field)
      dialog('waiting', 'LAN ROUND', 'Waiting on the tee', wrap, [
        ['Leave round', () => leave()],
      ])
      return
    }
    if (!playingSurface()) return
    round = m.round
    waitingForSettle = Boolean(m.shot)
    flight = m.shot
      ? { shot: m.shot, start: performance.now() - m.elapsed }
      : null
    sync()
  }
  ws.onclose = () => {
    if (socket !== ws) return
    socket = null
    flight = null
    waitingForSettle = false
    lock = true
    const saved = storedToken()
    dialog(
      'lost',
      'LAN ROUND',
      'Host disconnected',
      para('Check the AstraLinks host and your network connection.'),
      [
        ['Reconnect', () => connect(saved)],
        ['Clubhouse', () => leave()],
      ],
    )
  }
}
$('lan').onclick = () => connect()
if (new URLSearchParams(location.search).has('lan') || storedToken()) connect()
