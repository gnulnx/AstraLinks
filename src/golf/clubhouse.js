import './clubhouse.css'
import {
  tideline,
  tidelineBack,
  tidelineFull,
  coastalNine,
  distance,
  holeNumber,
  rankedCourses,
} from './course.js'
import { holeArt } from './hole-art.js'
import { drawMap } from './map.js'

const $ = (id) => document.getElementById(id)
const number = (n) => String(n).padStart(2, '0')
const yards = (h) => Math.round(distance(h.tee, h.pin))
function stats({ holes }) {
  const par = holes.reduce((a, h) => a + h.par, 0)
  const total = holes.reduce((a, h) => a + yards(h), 0)
  return [
    holes.length + (holes.length === 1 ? ' hole' : ' holes'),
    'Par ' + par,
    total.toLocaleString('en-US') + ' yd',
  ].join('   •   ')
}
const tips = {
  stormbreak: 'Fly the granite slot or let the sunny left shoulder feed your ball to the pin.',
  narrows: 'Carry the bay to the outer shelf or take the inland ridge and face a long iron.',
  quarry: 'Thread a rising drive between the stone cuts where the road turns inland.',
  bog: 'Run your second down a dry causeway between flooded cranberry beds.',
  kettle: 'Drop an iron into a hollow where the wind dies below the spruce tops.',
  hayfield: 'Clear the stone wall and catch a hidden downslope toward the harbor.',
  breakwater: 'Drive out of the trees into Atlantic wind as the harbor opens below.',
  keeper: 'Shape a drive past the keeper’s cottage toward the landward face of the striped light.',
  home: 'From the high saddle, carry the tidal gut in two to a green beneath the clubhouse porch.',
  landing: 'Cut across the inlet for a short wedge, or favor the broad approach above the docks.',
  ebb: 'Follow the bend in the marsh or take on the tidal channels in two.',
  cathedral: 'Aim inland of the beach to hold the sloping fairway below the cliffs.',
  whale: 'Catch the downhill run with a driver or lay up for a wedge along the spine.',
  bellows: 'Carry the chasm to the broad left side, or challenge the flag beside the breakers.',
  blowdown: 'Clear the bend through the spruce to open the approach into the clearing.',
  staircase: 'Ride the first downslope, then choose the terraces or the carry across the ravine.',
  glass: 'Land on the near shelf or run the ball through the dip toward the flag.',
  lastlight: 'Hug the bay for a shorter second shot toward the clubhouse.',
}
function routeCard(course) {
  const card = $('routeCard')
  $('routeTitle').textContent = course.name
  const body = card.querySelector('tbody')
  const foot = card.querySelector('tfoot')
  body.replaceChildren()
  foot.replaceChildren()
  function row(section, label, par, length, text) {
    const tr = section.insertRow()
    const title = document.createElement('th')
    title.scope = 'row'
    title.textContent = label
    tr.append(title)
    for (const value of [par, length, text]) tr.insertCell().textContent = value
  }
  let par = 0,
    total = 0
  for (const [i, h] of course.holes.entries()) {
    row(body, number(holeNumber(course, i)) + '\u00a0 ' + h.name, h.par, yards(h), tips[h.layout])
    par += h.par
    total += yards(h)
  }
  const count = course.holes.length
  const label = course === tideline ? 'Headland loop' : course === tidelineBack ? 'Wild Atlantic' : 'Total'
  row(
    foot,
    label,
    par,
    total.toLocaleString('en-US'),
    count + (count === 1 ? ' hole' : ' holes') + ' open for play',
  )
  card.showModal()
  card.scrollTop = 0
}
// Add future courses here. A course without scenic hole art uses its yardage maps.
const catalog = [
  {
    id: 'tideline',
    course: tideline,
    art: '/art/stormbreak-cove.webp',
    preview: holeArt,
  },
  { id: 'stock', course: coastalNine, art: '/art/tideline-links.webp' },
]
if (tidelineBack.holes.length)
  catalog.push({
    id: 'back',
    course: tidelineBack,
    practiceOnly: !rankedCourses.has('back'),
    art: holeArt(tidelineBack.holes.find((h) => h.layout === 'bellows') ?? tidelineBack.holes[0]),
    preview: holeArt,
  })
