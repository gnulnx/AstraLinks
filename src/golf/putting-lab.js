import './putting-lab.css'
import { bearing, distance } from './course.js'
import { createTerrain } from './terrain.js'
import { newRound } from './round.js'
import { greenRead, offsetInches, practiceGreen, starts } from './green-read.js'

const $ = id => document.getElementById(id)
const labels = {
  feet: 'Distance in feet',
  rise: 'Elevation change',
  grade: 'Overall grade',
  breaks: 'Three-part break',
  offset: 'Aim offset',
  fine: 'Half-degree aim',
  arrows: 'Downhill arrows',
  motion: 'Moving arrows',
  contrast: 'Slope contrast',
  contours: 'Contour lines',
  line: 'Straight cup line',
}
const storageKey = 'astralinks.puttingLab.v1'
const signed = (n, precision = 0) => {
  const value = Math.abs(n).toFixed(precision)
  return +value ? (n > 0 ? '+' : '−') + value : value
}

export function puttingLab({ restart, redraw }) {
  const game = $('game')
  const course = { name: 'Putting Lab', holes: [practiceGreen], practice: 4 }
  const { height } = createTerrain(practiceGreen)
  let index = 0, read, tries, made, original = false
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const settings = Object.fromEntries(Object.keys(labels).map(key => [key, key !== 'motion' || !reduced]))
  let cupUp = true
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    for (const key in settings) if (typeof saved?.[key] === 'boolean') settings[key] = saved[key]
    if (typeof saved?.cupUp === 'boolean') cupUp = saved.cupUp
    if (Number.isInteger(saved?.index) && starts[saved.index]) index = saved.index
  } catch {}
  const options = () => original ? { arrows: true, rise: true } : settings
  game.classList.add('putting-lab')
  game.insertAdjacentHTML('beforeend', `
    <aside id="labPanel" aria-label="Putting lab">
      <small>Putting lab <b id="spotCount"></b></small>
      <h2>Cranberry Bog</h2>
      <div class="spot-row">
        <select id="spot" aria-label="Starting putt"></select>
        <button id="labReset" title="Reset aim and tally" aria-label="Reset aim and tally">↺</button>
      </div>
      <div class="lab-actions">
        <button id="labSettings" aria-controls="labOptions" aria-expanded="false">HUD options</button>
        <button id="labCompare" aria-pressed="false" title="Compare with the original green map and controls">Original</button>
      </div>
      <div id="labOptions" hidden>
        <div class="lab-presets"><small>Show</small><button id="labAll">All on</button><button id="labNone">All off</button></div>
        <div id="labSwitches"></div>
        <p>Arrows point downhill. Contours are 2 in apart in elevation.</p>
      </div>
    </aside>
    <div id="labFeedback" role="status" hidden></div>`)
  const info = game.querySelector('.shot-info')
  info.insertAdjacentHTML('beforeend', `<div id="greenRead">
    <div id="labMetrics"></div>
    <div id="labBreak" aria-label="Downhill side slope"></div>
    <div id="labOffset" title="Where the straight aim line crosses the cup’s distance"></div>
  </div>`)
  const switches = $('labSwitches')
  for (const [key, label] of Object.entries(labels)) {
    const button = document.createElement('button')
    button.dataset.option = key
    button.textContent = label
    button.onclick = () => {
      original = false
      settings[key] = !settings[key]
      if ((key === 'motion' || key === 'contrast') && settings[key]) settings.arrows = true
      if (key === 'arrows' && !settings.arrows) settings.motion = settings.contrast = false
      apply()
    }
    switches.append(button)
  }
  // A mouse click on a switch should not take over the space bar.
  $('labPanel').addEventListener('click', event => {
    if (event.detail && event.target.closest('button')) $('swing').focus({ preventScroll: true })
  })
  const spot = $('spot')
  starts.forEach(({ name, feet }, i) => spot.add(new Option(name + ' · ' + feet + ' ft', i)))
  spot.value = String(index)
  spot.onchange = () => {
    index = Number(spot.value)
    restart()
    spot.blur()
  }
  $('labReset').onclick = () => restart()
  function expand(open) {
    $('labOptions').hidden = !open
    $('labSettings').setAttribute('aria-expanded', String(open))
  }
  expand(matchMedia('(min-width: 1040px) and (min-height: 810px)').matches)
  $('labSettings').onclick = () => expand($('labOptions').hidden)
  $('labCompare').onclick = () => { original = !original; apply() }
  for (const id of ['labAll', 'labNone']) $(id).onclick = () => {
    original = false
    for (const key in settings) settings[key] = id === 'labAll'
    apply()
  }
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify({ ...settings, index, cupUp })) } catch {}
  }
  function apply() {
    save()
    const current = options()
    game.classList.toggle('lab-original', original)
    for (const button of switches.children)
      button.setAttribute('aria-pressed', String(Boolean(current[button.dataset.option])))
    $('labCompare').setAttribute('aria-pressed', String(original))
    $('labCompare').textContent = original ? 'Restore' : 'Original'
    redraw()
  }
  const metric = (label, value) => '<span><small>' + label + '</small><strong>' + value + '</strong></span>'
  return {
    course,
    options,
    get cupUp() { return cupUp },
    flip() { cupUp = !cupUp; apply() },
    get step() { return options().fine ? 0.5 : 1 },
    begin(previous) {
      const round = newRound(course)
      round.wind = { heading: 0.8, mph: 6 }
      const start = starts[index]
      round.players[0].ball = { ...start.ball }
      // This is a putt for par, never an ace or a ranked highlight.
      round.players[0].strokes = practiceGreen.par - 1
      if (!previous) {
        tries = made = 0
        $('labFeedback').hidden = true
        read = greenRead(start.ball, practiceGreen.pin, height)
        $('spotCount').textContent = (index + 1) + ' / ' + starts.length
        save()
      } else {
        tries++
        const success = previous.players[0].done
        if (success) made++
        const gap = distance(previous.players[0].ball, practiceGreen.pin) * 36
        const result = success ? 'Sunk!' : (gap < 36 ? Math.round(gap) + ' in' : (gap / 12).toFixed(1) + ' ft') + ' away'
        $('labFeedback').textContent = result + '   ·   ' + made + ' of ' + tries + ' made'
        $('labFeedback').hidden = false
      }
      return round
    },
    apply,
    controls(locked) {
      $('labPanel').inert = locked
      if (locked && matchMedia('(max-width: 800px), (max-height: 700px)').matches) expand(false)
    },
    show(aim) {
      const cfg = options()
      const { feet, inches, grade, breaks } = read
      $('labMetrics').innerHTML =
        metric('Distance', cfg.feet ? Math.round(feet) + ' ft' : (feet / 3).toFixed(1) + ' yd') +
        (cfg.rise ? metric('Elevation', signed(inches) + ' in') : '') +
        (cfg.grade ? metric('Grade', signed(grade, 1) + '%') : '')
      $('labBreak').hidden = !cfg.breaks
      $('labBreak').innerHTML = breaks.map((n, i) => metric(['Start', 'Middle', 'Cup'][i],
        (Math.abs(n) < 0.05 ? '' : n < 0 ? '← ' : '→ ') + Math.abs(n).toFixed(1) + '%')).join('')
      const offset = offsetInches(feet, aim - bearing(starts[index].ball, practiceGreen.pin))
      $('labOffset').hidden = !cfg.offset
      $('labOffset').innerHTML = metric('Aim offset', offset === null ? 'Off line' :
        Math.abs(offset) < 0.05 ? 'Center' : Math.abs(offset).toFixed(1) + ' in ' + (offset < 0 ? 'L' : 'R'))
    },
    destroy() {
      game.classList.remove('putting-lab', 'lab-original')
      for (const id of ['labPanel', 'labFeedback', 'greenRead']) $(id).remove()
    },
  }
}
