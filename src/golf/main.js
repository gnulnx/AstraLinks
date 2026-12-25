import { createOnline } from './online.js'
import { dailyHole } from './daily.js'
import { addSharing, sharedWind } from './share.js'
import {
  savedSolo, pendingSoloSave, soloSaveChanged, saveSolo, discardSolo,
  savedRanked, saveRanked, hideRanked, formatHoleProgress,
} from './progress.js'
import { broadcast } from './broadcast.js'
import { rememberShot } from './highlights.js'
import {
  rankings,
  discardRanked,
  finishRanked,
  postScore,
  dailyShot,
  topShots,
  holeStandings,
  setRankingsDiagnostics,
  syncRankedCheckpoints,
  ApiError,
} from './rankings.js'
import { createRenderGuard } from './render-guard.js'
import { createDiagnostics, mountDiagnosticsOverlay } from './diagnostics.js'
import { scorecard } from './scorecard.js'
import { playerProfile } from './profile.js'
import { clubhouse } from './clubhouse.js'
import { roundDisplay, clubPicker } from './display.js'
import { playbackFraction, CENTER, puttMeter, swingTiming, STRIKE_MS } from './swing.js'
import { hudBounds } from './greenside.js'
import { createScene, HOLE_FLYOVER_MS } from './scene.js'
import { flyoverClock } from './flyover.js'
import { isCoastal } from './cove.js'
import { survey } from './headland.js'
import { tideline, practiceRoute, coastalNine, distance, lie, bearing, holeNumber, rankedCourses } from './course.js'
import {
  clubs,
  newRound,
  takeShot,
  nextHole,
  sampleShot,
  setupShot,
  playingDistance,
  CARRY_SCALE,
  range,
  windAt,
} from './round.js'
import { makeEditor, library } from './editor.js'
import './rankings.css'
import './putting-lab.css'
import { puttingHud } from './putting-lab.js'
import { yardageMap } from './map.js'
import { PROTOCOL_VERSION } from '../protocol.js'

const $ = (id) => document.getElementById(id),
  modal = $('modal')
const boardsEnabled = import.meta.env.VITE_STATIC_ONLY !== '1'
const lanEnabled = import.meta.env.VITE_LAN
const builderEnabled = import.meta.env.VITE_BUILDER
const params = new URLSearchParams(location.search)
const renderGuard = createRenderGuard()
const diagnostics = createDiagnostics({
  enabled: params.get('perf') === '1' || params.get('diag') === '1',
})
setRankingsDiagnostics(diagnostics)
const perfHud = mountDiagnosticsOverlay(diagnostics, $('game'))
window.__astralinksPerf = {
  get enabled() {
    return diagnostics.enabled
  },
  enable: () => diagnostics.enable(),
  disable: () => diagnostics.disable(),
  toggle: () => diagnostics.toggle(),
  clear: () => diagnostics.clear(),
  snapshot: () => diagnostics.snapshot(),
}
let lastAnimateAt = 0
let prevTvActive = false
let forceRenderOnce = true
let launchGeneration = 0
let hasRankedSave = false
let ranked = null,
  privateMatch = false,
  sharedWinds = null
