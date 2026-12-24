import './clubhouse.css'
import './ranked-picker.css'
import './round-controls.css'
import {
  tideline,
  tidelineBack,
  tidelineFull,
  timberfall,
  timberfallBack,
  timberfallFull,
  practiceRoute,
  coastalNine,
  distance,
  holeNumber,
  rankedCourses,
} from './course.js'
import { survey } from './headland.js'
import { holeArt } from './hole-art.js'
import { drawMap } from './map.js'
import { rankedPreview } from './ranked-preview.js'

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
  $('routeRegion').textContent = survey(course.holes[0])?.alpine ? 'CANADIAN ROCKIES' : 'MAINE'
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
    row(
      body,
      number(holeNumber(course, i)) + '\u00a0 ' + h.name,
      h.par,
      yards(h),
      survey(h)?.tip ?? tips[h.layout],
    )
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
  $('routeRows').scrollTop = 0
}
// A course owns one poster. Its playable routes keep their original IDs
// for rankings, saved rounds, challenges and direct links.
const links = {
  name: tideline.name,
  region: 'Maine coast',
  art: '/art/stormbreak-cove.webp',
  routes: [{ id: 'tideline', label: 'Front 9', course: tideline, preview: holeArt }],
}
if (tidelineBack.holes.length)
  links.routes.push({
    id: 'back',
    label: 'Back 9',
    course: tidelineBack,
    practiceOnly: !rankedCourses.has('back'),
    art: holeArt(tidelineBack.holes.find((h) => h.layout === 'bellows') ?? tidelineBack.holes[0]),
    preview: holeArt,
  })
if (rankedCourses.has('full'))
  links.routes.push({
    id: 'full',
    label: 'All 18',
    course: tidelineFull,
    art: holeArt(tidelineFull.holes.at(-1)),
    preview: holeArt,
    combined: true,
  })
function courseCard(source) {
  const { id, course } = source
  const card = { name: course.name, art: '/art/tideline-links.webp', routes: [source] }
  if (course.holes.length === 18) {
    // Both nine-hole views keep a reference to the whole course for editing.
    const nine = (start) => ({ ...course, firstHole: start + 1, holes: course.holes.slice(start, start + 9) })
    card.routes = [
      { id: id + '/front', label: 'Front 9', course: nine(0), source },
      { id: id + '/back', label: 'Back 9', course: nine(9), source },
      { id, label: 'All 18', course, combined: true },
    ]
  }
  return card
}
const ridge = {
  name: timberfall.name,
  region: 'Canadian Rockies',
  art: holeArt(timberfall.holes[8]),
  routes: [
    { id: 'timberfall', label: 'Front 9', course: timberfall, preview: holeArt },
    {
      id: 'timberback',
      label: 'Back 9',
      course: timberfallBack,
      art: holeArt(timberfallBack.holes[3]),
      preview: holeArt,
    },
    {
      id: 'timberfull',
      label: 'All 18',
      course: timberfallFull,
      art: holeArt(timberfallFull.holes[17]),
      preview: holeArt,
      combined: true,
    },
  ],
}
const catalog = [links, ridge, courseCard({ id: 'stock', course: coastalNine })]