if (rankedCourses.has('full'))
  catalog.push({
    id: 'full',
    course: tidelineFull,
    art: holeArt(tidelineFull.holes.at(-1)),
    preview: holeArt,
  })
export function clubhouse(library, onSelect) {
  const chooser = $('chooser')
  const actions = Array.from(document.querySelectorAll('.arcade-list button'))
  let entries,
    selected,
    holeIndex,
    index,
    practice,
    active = 0
  const current = () => entries[selected]
  function restore() {
    const { course, art, preview } = current(),
      h = course.holes[holeIndex]
    const practiceNumber = h && holeNumber(course, holeIndex)
    $('selectionMode').textContent = h ? 'Practice   /   Hole ' + number(practiceNumber) : 'Selected course'
    $('selectionName').textContent = h ? h.name : course.name
    $('details').textContent = h
      ? 'Par ' + h.par + '   •   ' + yards(h) + ' yd   •   ' + course.name
      : stats(course)
    $('vista').style.backgroundImage = 'url("' + (h && preview ? preview(h) : art) + '")'
    $('routing').hidden = !preview
    $('playRanked').hidden = $('rankings').hidden || Boolean(h) || !rankedCourses.has(current().id)
    if (actions[active].hidden) highlight(0)
    $('soloLabel').textContent = h
      ? h.layout === 'stormbreak'
        ? 'Play Stormbreak'
        : 'Practice solo'
      : 'Quick play'
    onSelect(h ? { name: course.name, practice: practiceNumber, holes: [h] } : course)
  }
  function load(id, layout) {
    entries = [
      ...catalog,
      ...library().map(({ id, course }) => ({ id, course, art: '/art/tideline-links.webp' })),
    ]
    if (layout) id = tidelineBack.holes.some((h) => h.layout === layout) ? 'back' : 'tideline'
    selected = Math.max(
      0,
      entries.findIndex((e) => e.id === id),
    )
    holeIndex = layout ? current().course.holes.findIndex((h) => h.layout === layout) : -1
    if (current().practiceOnly && holeIndex === -1) holeIndex = 0
    restore()
  }
  function choose(i = -1) {
    if (i === -1 && entries[index].practiceOnly) {
      open(true, index)
      return
    }
    selected = index
    holeIndex = i
    chooser.close()
    $('message').textContent = ''
    restore()
    highlight(0, true)
  }
  function showCourse(step) {
    const { course, art } = entries[index]
    $('poster').style.backgroundImage = 'url("' + art + '")'
    $('coursePosition').textContent = 'Course  ' + number(index + 1) + ' / ' + number(entries.length)
    $('courseTitle').textContent = course.name
    $('courseStats').textContent = stats(course)
    $('poster').querySelector('.confirm').textContent = entries[index].practiceOnly
      ? 'Choose hole ▸'
      : 'Select course ▸'
    $('poster').setAttribute('aria-label', 'Select ' + course.name)
    $('courseDots').replaceChildren(
      ...entries.map(({ course, art }, i) => {
        const btn = document.createElement('button')
        btn.setAttribute('aria-label', course.name)
        btn.setAttribute('aria-current', String(i === index))
        const thumb = document.createElement('img'),
          label = document.createElement('span')
        thumb.src = art
        thumb.alt = ''
        label.textContent = course.name
        btn.append(thumb, label)
        btn.onclick = () => {
          const delta = i - index
          index = i
          showCourse(delta)
          $('poster').focus()
        }
        return btn
      }),
    )
    const rail = $('courseDots'),
      thumb = rail.children[index]
    rail.scrollLeft = thumb.offsetLeft - rail.offsetLeft - (rail.clientWidth - thumb.offsetWidth) / 2
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      $('poster').animate(
        [
          { opacity: 0.6, transform: 'translateX(' + Math.sign(step) * 4 + '%) scale(.98)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 200 },
      )
  }
  function showHoles() {
    const { course, preview } = entries[index]
    $('practiceName').textContent = course.name
    $('choices').replaceChildren(
      ...course.holes.map((h, i) => {
        const b = document.createElement('button')
        if (preview) b.style.backgroundImage = 'url("' + preview(h) + '")'
        else {
          const plan = document.createElement('canvas')
          plan.width = 155
          plan.height = 190
          drawMap(plan, h)
          b.append(plan)
        }
        const badge = document.createElement('span'),
          name = document.createElement('strong'),
          line = document.createElement('small')
        badge.textContent = number(holeNumber(course, i))
        name.textContent = h.name
        line.textContent = 'Par ' + h.par + '  •  ' + yards(h) + ' yd'
        b.append(badge, name, line)
        b.setAttribute('aria-pressed', String(index === selected && holeIndex === i))
        b.onclick = () => choose(i)
        return b
      }),
    )
  }
  function cycle(step) {
    index = (index + step + entries.length) % entries.length
    if (practice) showHoles()
    else showCourse(step)
  }
  function open(isPractice, start = selected) {
    practice = isPractice
    index = start
    $('chooseTitle').textContent = practice ? 'Practice' : 'Courses'
    $('carousel').hidden = practice
    $('practiceCourse').hidden = $('choices').hidden = !practice
    if (!chooser.open) chooser.showModal()
    cycle(0)
    const tile = $('choices').children[index === selected ? Math.max(holeIndex, 0) : 0]
    ;(practice ? tile : $('poster')).focus()
  }
  $('routing').onclick = () => routeCard(current().course)
  $('courses').onclick = () => open(false)
  $('practice').onclick = () => open(true)
  $('closeChoices').onclick = () => chooser.close()
  $('previous').onclick = $('prevCourse').onclick = () => cycle(-1)
  $('next').onclick = $('nextCourse').onclick = () => cycle(1)
  let swipe
  $('poster').onpointerdown = (e) => {
    swipe = e.clientX
    $('poster').setPointerCapture(e.pointerId)
  }
  $('poster').onpointerup = (e) => {
    if (Math.abs(e.clientX - swipe) > 42) cycle(e.clientX < swipe ? 1 : -1)
  }
  $('poster').onclick = (e) => {
    if (!e.detail || Math.abs(e.clientX - swipe) <= 42) choose()
  }
  chooser.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    const tiles = Array.from($('choices').children)
    const i = tiles.indexOf(document.activeElement)
    const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (practice && i >= 0) {
      const columns = getComputedStyle($('choices')).gridTemplateColumns.split(' ').length
      const delta = dx || (e.key === 'ArrowUp' ? -columns : columns)
      tiles[(i + delta + tiles.length) % tiles.length].focus()
    } else if (dx) {
      cycle(dx)
      if (!practice) $('poster').focus()
    }
    e.preventDefault()
  }
  function highlight(i, focus = false) {
    active = (i + actions.length) % actions.length
    actions.forEach((el, j) => el.classList.toggle('lit', active === j))
    if (focus) actions[active].focus({ preventScroll: true })
  }
  actions.forEach((btn, i) => {
    btn.onpointermove = btn.onfocus = () => highlight(i)
  })
  highlight(0)
  document.addEventListener('keydown', (e) => {
    if ($('lobby').hidden || document.querySelector('dialog[open]') || e.altKey || e.metaKey || e.ctrlKey)
      return
    if (e.key === 'Enter' && actions.includes(document.activeElement)) {
      e.preventDefault()
      if (!e.repeat) actions[active].click()
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      let next = active
      do next = (next + step + actions.length) % actions.length
      while (actions[next].hidden)
      highlight(next, true)
    } else if (e.key === 'Enter' && !e.repeat && document.activeElement === document.body) {
      e.preventDefault()
      actions[active].click()
    }
  })
  return { load, restore, current }
}