$('rankings').hidden = !boardsEnabled
$('daily').hidden = !boardsEnabled
function refreshLobby() {
  function showSave(row, saved, label) {
    const [resume, discard] = row.children
    row.hidden = !saved
    discard.onclick = saved ? () => confirmDiscard(saved) : null
    if (!saved) return resume.replaceChildren()
    const progress = document.createElement('span')
    const pending = saved.ticket && saved.stage === 'finished'
    if (pending) label = 'Confirm score'
    progress.textContent = pending ? 'Final' : formatHoleProgress(saved.course, saved.round?.hole ?? saved.hole)
    resume.replaceChildren(label + ' ' + saved.course.name + ' ', progress)
  }
  showSave($('soloSave'), savedSolo(), 'Resume')
  showSave($('rankedSave'), boardsEnabled && savedRanked(), 'Resume ranked')
  $('dailyName').textContent = dailyHole().hole.name
}
function refreshIfInLobby() {
  if (screen === 'lobby') refreshLobby()
}
window.addEventListener('storage', refreshIfInLobby)
$('board').addEventListener('close', refreshIfInLobby)
function handleFocusLoss(hidden) {
  if (!swingState) return
  if (!swingState.input) {
    resetSwing()
    return
  }
  // M3 & H12: Never drop an already committed strike waiting for contact delay.
  // On blur, let the animation loop finish contact; on tab hide, fire contact immediately
  // while respecting its bound mode/match/turn commitment.
  if (hidden) {
    strike(swingState.input, performance.now(), swingState.commitment)
  }
}
document.addEventListener('visibilitychange', () => {
  lastAnimateAt = 0
  renderGuard.clearPendingRender()
  renderGuard.setHidden(document.hidden)
  if (document.hidden) {
    handleFocusLoss(true)
  } else {
    renderGuard.markInteractive(performance.now())
    forceRenderOnce = true
    refreshIfInLobby()
  }
})
window.addEventListener('resize', () => {
  renderGuard.markInteractive(performance.now())
  forceRenderOnce = true
})
let course = tideline,
  round,
  scene,
  screen = 'lobby',
  aim = 0,
  aimAdjusted = false,
  shotSetup = null,
  club = 0,
  spin = 'none',
  flight = null,
  flyoverProgress = null,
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
const chart = yardageMap($('radar'))
let lab = null, reading = false
const hud = puttingHud(() => {
  chart.setAids(reading ? hud.settings : null)
  readout()
})
const display = roundDisplay($('game'), $('fullscreen'))
const bag = clubPicker($('club'), $('clubList'), clubs, chooseClub)
// A route waypoint belongs to the recommended club. Other clubs play
// to the flag, even when the club is too short and the meter caps at 100%.
function layupTarget() {
  return club === shotSetup?.club ? shotSetup.waypoint : null
}
function chooseClub(index) {
  if (lab) return
  club = index
  if (shotSetup?.waypoint && !aimAdjusted)
    aim = layupTarget() ? shotSetup.aim : bearing(player().ball, hole().pin)
  if (club === 5) spin = 'none'
  renderGuard.markInteractive(performance.now())
  updateControls()
  suggestPower()
  updateSwing()
  readout()
}
for (const id of ['stop', 'spin']) {
  $(id).onclick = () => {
    spin = spin === id ? 'none' : id
    renderGuard.markInteractive(performance.now())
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
function sound({ club, power }) {
  try {
    const putt = club === 5
    const sand = !putt && round && lie(hole(), player().ball) === 'Bunker'
    audioContext ??= new AudioContext()
    audioContext.resume().catch(() => {})
    const o = audioContext.createOscillator(),
      v = audioContext.createGain(),
      t = audioContext.currentTime
    o.type = 'triangle'
    o.frequency.setValueAtTime(putt ? 330 : sand ? 210 : 970, t)
    o.frequency.exponentialRampToValueAtTime(90, t + 0.08)
    v.gain.setValueAtTime(0.13, t)
    v.gain.exponentialRampToValueAtTime(0.001, t + 0.1)
    o.connect(v)
    v.connect(audioContext.destination)
    o.start(t)
    o.stop(t + 0.1)
    if (sand) {
      // A low thump followed by the short hiss of sand off the clubface.
      const duration = .19 + .17 * power
      const noise = audioContext.createBuffer(1, audioContext.sampleRate * duration, audioContext.sampleRate)
      const samples = noise.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
      const spray = audioContext.createBufferSource()
      spray.buffer = noise
      const filter = audioContext.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.setValueAtTime(3600, t)
      filter.frequency.exponentialRampToValueAtTime(740, t + duration)
      const level = audioContext.createGain()
      level.gain.setValueAtTime(.24 + power * .21, t)
      level.gain.exponentialRampToValueAtTime(.001, t + duration)
      spray.connect(filter).connect(level).connect(audioContext.destination)
      spray.start(t)
    }
  } catch {}
}
function ring(frequencies, duration) {
  if (!audioContext) return
  const t = audioContext.currentTime
  for (const frequency of frequencies) {
    const tone = audioContext.createOscillator(), gain = audioContext.createGain()
    tone.frequency.value = frequency
    gain.gain.setValueAtTime(0.048, t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    tone.connect(gain).connect(audioContext.destination)
    tone.start(t)
    tone.stop(t + duration)
  }
}
function showRegion(h) {
  const alpine = survey(h)?.alpine
  $('region').textContent = alpine ? 'MOUNTAIN' : 'COASTAL'
  document.title = alpine ? 'AstraLinks · Timberfall Ridge' : 'AstraLinks · Coastal Golf'
}
function switchScreen(s) {
  lastAnimateAt = 0
  renderGuard.clearPendingRender()
  if (s !== 'game') {
    $('game').classList.remove('clean-view')
    display.exit()
    resetSwing()
  }
  screen = s
  for (const id of builderEnabled ? ['lobby', 'game', 'editor'] : ['lobby', 'game']) $(id).hidden = id !== s
}
let challengeTarget = null
let openingDrive = null
let trainDrill = false
const crossingPractice = () => trainDrill && !ranked && !socket && course.practice && hole().layout === 'trestle'
const menu = clubhouse(
  builderEnabled ? library : () => [],
  (selection) => {
    course = selection
    showRegion(course.holes[0])
    challengeTarget = null
    openingDrive = null
    trainDrill = false
    sharedWinds = null
  },
  (id) => openBoard(id, true),
)
menu.load(params.get('course'), params.get('practice'))
sharedWinds = sharedWind(params, course.holes.length)
if (course.practice && course.holes[0].layout === 'meadow' && params.get('drill') === 'sand' && !sharedWinds) {
  openingDrive = { mph: 8, heading: 90, degrees: -7, club: 2, power: 0.85 }
  $('soloLabel').textContent = 'Play sand save'
  $('details').textContent = 'Watch the tee shot, then play out of the bunker.'
}
if (course.practice && course.holes[0].layout === 'fork' && params.get('drill') === 'approach' && !sharedWinds) {
  openingDrive = { mph: 15, heading: 321, degrees: -8, club: 0, power: 0.995 }
  $('soloLabel').textContent = 'Play the approach'
  $('details').textContent = 'Lay up with the 8 iron or switch to driver for the 235-yard approach.'
}
if (course.practice && course.holes[0].layout === 'trestle' && params.get('drill') === 'train' && !sharedWinds) {
  trainDrill = true
  $('soloLabel').textContent = 'Play the crossing'
  $('details').textContent = '18 mph tailwind. Try 90% under the train or full power over it.'
}
if (sharedWinds) {
  const target = Number(params.get('beat'))
  if (Number.isInteger(target) && target >= 1 && target <= 12 * course.holes.length) {
    challengeTarget = target
    $('selectionMode').textContent = 'Challenge  /  Beat ' + target + (target === 1 ? ' stroke' : ' strokes')
    $('soloLabel').textContent = 'Play challenge'
  }
}
refreshLobby()
function closeDialog() {
  if (modal.open) modal.close()
  modal.removeAttribute('aria-describedby')
  dialogKey = ''
}
function dialog(key, kicker, title, content, actions) {
  stopFlyover()
  if (modal.open && dialogKey === key) return
  dialogKey = key
  modal.classList.remove('score-sheet')
  modal.classList.add('club-dialog')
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
modal.oncancel = (e) => {
  e.preventDefault()
  if (dialogKey === 'replaceSolo') return $('modalActions').lastElementChild.click()
  if (['exit', 'discard', 'help'].includes(dialogKey)) $('modalActions').firstElementChild.click()
}
const para = (text) => Object.assign(document.createElement('p'), { textContent: text })
function leave(message = '') {
  const played = isSoloRound() ? course : null
  launchGeneration++
  lastAnimateAt = 0
  renderGuard.clearPendingRender()
  hud.exit()
  lab = null
  reading = false
  chart.setAids(null)
  tv.clear()
  stopFlyover()
  const ws = socket
  socket = null
  if (ws?.readyState === 1) ws.send(JSON.stringify({ type: 'leave', match }))
  if (ws) ws.close()
  storeToken(null)
  if (privateMatch) online.clear()
  privateMatch = false
  cancelAnimationFrame(frame)
  frame = 0
  seat = -1
  match = ''
  round = null
  ranked = null
  hasRankedSave = false
  spin = 'none'
  flight = null
  waitingForSettle = false
  lock = false
  phase = ''
  loadedHole = -1
  closeDialog()
  switchScreen('lobby')
  menu.restore(played)
  refreshLobby()
  $('message').textContent = message
  if (location.search) history.replaceState(null, '', location.pathname)
}
document.querySelector('header .arc').addEventListener('click', (event) => {
  if (tv.reel) {
    event.preventDefault()
    $('endClip').click()
    return
  }
  if (!round && screen !== 'editor') return
  event.preventDefault()
  if (screen === 'editor') {
    $('back').click()
    if (screen === 'editor') return
    location.assign('/')
    return
  }
  confirmExit()
})
if (builderEnabled) {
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
    if (entry.preview) openEditor(coastalNine)
    else openEditor(entry.course, entry.course === coastalNine ? '' : entry.id)
    switchScreen('editor')
  }
}
function playingSurface() {
  switchScreen('game')
  try {
    scene ??= createScene(
      $('world'),
      (clearance) => hudBounds($('world').getBoundingClientRect(), [
        $('mapPanel').getBoundingClientRect(),
        $('game').querySelector('.gameTop').getBoundingClientRect(),
      ], $('game').querySelector('.controls').getBoundingClientRect(), clearance),
      renderGuard,
    )
    scene.applyQuality(renderGuard.tier())
    scene.selectGolfer(profile.selected())
  } catch (e) {
    console.error(e)
    leave('The 3D course needs WebGL 2. Enable browser hardware acceleration and reopen AstraLinks.')
    return false
  }
  renderGuard.markInteractive(performance.now())
  forceRenderOnce = true
  if (!frame) frame = requestAnimationFrame(animate)
  return true
}
const tv = broadcast(() => scene, (reel) => {
  if (reel) {
    tv.clear()
    cancelAnimationFrame(frame)
    frame = 0
    switchScreen('lobby')
    refreshLobby()
    $('topShots').focus({ preventScroll: true })
    return
  }
  tv.clear()
  sync()
})
$('topShots').onclick = async () => {
  const gen = ++launchGeneration
  $('topShots').disabled = true
  $('message').textContent = 'Loading Top Shots…'
  const clips = boardsEnabled ? await topShots().catch(() => []) : []
  $('topShots').disabled = false
  if (gen !== launchGeneration) return
  $('message').textContent = ''
  if (screen === 'lobby' && !$('lobby').querySelector('dialog[open]') && playingSurface()) tv.play(clips)
}
function replayHighlight(shot) {
  if (!shot?.highlight) return
  const wind = windAt(round)
  if (!ranked) rememberShot(course, round.hole, wind, shot)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    tv.instant(course, round.hole, wind, shot)
}
const hole = () => course.holes[round.hole]
const player = () => round.players[round.active]
const canPreview = () =>
  !tv.active && !flight && !waitingForSettle && !lock && round?.stage === 'play' && (!socket || phase === 'ready')
const ownTurn = () => canPreview() && flyoverProgress === null && (!socket || seat === round.active)
function updateControls() {
  hud.controls(club === 5 && Boolean(round), !ownTurn() || Boolean(swingState))
  $('game').classList.toggle('scouting', Boolean(round && flyoverProgress !== null))
  $('game').classList.toggle('tracking', Boolean(round && flight))
  const canSwing = ownTurn()
  $('swing').disabled = !canSwing
  for (const id of ['club', 'left', 'right']) $(id).disabled = !canSwing || Boolean(swingState)
  if (lab) $('club').disabled = true
  for (const id of ['stop', 'spin']) {
    $(id).disabled = $('club').disabled || club === 5
    $(id).setAttribute('aria-pressed', String(spin === id))
  }
  if ($('club').disabled) bag.close()
  const flyoverButton = $('flyover')
  flyoverButton.disabled = Boolean(lab) || !canPreview() || Boolean(swingState)
  flyoverButton.querySelector('span').textContent = flyoverProgress === null ? 'Fly over hole' : 'End flyover'
}
function stopFlyover() {
  if (flyoverProgress === null) return
  flyoverProgress = null
  updateControls()
  if (document.activeElement === $('flyover') && ownTurn()) $('swing').focus({ preventScroll: true })
}
function aimChange(degrees) {
  aimAdjusted = true
  aim += (degrees * (club === 5 && hud.settings.fine ? 0.5 : 1) * Math.PI) / 180
  renderGuard.markInteractive(performance.now())
  scene?.markShadowDirty(350)
  readout()
}
const idleSwingHint = matchMedia('(pointer: coarse)').matches
  ? '3 taps · Gold then green'
  : 'Tap / Space · Gold then green'
$('swingHint').textContent = idleSwingHint
function updateSwing(position = CENTER, shownPower = suggestedPower) {
  const phase = swingState?.phase ?? 'idle'
  const meter = $('swingMeter')
  if (meter.dataset.phase !== phase) {
    meter.dataset.phase = phase
    const [label, hint, action] = {
      idle: ['Swing timing', idleSwingHint, 'Start swing'],
      power: ['Backswing', 'Set power at the gold tick', 'Set power'],
      strike: ['Downswing', 'Press at the green line', 'Strike ball'],
    }[phase]
    $('swingPhase').textContent = label
    $('swingHint').textContent = hint
    $('swing').querySelector('span').textContent = action
  }
  $('swingNeedle').style.left = position * 100 + '%'
  const percent = Math.round(shownPower * 100) + '%'
  $('powerVal').value = phase === 'idle' ? percent + (layupTarget() ? ' layup' : ' suggested') : percent
}
function resetSwing(hint) {
  const wasSwinging = Boolean(swingState)
  swingState = null
  updateSwing()
  if (hint) $('swingHint').textContent = hint
  updateControls()
  if (wasSwinging) {
    renderGuard.markInteractive(performance.now())
    forceRenderOnce = true
  }
}
function suggestPower() {
  const { ball } = player(),
    h = hole()
  const plan = survey(h)
  const target = layupTarget() ?? h.pin
  const rise = scene.elevationAt(target) - scene.elevationAt(ball)
  // The usual linear elevation allowance underestimates carry off the overlook.
  // Invert the flight parabola for a first bounce on the front apron.
  const landing = distance(ball, h.pin) - 19
  const yards = h.layout === 'plunge' && rise < -70 && club !== 5 && landing > 0
    ? landing / CARRY_SCALE / (1 - rise*CARRY_SCALE/(4*clubs[club].loft*landing))
    : playingDistance(distance(ball, target), rise, clubs[club])
  const full = range(h, ball, clubs[club])
  const puttYards = playingDistance(distance(ball, h.pin), scene.elevationAt(h.pin) - scene.elevationAt(ball), clubs[5])
  puttScale = puttMeter(puttYards, range(h, ball, clubs[5]))
  suggestedPower = club === 5 ? puttScale.suggested : Math.max(0.03, Math.min(1, yards / full))
  if (club === 0 && plan?.teePower && distance(ball, h.tee) < 0.01)
    suggestedPower = crossingPractice() ? 0.9 : plan.teePower
  $('powerTarget').style.left = (CENTER + (1 - CENTER) * suggestedPower) * 100 + '%'
}
function readout() {
  const degrees = (aim - bearing(player().ball, hole().pin)) * 180 / Math.PI
  const rounded = club === 5 ? Math.round(degrees * 2) / 2 : Math.round(degrees)
  $('angle').value = (((rounded % 360) + 540) % 360) - 180 + '°'
  const wind = windAt(round)
  const compass = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  const direction = compass[(Math.round((wind.heading * 4) / Math.PI) + 8) % 8]
  $('wind').textContent = wind.mph + ' mph toward ' + direction
  $('windArrow').style.transform = 'rotate(' + (wind.heading - aim) + 'rad)'
  if (!flight) {
    const ball = player().ball,
      h = hole()
    const ranges = clubs.map((c) => range(h, ball, c))
    ranges[5] *= puttScale.maximum
    bag.select(club, ranges)
    const yards = ranges[club]
    const orient = hud.settings.cupUp
    const onGreen = club === 5 && lie(h, ball) === 'Green'
    if (reading !== onGreen) {
      reading = onGreen
      chart.setAids(reading ? hud.settings : null)
      $('game').classList.toggle('putting-read', reading)
      $('greenRead').hidden = !reading
    }
    if (reading) {
      hud.show(h, ball, aim, (x, z) => scene.elevationAt({ x, z }), player().strokes + 1)
      if (hud.settings.feet) $('clubRange').textContent = Math.round(yards * 3) + ' ft'
    }
    chart.aim(h, ball, aim, yards, club === 5, orient)
    $('radar').setAttribute(
      'aria-label',
      club === 5
        ? 'Green with ' + (reading && !hud.settings.arrows ? '' : 'downhill arrows and ') +
          'straight putt line' + (orient ? ', cup above ball' : '')
        : 'Full ' + clubs[club].name + ' line, ' + Math.round(yards) + ' yards without wind',
    )
  }
}
function refresh(reset = true) {
  if (!round) return
  const h = hole(),
    p = player(),
    d = distance(p.ball, h.pin)
  if (loadedHole !== round.hole) {
    stopFlyover()
    scene.setHole(h, Boolean(lab))
    loadedHole = round.hole
    renderGuard.resetWarmup()
    renderGuard.markInteractive(performance.now())
    forceRenderOnce = true
  }
  if (!canPreview()) stopFlyover()
  const rise = scene.elevationAt(h.pin) - scene.elevationAt(p.ball)
  if (reset && !flight) {
    shotSetup = setupShot(h, p.ball, rise)
    aim = shotSetup.aim
    club = shotSetup.club
    aimAdjusted = false
    if (crossingPractice() && distance(p.ball, h.tee) < 0.01)
      aim = bearing(h.tee, h.pin) + 6 * Math.PI / 180
    suggestPower()
    resetSwing()
  }
  readout()
  showRegion(h)
  $('courseLabel').textContent = survey(h)?.alpine
    ? 'TIMBERFALL RIDGE  /  CANADIAN ROCKIES'
    : isCoastal(h) ? 'TIDELINE LINKS  /  MAINE' : course.name.toUpperCase()
  $('holeLabel').textContent = h.name
  const number = holeNumber(course, round.hole)
  let section = String(course.holes.length).padStart(2, '0')
  if (course.holes.length === 1 && Number.isInteger(course.practice)) section = 'PRACTICE'
  else if (course.holes.length === 9 && number > 9) section = 'BACK 9'
  $('holeStats').textContent =
    'HOLE ' + String(number).padStart(2, '0') + ' / ' + section + '  ·  PAR ' + h.par
  $('ownership').classList.toggle('solo', !socket && !ranked)
  $('ownership').textContent = flight
    ? 'BALL IN PLAY'
    : socket
      ? (seat === round.active ? 'YOUR TURN · ' : 'WATCHING · ') + 'P' + (round.active + 1)
      : ranked?.id === 'daily'
        ? 'DAILY HOLE'
        : ranked
          ? 'RANKED ROUND'
          : 'SOLO ROUND'
  $('shotStats').textContent = flight
    ? 'Following shot'
    : 'Stroke ' +
      (p.strokes + 1) +
      ' · ' +
      (d < 10 ? d.toFixed(1) : Math.round(d)) +
      ' yd · ' +
      lie(h, p.ball)
  const yardsUp = club === 5 ? Math.round(rise * 36) : Math.round(rise)
  $('elevation').textContent =
    flight || !yardsUp
      ? ''
      : Math.abs(yardsUp) + (club === 5 ? ' in ' : ' yd ') + (yardsUp > 0 ? 'uphill' : 'downhill')
  $('lastShot').textContent = flight ? '' : round.last
  if (!ownTurn() && swingState) resetSwing()
  updateControls()
}
function showCard() {
  const practice = course.practice && !socket && round.players.length === 1
  const daily = ranked?.id === 'daily'
  // Keep the last green and highlight replay intact. Once they finish, go
  // straight to the final card rather than asking to finish a second time.
  if (ranked && !daily && round.stage === 'card' && round.hole === course.holes.length - 1)
    nextHole(course, round)
  const done = round.stage === 'finished' || practice
  function viewBoard(id) {
    leave()
    openBoard(id)
  }
  const { wrap, art } = scorecard(course, round)
  if (boardsEnabled && (!done || practice || daily)) holeStandings(wrap, course, round, ranked)
  if (!done && socket && seat === 1) wrap.append(para('Player 1 advances the round.'))
  if (done && daily) {
    const info = para(ranked.result.name + '  ·  Daily rank #' + ranked.result.rank + '  ·  ' + ranked.date)
    info.className = 'posted'
    wrap.append(info)
  } else if (done && ranked) {
    round.winds = ranked.winds
    postScore(wrap, ranked, round, viewBoard)
  }
  if (done && round.target) {
    const total = round.players[0].scores.reduce((a, b) => a + b, 0)
    const message = total < round.target ? 'Challenge won' : total === round.target ? 'Tied' : 'Try again'
    wrap.append(para(message + '  ·  Your score ' + total + '  /  Target ' + round.target))
  }
  if (done && round.players.length === 1) addSharing(wrap, course, round, daily ? ranked.date : null)
  const actions = done
    ? [['Clubhouse', () => leave()]]
    : socket && seat === 1
      ? []
      : [
          [
            round.hole === course.holes.length - 1 ? 'Finish round' : 'Next hole',
            () => {
              if (socket) {
                send({ type: 'next' })
                return
              }
              if (ranked) ranked.holeStart = ranked.shots.length
              nextHole(course, round)
              if (ranked) {
                round.wind = ranked.winds[round.hole]
                saveRankedRound()
                if (round.stage !== 'finished') syncRankedCheckpoints(course, ranked).catch(() => {})
              }
              if (isSoloRound()) {
                round.winds[round.hole] ??= round.wind
                round.wind = round.winds[round.hole]
                saveSolo(course, round)
              }
              closeDialog()
              sync()
            },
          ],
        ]
  if (done && ranked) {
    const id = ranked.id
    actions.unshift(['Leaderboard', () => viewBoard(id)])
  }
  if (practice) {
    actions.unshift([
      'Play again',
      () => {
        closeDialog()
        startSolo(null)
      },
    ])
    const nine = practiceRoute(course.holes[0].layout)
    if (course.holes[0].layout && rankedCourses.has(nine))
      actions.splice(1, 0, ['Play nine', () => quickPlay(nine)])
  }
  if (done && daily)
    actions.splice(1, 0, [
      'Practice',
      () => {
        const challenge = dailyHole(Date.parse(ranked.date))
        leave()
        practiceDaily(challenge)
      },
    ])
  if (!done)
    actions.push([
      isSoloRound() ? 'Save & leave' : 'Leave round',
      isSoloRound() ? () => leave() : confirmExit,
    ])
  dialog(
    'card' + round.turn + done,
    daily
      ? 'DAILY HOLE  /  ' + ranked.date
      : course.name + (course.practice ? '  /  Practice' : '  /  Scorecard'),
    done && !daily && !practice ? 'Round complete' : hole().name,
    wrap,
    actions,
  )
  modal.classList.replace('club-dialog', 'score-sheet')
  $('modalHead').style.setProperty('--scenery', 'url("' + art + '")')
  if (done || !socket || seat === 0) {
    const primary = $('modalActions').firstElementChild
    primary.classList.add('primary')
    if (ranked && !daily) {
      // A long card can autofocus Share below the fold, hiding the results.
      primary.focus({ preventScroll: true })
      modal.scrollTop = 0
    }
  }
}
function sync() {
  refresh()
  if (socket && phase === 'offline') {
    dialog(
      'offline',
      privateMatch ? 'PRIVATE MATCH' : 'LAN ROUND',
      'Connection paused',
      para('Waiting for the other player to reconnect.'),
      [['Leave round', () => leave()]],
    )
    return
  }
  if (!tv.active && !flight && !waitingForSettle && round.stage !== 'play') {
    showCard()
    return
  }
  if (!['exit', 'help', 'dailyError'].includes(dialogKey)) closeDialog()
}
function skipSunset() {
  if (flight?.sunset == null) return false
  flight = null
  renderGuard.markInteractive(performance.now())
  forceRenderOnce = true
  sync()
  return true
}
$('world').addEventListener('click', skipSunset)
function animate(now) {
  frame = 0
  if (screen !== 'game') return
  if (tv.active) {
    if (!prevTvActive) {
      prevTvActive = true
      lastAnimateAt = 0
      renderGuard.clearPendingRender()
    }
    const tvCheck = renderGuard.beginFrame(now, { swingActive: false })
    if (tvCheck.tierChanged) scene?.applyQuality(tvCheck.quality)
    const tvDecision = renderGuard.shouldRender3D(now, { animating: true })
    if (tvDecision.render) {
      tv.draw(now)
      renderGuard.markRendered(now)
    }
    if (screen === 'game') frame = requestAnimationFrame(animate)
    return
  }
  if (prevTvActive) {
    prevTvActive = false
    lastAnimateAt = 0
    renderGuard.clearPendingRender()
  }
  if (!round) return
  const hasPrevFrame = lastAnimateAt > 0
  const frameDelta = hasPrevFrame ? now - lastAnimateAt : 16.7
  lastAnimateAt = now
  const frameCheck = renderGuard.beginFrame(now, {
    swingActive: Boolean(swingState),
    rafDelta: hasPrevFrame ? frameDelta : null,
  })
  if (frameCheck.tierChanged) {
    scene.applyQuality(frameCheck.quality)
    // M2: Never force a mid-swing render or buffer resize while the swing guard may be active.
    if (!swingState) forceRenderOnce = true
  }
  if (swingState?.input) {
    if (now >= swingState.contact) strike(swingState.input, now, swingState.commitment)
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
    const hit = shot.air?.rail?.hits[0]
    if (hit && !flight.heardImpact && fraction * shot.duration >= hit.at) {
      flight.heardImpact = true
      // Don't play a stale impact after reconnecting or returning to the tab.
      if (fraction * shot.duration - hit.at < 160) {
        if (hit.car !== undefined || hit.part === 'rail') ring([445, 1183, 1887, 2650], .46)
        else ring([152, 227, 343], .18)
      }
    }
    chart.follow(hole(), shot, ball, hud.settings.cupUp)
    direction = flight.shot.aim
    mode = 'flight'
    if (fraction >= 1 && lab && elapsed >= shot.duration + 650) {
      flight = null
      restartPutt(round)
      frame = requestAnimationFrame(animate)
      return
    }
    if (fraction >= 1 && !lab) {
      // The finish is local to the viewer. Never hold a network turn open.
      const sunset =
        !socket &&
        round.stage === 'card' &&
        ['lastlight','homeward'].includes(hole().layout) &&
        distance(ball, hole().pin) < 0.01 &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches
      if (!socket && flight.sunset === undefined) {
        replayHighlight(shot)
        if (tv.active) {
          if (sunset) flight.sunset = null
          else flight = null
          frame = requestAnimationFrame(animate)
          return
        }
      }
      if (sunset) {
        if (flight.sunset == null && hole().layout === 'homeward') ring([523, 1047, 1569, 2195], 2.6)
        flight.sunset ??= now
        flyover = (now - flight.sunset) / 5600
        mode = 'sunset'
      }
      if ((!sunset || flyover >= 1) && !waitingForSettle) {
        flight = null
        sync()
      }
    }
  }
  if (reading && !flight) chart.animate()
  const swingActive = Boolean(swingState)
  const animating = Boolean(flight || flyoverProgress !== null)
  const decision = renderGuard.shouldRender3D(now, {
    swingActive,
    animating,
    force: forceRenderOnce,
  })
  let renderWorkMs = 0
  if (decision.render) {
    forceRenderOnce = false
    const renderStart = diagnostics.enabled ? performance.now() : 0
    if (!flight && flyoverProgress) {
      const progress = flyoverProgress(now)
      if (progress >= 1) stopFlyover()
      else {
        mode = 'flyover'
        flyover = progress
      }
    }
    scene.render(ball, direction, now / 1000, {
      mode,
      lowView: reading && hud.low && mode !== 'flyover' && mode !== 'sunset',
      wind: windAt(round),
      flyover,
      shot: mode === 'sunset' ? null : shot,
      fraction,
      club,
      swingState,
      spin,
      awaitingShot: lock && !flight,
      elapsed,
    })
    if (diagnostics.enabled) renderWorkMs = performance.now() - renderStart
    renderGuard.markRendered(now)
  }
  if (diagnostics.enabled) {
    const currentHole = hole()
    const gameMode = lab
      ? 'putting-lab'
      : socket
        ? privateMatch
          ? 'private'
          : 'lan'
        : ranked?.id === 'daily'
          ? 'daily'
          : ranked
            ? 'ranked'
            : course.practice
              ? 'practice'
              : 'solo'
    const gamePhase = swingState
      ? 'swing:' + swingState.phase
      : flight
        ? 'flight'
        : flyoverProgress !== null
          ? 'flyover'
          : round.stage
    diagnostics.updateContext({
      ...scene.getRenderInfo(),
      quality: frameCheck.quality.name,
      renderGuardArmed: frameCheck.swingGuardArmed,
      renderGuardActive: !decision.render && decision.reason === 'swing-guard',
      hole: currentHole
        ? {
            id: ranked?.id || course.name,
            name: currentHole.name,
            index: round.hole,
            layout: currentHole.layout || '',
          }
        : null,
      mode: gameMode,
      phase: gamePhase,
    })
    diagnostics.recordFrame({
      rafDt: hasPrevFrame ? frameDelta : null,
      renderCycleMs: frameCheck.measuredCycleMs,
      renderMs: renderWorkMs,
      skipped: !decision.render,
      reason: decision.reason,
    })
    perfHud.refresh(now)
  }
  frame = requestAnimationFrame(animate)
}
function send(data) {
  if (socket?.readyState !== 1 || !round) return
  socket.send(JSON.stringify({ ...data, turn: round.turn, match }))
}
$('help').onclick = () => {
  const help = $('shotHelp').content.cloneNode(true)
  for (const el of help.querySelectorAll(lab ? '.round-help' : '.lab-help')) el.remove()
  dialog(
    'help',
    'THREE TAPS PER SWING',
    'How to play',
    help,
    [
      [
        'Back to round',
        () => {
          closeDialog()
          if (!lab) sync()
        },
      ],
    ],
  )
  $('modalBody').scrollTop = 0
}
function swing() {
  if (!ownTurn() || modal.open || swingState?.input) return
  const now = performance.now()
  if (!swingState) {
    if (isSoloRound() && !round.turn && soloSaveChanged(round)) return leave(quickPlayChanged)
    swingState = { phase: 'power', start: now, meter: club === 5 ? puttScale : null }
    updateControls()
    updateSwing(CENTER, 0)
    return
  }
  const timing = swingTiming(swingState, now)
  if (timing.expired) return resetSwing('Timing window missed. Start again.')
  if (swingState.phase === 'power') {
    const { meter } = swingState
    const pull = Math.max(0.01, timing.pull)
    const power = meter ? Math.max(0.001, timing.power) : pull
    swingState = { phase: 'strike', start: now, power, pull, meter }
    updateSwing(swingTiming(swingState, now).position, pull)
    return
  }
  const input = { type: 'swing', aim, club, spin, power: swingState.power, timing: timing.error }
  // H12: Bind committed swing to its originating mode, match, and turn so a network
  // disconnect can never turn a committed online strike into a local shot.
  const commitment = {
    mode: socket ? 'online' : ranked?.id === 'daily' ? 'daily' : 'local',
    match: socket ? match : '',
    turn: round.turn,
  }
  // Lock in the player's timing now, but start the shot and sound together
  // on the first rendered contact frame, including very early strikes.
  const release = 74 + Math.max(0, STRIKE_MS - (now - swingState.start)) * 0.32
  swingState = { ...swingState, input, commitment, release, contact: now + release }
}
function strike(input, now, commitment = null) {
  if (round && hole()?.layout === 'trestle') input = { ...input, trainMs: scene.trainContact(now) }
  spin = 'none'
  resetSwing()
  const mode = commitment?.mode ?? (socket ? 'online' : ranked?.id === 'daily' ? 'daily' : 'local')
  if (mode === 'online') {
    if (
      !socket ||
      socket.readyState !== 1 ||
      !round ||
      (commitment && (match !== commitment.match || round.turn !== commitment.turn))
    ) {
      // H12: Socket closed/closing before contact — do NOT run local physics; wait for reconnect.
      lock = true
      $('lastShot').textContent = 'Connection interrupted — waiting to reconnect…'
      updateControls()
      return
    }
    sound(input)
    lock = true
    send(input)
    refresh(false)
    return
  }
  sound(input)
  if (mode === 'daily') {
    if (ranked?.id === 'daily' && round) submitDaily(ranked, round.turn, input)
    return
  }
  if (!round || (commitment && round.turn !== commitment.turn)) return
  const shot = takeShot(course, round, input)
  if (shot) {
    if (ranked) {
      ranked.shots.push(input)
      const saved = saveRankedRound()
      if (round.stage === 'card') {
        if (round.hole === course.holes.length - 1) {
          ranked.finishSaved = saved
          finishRanked(ranked, round).then(refreshIfInLobby, () => {})
        } else {
          syncRankedCheckpoints(course, ranked).catch(() => {})
        }
      }
    } else if (isSoloRound()) saveSolo(course, round)
    flight = { shot, start: now }
    refresh(false)
  }
}
async function submitDaily(game, turn, input) {
  lock = true
  updateControls()
  $('lastShot').textContent = 'Saving swing…'
  try {
    const saved = await dailyShot(game, turn, input)
    if (ranked !== game) return
    const shot = takeShot(course, round, saved.last)
    round = saved.round
    ranked = saved
    lock = false
    flight = { shot, start: performance.now() }
    refresh(false)
  } catch (error) {
    if (ranked !== game) return
    dialog('dailyError', 'DAILY HOLE', 'Swing not confirmed', para(error.message), [
      [
        'Retry',
        () => {
          closeDialog()
          submitDaily(game, turn, input)
        },
      ],
      ['Clubhouse', () => leave()],
    ])
  }
}
function practiceDaily(challenge) {
  menu.load('tideline', challenge.hole.layout)
  sharedWinds = [challenge.wind]
  startSolo(null)
}
const openBoard = rankings(
  menu,
  (game) => {
    if (game.id === 'daily') course = dailyHole(Date.parse(game.date)).course
    else menu.load(game.id)
    startSolo(game, game.round)
  },
  practiceDaily,
  confirmDiscard,
)

const profile = playerProfile({
  boardsEnabled,
  openBoard,
  onOpen: () => { launchGeneration++ },
  // A returning player can launch straight from the lobby before the profile read resolves.
  onReady: (id) => { if (screen === 'game') scene?.selectGolfer(id) },
})

function confirmDiscard(saved, onDiscarded) {
  // Cancel any pending clubhouse launch and act on the displayed round only.
  launchGeneration++
  $('message').textContent = ''
  const isRanked = Boolean(saved.ticket)
  const progress = formatHoleProgress(saved.course, saved.round?.hole ?? saved.hole)
  const owner = saved.player ? ' for ' + saved.player : ''
  const note = para(
    isRanked
      ? 'This ends the round' + owner + ' on all devices. Posted scores stay on the leaderboard.'
      : 'This removes the saved round from this device. You won’t be able to resume it.',
  )
  note.setAttribute('role', 'status')
  function close() {
    closeDialog()
    refreshLobby()
  }
  function finish() {
    close()
    if (onDiscarded) onDiscarded()
    else $(isRanked && !$('playRanked').hidden ? 'playRanked' : 'solo').focus({ preventScroll: true })
  }
  function hidePrompt() {
    if (hideRanked(saved)) finish()
    else note.textContent = 'Couldn’t hide the save. Check this browser’s storage settings.'
  }
  const choices = [['Keep round', close], ['Discard round', discard]]
  if (isRanked && !onDiscarded) choices.push(['Hide on this device', hidePrompt])
  modal.setAttribute('aria-describedby', 'modalKicker modalBody')
  dialog(
    'discard',
    saved.course.name + ' · ' + progress,
    isRanked ? 'Discard ranked round?' : 'Discard Quick Play round?',
    note,
    choices,
  )
  const actions = $('modalActions')
  const [keep, remove, hide] = actions.children
  if (hide) hide.hidden = true
  keep.classList.add('primary')
  async function discard() {
    for (const button of actions.children) button.disabled = true
    try {
      if (isRanked) {
        note.textContent = 'Discarding ranked round…'
        await discardRanked(saved)
      } else if (!discardSolo(saved)) {
        throw new Error('The save changed or is unavailable. Check the clubhouse and try again.')
      }
    } catch (error) {
      note.textContent = error.message
      keep.textContent = 'Cancel'
      remove.textContent = 'Retry'
      if (hide) {
        note.textContent += ' You can hide this prompt and keep the shots on this device.'
        hide.hidden = false
      }
      for (const button of actions.children) button.disabled = false
      keep.focus()
      return
    }
    finish()
  }
}

function isSoloRound() {
  return round && !ranked && !socket && !course.practice && round.players.length === 1
}
function saveRankedRound() {
  if (ranked._finished) return false
  // Once claimed, a ticket removed by another tab must stay gone.
  const saved = saveRanked(ranked, { requireExisting: hasRankedSave })
  if (saved) hasRankedSave = true
  return saved
}
function exitText() {
  if (socket) return 'Leaving closes the round for both players. Refreshing reconnects automatically.'
  if (ranked?.id === 'daily') return 'Your Daily Hole progress is saved on the server. Resume from Daily Hole before midnight UTC.'
  if (ranked) {
    if (!ranked.shots?.length) {
      return 'No strokes recorded yet. Choose this course and format in Play Ranked to resume, start over or discard.'
    }
    if (ranked._finished) return 'Your score is on the leaderboard.'
    if (ranked._finishAttempt)
      return ranked.finishSaved === false
        ? 'This browser couldn’t save your last swing. Stay to confirm your score before leaving.'
        : 'Your score is awaiting confirmation. You can confirm it from the clubhouse.'
    const localSaved = saveRankedRound()
    const acked = ranked.ackedHoles || 0
    const warnSuffix = ranked.storageWarning ? ' ' + ranked.storageWarning : ''
    if (localSaved && acked > 0) {
      return (
        (ranked.splits?.front ? 'Your Front 9 is on the leaderboard. ' : '') +
        'Saved on this device. ' +
        acked +
        (acked === 1 ? ' hole verified.' : ' holes verified.') +
        ' Resume from the clubhouse or leaderboard to post your total.' +
        warnSuffix
      )
    }
    if (localSaved) {
      return (
        'Your ranked round is saved on this device (completed holes save to the server as each hole finishes). Resume from the clubhouse or leaderboard to finish all ' +
        course.holes.length +
        ' holes and post your total.' +
        warnSuffix
      )
    }
    if (acked > 0) {
      return (
        'This browser couldn’t save locally, but ' +
        acked +
        (acked === 1 ? ' completed hole is' : ' completed holes are') +
        ' saved on the server. Leaving may lose unsubmitted shots on the current hole.' +
        warnSuffix
      )
    }
    return (
      'This browser couldn’t save locally and no completed holes have synced to the server yet. Leaving will lose your current shots.' +
      warnSuffix
    )
  }
  if (course.practice) return 'Practice holes aren’t saved. You can restart this hole from Practice at any time.'
  if (isSoloRound() && !round.turn && savedSolo())
    return 'Your previous solo save is still available in the clubhouse.'
  if (isSoloRound() && saveSolo(course, round))
    return 'Your round is saved on this device. Choose Resume in the clubhouse to pick up here.'
  return 'This browser couldn’t save the round. Leaving will lose your progress.'
}
function resumeSolo(saved) {
  if (!saved) return refreshLobby()
  course = saved.course
  startSolo(null, saved.round)
}
$('resume').onclick = () => resumeSolo(savedSolo())
$('resumeRanked').onclick = async () => {
  const saved = savedRanked()
  if (!saved) return refreshLobby()
  const gen = ++launchGeneration
  $('resumeRanked').disabled = true
  $('message').textContent = saved.stage === 'finished' ? 'Checking your score…' : 'Resuming ranked round…'
  try {
    const resumed = await openBoard.resume(saved, () => gen === launchGeneration)
    if (resumed) $('message').textContent = ''
    else if (gen === launchGeneration) $('message').textContent = 'Round changed. Try Resume again.'
  } catch (err) {
    if (gen !== launchGeneration) return
    // B2: Preserve local save on transient/recoverable failures so the player can retry.
    refreshLobby()
    const retryHint =
      err instanceof ApiError && err.kind !== 'expired'
        ? ' Your local progress is kept — try Resume again.'
        : ''
    $('message').textContent = err.message + retryHint
  } finally {
    $('resumeRanked').disabled = false
  }
}
const quickPlayChanged = 'Your Quick Play save changed. Check the clubhouse and try again.'
function quickPlay(nine) {
  const target = nine ? rankedCourses.get(nine) : course
  if (target.practice) return startSolo(null)
  const fresh = newRound(target)
  const saved = pendingSoloSave(fresh)
  function start() {
    if (modal.open) closeDialog()
    if (nine) menu.load(nine)
    startSolo(null, null, fresh)
  }
  if (!saved?.round.turn) return start()
  launchGeneration++
  $('message').textContent = ''
  function cancel() {
    closeDialog()
    if (nine) showCard()
    else refreshLobby()
  }
  function choose(resume) {
    if (soloSaveChanged(fresh)) {
      cancel()
      if (nine) $('modalBody').prepend(para(quickPlayChanged))
      else $('message').textContent = quickPlayChanged
      return
    }
    if (!resume) return start()
    closeDialog()
    resumeSolo(saved)
  }
  const note = para('Resume where you left off, or start a new round on ' + target.name +
    '. Your first stroke in the new round replaces this save.')
  note.className = 'quick-play-warning'
  modal.setAttribute('aria-describedby', 'modalKicker modalBody')
  dialog(
    'replaceSolo',
    saved.course.name + ' · ' + formatHoleProgress(saved.course, saved.round.hole),
    'Resume Quick Play?',
    note,
    [
      ['Resume round', () => choose(true)],
      ['Replace round', () => choose(false)],
      ['Cancel', cancel],
    ],
  )
  $('modalActions').firstElementChild.classList.add('primary')
  $('modalActions').firstElementChild.focus()
}
$('solo').onclick = () => quickPlay()
function startSolo(game, previous, fresh) {
  launchGeneration++
  if (!playingSurface()) return
  ranked = game
  let openingShot
  hasRankedSave = Boolean(game && !game.storageWarning)
  round = previous || fresh || newRound(course)
  if (ranked) round.wind = ranked.winds[round.hole]
  else if (!previous) {
    round.target = challengeTarget
    round.winds = sharedWinds || [round.wind]
    round.wind = round.winds[0]
    if (crossingPractice()) round.wind = round.winds[0] = { heading: 0, mph: 18 }
    if (openingDrive && course.practice) {
      // Use a real opening stroke, including its wind and score. This
      // one-hole practice link never changes a ranked start or a save.
      const { mph, heading, degrees, club, power } = openingDrive
      round.wind = round.winds[0] = { heading: heading * Math.PI / 180, mph }
      const aim = bearing(hole().tee, hole().pin) + degrees * Math.PI / 180
      const shot = takeShot(course, round, { aim, club, power })
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        openingShot = flight = { shot, start: 0 }
    }
  }
  loadedHole = -1
  sync()
  if (openingShot) openingShot.start = performance.now() - openingShot.shot.duration + 2150
  if (ranked?.storageWarning) $('lastShot').textContent = ranked.storageWarning
}
$('left').onclick = () => aimChange(-1)
$('right').onclick = () => aimChange(1)
const swingButton = $('swing')
swingButton.onpointerdown = (event) => {
  if (event.isPrimary && event.button === 0 && !swingButton.disabled) swing()
}
// Pointer clicks arrive on release. Only accept clicks without a pointer
// here, so keyboard and assistive activation still work.
swingButton.onclick = (event) => {
  if (!event.pointerType && event.detail === 0) swing()
}
swingButton.oncontextmenu = (event) => event.preventDefault()
$('flyover').onclick = () => {
  renderGuard.markInteractive(performance.now())
  forceRenderOnce = true
  if (flyoverProgress !== null) {
    stopFlyover()
  } else if (canPreview() && !swingState && !modal.open) {
    flyoverProgress = flyoverClock(HOLE_FLYOVER_MS)
    updateControls()
  }
}
function confirmExit() {
  if (lab) return leave()
  const number = String(holeNumber(course, round.hole)).padStart(2, '0')
  const label = ranked?.id === 'daily' ? 'Daily Hole' : 'Hole ' + number
  dialog('exit', label + '  /  ' + hole().name, 'Return to clubhouse?', para(exitText()), [
    [
      'Keep playing',
      () => {
        closeDialog()
        sync()
      },
    ],
    [socket ? 'Leave round' : 'Clubhouse', () => leave()],
  ])
  $('modalActions').firstElementChild.classList.add('primary')
}
$('exitGame').onclick = confirmExit
document.addEventListener('keydown', (e) => {
  if (screen !== 'game' || modal.open) return
  if (tv.active) {
    if (e.key === 'Escape' || ([' ', 'Enter'].includes(e.key) && !$('broadcast').contains(e.target))) {
      e.preventDefault()
      if (tv.reel && e.key === 'Escape') $('endClip').click()
      else if (tv.reel && e.key === ' ') $('pauseClip').click()
      else tv.next()
    }
    return
  }
  if (['Escape', 'Enter', ' '].includes(e.key) && skipSunset()) {
    e.preventDefault()
    return
  }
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
  if (e.key === 'Escape' && display.full() && !swingState && flyoverProgress === null) {
    display.exit()
    return
  }
  if (e.key === 'Escape' && flyoverProgress !== null) {
    e.preventDefault()
    stopFlyover()
    return
  }
  if (!ownTurn()) return
  const active = document.activeElement
  if (
    e.code === 'Space' &&
    active?.id !== 'flyover' &&
    active !== $('puttingOptions') &&
    !active?.closest('#labPanel') &&
    !['SELECT', 'INPUT'].includes(active?.tagName)
  ) {
    e.preventDefault()
    if (!e.repeat) swing()
  } else if (e.key === 'Escape' && swingState && !swingState.input) {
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
  handleFocusLoss(false)
})
const online =
  lanEnabled &&
  createOnline({
    dialog,
    closeDialog,
    getCourse: () => course,
    connect: (join) => connect(null, join),
    leave,
  })
function connect(token = storedToken(), privateJoin = null) {
  launchGeneration++
  privateMatch = Boolean(privateJoin)
  phase = 'waiting'
  lock = false
  invite = ''
  loadedHole = -1
  dialog('connect', privateMatch ? 'PRIVATE MATCH' : 'LAN ROUND', 'Connecting…', para('Joining the round.'), [
    ['Cancel', () => leave()],
  ])
  const ws = new WebSocket(
    (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/socket',
  )
  socket = ws
  const handshake = privateMatch ? setTimeout(() => ws.close(), 10000) : null
  ws.onopen = () =>
    ws.send(
      JSON.stringify({
        type: 'join',
        protocol: PROTOCOL_VERSION,
        game: 'golf',
        ...(privateJoin || { token, course: token ? undefined : course }),
      }),
    )
  ws.onmessage = (e) => {
    if (socket !== ws) return
    const m = JSON.parse(e.data)
    if (m.type === 'seat') {
      clearTimeout(handshake)
      seat = m.seat
      match = m.match
      course = m.course
      invite = m.invite
      if (privateMatch) online.seat(m)
      else storeToken(m.token)
      return
    }
    if (m.type === 'ended' && m.reason === 'finished') {
      socket = null
      if (privateMatch) online.clear()
      storeToken(null)
      return
    }
    if (m.type === 'ended' || m.type === 'full' || m.type === 'replaced') {
      if (privateMatch) return leave(online.message(m))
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
      if (privateMatch) return online.waiting()
      const wrap = document.createElement('div')
      wrap.append(para('Open this address on a second computer connected to the same network.'))
      const field = document.createElement('input')
      field.readOnly = true
      field.value = invite
      field.setAttribute('aria-label', 'LAN invite address')
      field.onclick = () => field.select()
      wrap.append(field)
      dialog('waiting', 'LAN ROUND', 'Waiting on the tee', wrap, [['Leave round', () => leave()]])
      return
    }
    if (!playingSurface()) return
    tv.clear()
    if (!m.shot && waitingForSettle && m.round.turn === round.turn && phase === 'ready')
      replayHighlight(flight?.shot)
    round = m.round
    waitingForSettle = Boolean(m.shot)
    flight = m.shot ? { shot: m.shot, start: performance.now() - m.elapsed } : null
    sync()
  }
  ws.onclose = () => {
    clearTimeout(handshake)
    if (socket !== ws) return
    socket = null
    // H12: Clear any pending swing state cleanly so a committed online strike cannot
    // execute locally after disconnect.
    if (swingState) resetSwing()
    tv.clear()
    flight = null
    waitingForSettle = false
    lock = true
    if (privateMatch) return online.disconnected()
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
function restartPutt(previous) {
  const lastAim = aim
  round = lab.begin(previous)
  refresh()
  if (previous) {
    aim = lastAim
    readout()
  }
}
function openLab(start) {
  launchGeneration++
  $('chooser').close()
  if (!playingSurface()) return
  lab = hud.enterLab(restartPutt, start)
  course = lab.course
  loadedHole = -1
  restartPutt()
}
$('openLab').onclick = () => openLab()
if (lanEnabled) $('lan').onclick = online.open
if (!(lanEnabled && online.restore())) {
  if (lanEnabled && (params.has('lan') || storedToken())) connect()
  else if (params.has('putting')) openLab(params.get('start'))
  else if (boardsEnabled && params.has('daily')) {
    const date = params.get('daily')
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && date < dailyHole().date) {
      const archived = dailyHole(Date.parse(date))
      menu.load('tideline', archived.hole.layout)
      sharedWinds = [archived.wind]
      $('selectionMode').textContent = 'Daily practice  /  ' + date
    } else openBoard('daily')
  }
}