export function clubhouse(library, onSelect, onRanked) {
  const chooser = $('chooser')
  const poster = $('poster')
  const mode = $('courseMode')
  const ranked = new Option('Play ranked', 'playRanked')
  if (!$('rankings').hidden) mode.add(ranked)
  if ($('lan')) mode.add(new Option('Play a friend', 'lan'))
  const actions = Array.from(document.querySelectorAll('.arcade-list button'))
  let entries,
    selected,
    holeIndex,
    index,
    practice,
    rankedView,
    rankedRoute,
    rankedFormat,
    active = 0
  const cards = () => (rankedView ? catalog : entries)
  const current = () => selected.source ?? selected
  const selectedIndex = () => entries.findIndex((entry) => entry.routes.includes(selected))
  const preferred = (routes) => (routes.includes(selected) ? selected : routes[0])
  function restore(returning = false) {
    const { course, art, preview, label } = selected,
      entry = entries[selectedIndex()],
      h = course.holes[holeIndex]
    const practiceNumber = h && holeNumber(course, holeIndex)
    // A direct practice link still starts that hole. After playing it, put
    // the full route back on the main menu and leave a replay on the card.
    const replay = returning && h && !selected.practiceOnly
    $('replayPractice').hidden = !replay
    if (replay) $('replayPractice').setAttribute('aria-label', 'Replay hole ' + practiceNumber + ' · ' + h.name)
    $('selectionName').textContent = h ? h.name : entry.name
    $('vista').style.backgroundImage = 'url("' + (h && preview ? preview(h) : (art ?? entry.art)) + '")'
    $('routing').hidden = !preview
    if (h) {
      const hole = 'Hole ' + number(practiceNumber)
      const details = 'Par ' + h.par + '   •   ' + yards(h) + ' yd'
      $('selectionMode').textContent = replay
        ? entry.name + (label ? '   /   ' + label : '')
        : 'Practice   /   ' + hole
      $('details').textContent = replay ? hole + '   •   ' + details : details + '   •   ' + course.name
    } else {
      $('selectionMode').textContent = label ? 'Selected course   /   ' + label : 'Selected course'
      $('details').textContent = stats(course)
    }
    $('playRanked').hidden = $('rankings').hidden || !rankedCourses.has(selected.id)
    if (actions[active].hidden) highlight(0)
    $('soloLabel').textContent = h && !replay
      ? h.layout === 'stormbreak'
        ? 'Play Stormbreak'
        : 'Practice solo'
      : 'Quick play'
    onSelect(h && !replay ? { name: course.name, practice: practiceNumber, holes: [h] } : course)
  }
  $('replayPractice').onclick = () => {
    restore()
    $('solo').click()
  }
  function returnToClubhouse(played) {
    // Resumed games come from storage and can belong to a different
    // route than the last poster the player visited.
    if (played === selected.course) holeIndex = -1
    else if (played) {
      const saved = JSON.stringify(played)
      const route = entries.flatMap((entry) => entry.routes)
        .find(({ course }) => course.name === played.name && JSON.stringify(course) === saved)
      if (route) {
        selected = route
        holeIndex = -1
      }
    }
    restore(true)
  }
  function load(id, layout) {
    entries = [...catalog, ...library().map(courseCard)]
    if (layout) id = practiceRoute(layout) ?? 'tideline'
    selected = entries.flatMap((entry) => entry.routes).find((route) => route.id === id) ?? links.routes[0]
    holeIndex = layout ? selected.course.holes.findIndex((h) => h.layout === layout) : -1
    if (selected.practiceOnly && holeIndex === -1) holeIndex = 0
    restore()
  }
  function choose(route, i = -1) {
    selected = route
    holeIndex = i
    closePicker()
    $('message').textContent = ''
    restore()
    // Only an explicit choice starts play. Loading or restoring a round also calls restore().
    if (mode.value === ranked.value) onRanked(route.id)
    else $(mode.value).click()
  }
  function routeButtons(group, routes, active, select) {
    group.replaceChildren(
      ...routes.map((route) => {
        const button = document.createElement('button')
        button.textContent = route.label ?? (rankedView ? '9 holes' : 'Play course ▸')
        button.value = route.id
        if (practice || rankedView) button.setAttribute('aria-pressed', String(route === active))
        else if (route === active) button.setAttribute('aria-current', 'true')
        button.onclick = () => select(route)
        return button
      }),
    )
  }
  // Browsing is provisional. Only Tee off commits a route to the clubhouse.
  function selectRanked(route) {
    rankedRoute = route
    if (route.label) rankedFormat = route.label
    for (const btn of $('courseRoutes').children)
      btn.setAttribute('aria-pressed', String(btn.value === route.id))
    $('courseStats').textContent = stats(route.course)
    $('rankedBenefit').textContent = route.combined
      ? 'Counts toward all three leaderboards'
      : 'Counts toward the ' + (route.label ?? route.course.name) + ' leaderboard'
    $('rankedTeeOff').textContent = 'Tee off · ' + (route.combined ? '18 holes' : route.label ?? '9 holes')
    rankedView.show(route, cards()[index].art)
  }
  function enterRanked() {
    rankedView = rankedPreview(chooser, poster)
    rankedFormat = selected.label
    chooser.classList.add('ranked')
    mode.hidden = true
    $('chooseTitle').textContent = 'Play Ranked'
    $('closeChoices').textContent = '‹ Back'
    $('closeChoices').setAttribute('aria-label', 'Back to clubhouse')
    $('courseArrows').prepend($('previous'))
    $('courseArrows').append($('next'))
    $('courseStats').setAttribute('aria-live', 'polite')
    showCourse(0)
    poster.focus()
  }
  function leaveRanked() {
    if (!rankedView) return
    rankedView.dispose()
    rankedView = null
    chooser.classList.remove('ranked')
    $('closeChoices').textContent = '×'
    $('closeChoices').setAttribute('aria-label', 'Close menu')
    poster.before($('previous'))
    poster.after($('next'))
    $('courseStats').removeAttribute('aria-live')
  }
  function closePicker() {
    chooser.close()
    leaveRanked()
  }
  function showCourse(step) {
    const { name, art, routes, region } = cards()[index]
    const playable = routes.filter((route) => !route.practiceOnly)
    ranked.disabled = !playable.every((route) => rankedCourses.has(route.id))
    const position = number(index + 1) + ' / ' + number(cards().length)
    $('coursePosition').textContent = rankedView ? position : 'Course  ' + position
    $('courseTitle').textContent = name
    if (rankedView) {
      const active = playable.find((route) => route.label === rankedFormat) ?? playable[0]
      $('rankedRegion').textContent = region ?? 'Coastal course'
      routeButtons($('courseRoutes'), playable, active, selectRanked)
      selectRanked(active)
    } else {
      const active = preferred(playable)
      poster.style.backgroundImage = 'url("' + art + '")'
      $('courseStats').textContent = stats((playable.find((route) => route.combined) ?? active).course)
      routeButtons($('courseRoutes'), playable, active, choose)
    }
    $('courseDots').replaceChildren(
      ...cards().map(({ name, art }, i) => {
        const btn = document.createElement('button')
        btn.setAttribute('aria-label', name)
        btn.setAttribute('aria-current', String(i === index))
        if (rankedView) btn.textContent = name
        else {
          const thumb = document.createElement('img'),
            label = document.createElement('span')
          thumb.src = art
          thumb.alt = ''
          label.textContent = name
          btn.append(thumb, label)
        }
        btn.onclick = () => {
          const delta = i - index
          index = i
          showCourse(delta)
          poster.focus()
        }
        return btn
      }),
    )
    if (rankedView) return
    const rail = $('courseDots'),
      thumb = rail.children[index]
    rail.scrollLeft = thumb.offsetLeft - rail.offsetLeft - (rail.clientWidth - thumb.offsetWidth) / 2
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      poster.animate(
        [
          { opacity: 0.6, transform: 'translateX(' + Math.sign(step) * 4 + '%) scale(.98)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
        { duration: 200 },
      )
  }
  function showHoles() {
    const { name, routes } = entries[index]
    const nines = routes.filter((route) => !route.combined)
    $('practiceName').textContent = name
    const group = $('practiceRoutes')
    group.hidden = nines.length < 2
    const active = preferred(nines)
    routeButtons(group, nines, active, (route) => {
      for (const btn of group.children) btn.setAttribute('aria-pressed', String(btn.value === route.id))
      showTiles(route)
    })
    showTiles(active)
  }
  function showTiles(route) {
    const { course, preview } = route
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
        b.setAttribute('aria-pressed', String(route === selected && holeIndex === i))
        b.onclick = () => choose(route, i)
        return b
      }),
    )
  }
  function cycle(step) {
    const count = cards().length
    index = (index + step + count) % count
    if (practice) showHoles()
    else showCourse(step)
  }
  function open(isPractice, initialMode = 'solo') {
    leaveRanked()
    practice = isPractice
    mode.value = initialMode
    $('openLab').hidden = !practice
    mode.hidden = practice || mode.options.length === 1
    index = selectedIndex()
    $('chooseTitle').textContent = practice ? 'Practice' : 'Courses'
    $('carousel').hidden = practice
    $('practiceRoutes').hidden = true
    $('practiceCourse').hidden = $('choices').hidden = !practice
    if (!chooser.open) chooser.showModal()
    if (mode.value === ranked.value) return enterRanked()
    cycle(0)
    const tile = $('choices').children[Math.max(holeIndex, 0)]
    ;(practice ? tile : poster).focus()
  }
  $('routing').onclick = () => routeCard(selected.course)
  $('courses').onclick = () => open(false)
  $('playRanked').onclick = () => open(false, ranked.value)
  $('practice').onclick = () => open(true)
  mode.onchange = () => {
    if (mode.value === ranked.value) enterRanked()
  }
  $('rankedTeeOff').onclick = () => {
    if (rankedView && chooser.open) choose(rankedRoute)
  }
  $('closeChoices').onclick = closePicker
  chooser.onclose = () => {
    if (!chooser.open) leaveRanked()
  }
  $('previous').onclick = $('prevCourse').onclick = () => cycle(-1)
  $('next').onclick = $('nextCourse').onclick = () => cycle(1)
  let swipe
  poster.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || e.target.closest('button')) return
    swipe = e.clientX
    poster.setPointerCapture(e.pointerId)
  }
  poster.onpointerup = (e) => {
    if (e.isPrimary && poster.hasPointerCapture(e.pointerId) && Math.abs(e.clientX - swipe) > 42)
      cycle(e.clientX < swipe ? 1 : -1)
  }
  poster.onclick = (e) => {
    if (!rankedView && !e.target.closest('button') && Math.abs(e.clientX - swipe) <= 42)
      $('courseRoutes').querySelector('[aria-current]').click()
  }
  chooser.onkeydown = (e) => {
    if (e.target === mode) return
    if (e.target === poster && ['Enter', ' '].includes(e.key)) {
      e.stopPropagation()
      e.preventDefault()
      if (!rankedView) $('courseRoutes').querySelector('[aria-current]').click()
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    const tiles = Array.from($('choices').children)
    const i = tiles.indexOf(document.activeElement)
    const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    const group = e.target.closest('.route-options')
    if (group && dx) {
      const buttons = Array.from(group.children)
      buttons[(buttons.indexOf(e.target) + dx + buttons.length) % buttons.length].focus()
    } else if (rankedView && group && e.key === 'ArrowDown') {
      $('rankedTeeOff').focus()
    } else if (rankedView && e.target === $('rankedTeeOff') && e.key === 'ArrowUp') {
      $('courseRoutes').querySelector('[aria-pressed=true]').focus()
    } else if (!practice && e.key === 'ArrowDown') {
      $('courseRoutes').querySelector('[aria-current], [aria-pressed=true]').focus()
    } else if (!practice && e.key === 'ArrowUp') {
      poster.focus()
    } else if (practice && group && e.key === 'ArrowDown') {
      tiles[0].focus()
    } else if (practice && i >= 0) {
      const columns = getComputedStyle($('choices')).gridTemplateColumns.split(' ').length
      if (e.key === 'ArrowUp' && i < columns && !$('practiceRoutes').hidden) {
        $('practiceRoutes').querySelector('[aria-pressed=true]').focus()
        e.preventDefault()
        return
      }
      const delta = dx || (e.key === 'ArrowUp' ? -columns : columns)
      tiles[(i + delta + tiles.length) % tiles.length].focus()
    } else if (dx) {
      cycle(dx)
      if (!practice) poster.focus()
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
  return { load, restore: returnToClubhouse, current }
}
