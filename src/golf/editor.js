import { bearing, blankHole, distance, coastalNine, validCourse, TERRAIN_HEIGHT, TERRAIN_KINDS, TERRAIN_LIMIT, TERRAIN_SIZE } from './course.js'
import { drawMap } from './map.js'
import { createScene, HOLE_FLYOVER_MS } from './scene.js'
const $ = (id) => document.getElementById(id),
  key = 'astralinks.courses.v1'
export function library() {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]').filter(
      (e) => typeof e.id === 'string' && validCourse(e.course),
    )
  } catch {
    return []
  }
}
export function makeEditor(onSave, onClose) {
  let course,
    id,
    holeIndex,
    tool = 'pin',
    unproject,
    undo = [],
    dirty = false
  const current = () => course.holes[holeIndex]
  const say = (text) => {
    $('editMsg').textContent = text
  }
  function repaint() {
    unproject = drawMap($('plan'), current(), null, true)
    $('undo').disabled = !undo.length
  }
  function refresh() {
    $('cname').value = course.name
    $('hname').value = current().name
    $('par').value = current().par
    $('holes').replaceChildren(
      ...course.holes.map((h, i) => new Option(i + 1 + ' · ' + h.name, i)),
    )
    $('holes').value = holeIndex
    $('addHole').disabled = course.holes.length >= 18
    $('removeHole').disabled = course.holes.length === 1
    repaint()
  }
  function open(selected = coastalNine, sourceId = '') {
    course = structuredClone(selected)
    id = sourceId
    if (!sourceId) course.name = selected.name + ' — custom'
    holeIndex = 0
    undo = []
    dirty = false
    say('')
    refresh()
  }
  $('holes').onchange = (e) => {
    holeIndex = Number(e.target.value)
    undo = []
    refresh()
  }
  $('cname').oninput = (e) => {
    course.name = e.target.value
    dirty = true
  }
  $('hname').oninput = (e) => {
    current().name = e.target.value
    $('holes').selectedOptions[0].text = holeIndex + 1 + ' · ' + current().name
    dirty = true
  }
  $('par').onchange = (e) => {
    current().par = Number(e.target.value)
    dirty = true
  }
  $('addHole').onclick = () => {
    course.holes.push(blankHole(course.holes.length + 1))
    holeIndex = course.holes.length - 1
    undo = []
    dirty = true
    refresh()
  }
  $('removeHole').onclick = () => {
    if (
      course.holes.length === 1 ||
      !confirm('Remove this hole from the design?')
    )
      return
    course.holes.splice(holeIndex, 1)
    holeIndex = Math.min(holeIndex, course.holes.length - 1)
    undo = []
    dirty = true
    refresh()
  }
  function canReplace() {
    return !dirty || confirm('Discard unsaved course edits?')
  }
  $('newCourse').onclick = () => {
    if (!canReplace()) return
    course = { name: 'My course', holes: [blankHole(1)] }
    id = ''
    undo = []
    holeIndex = 0
    dirty = true
    say('')
    refresh()
  }
  $('back').onclick = () => {
    if (canReplace()) onClose()
  }
  const tools = {
    tee: ['Tee', 'Place the starting tee.'],
    pin: ['Pin', 'Place the cup and its putting green.'],
    fairway: ['Fairway', 'Add a bend to the nearest fairway segment.'],
    bunkers: ['Bunker', 'Place a sand bunker.'],
    water: ['Water', 'Place a pond.'],
    trees: ['Tree', 'Plant a tree.'],
    hill: ['Hill', 'Raise a smooth hill or ridge.'],
    valley: ['Valley', 'Carve a bowl or valley.'],
    rolls: ['Undulations', 'Add alternating crests and dips along the length of the brush.'],
    erase: ['Erase', 'Remove the nearest bend, hazard, tree, or terrain feature.'],
  }
  const isTerrainTool = () => TERRAIN_KINDS.includes(tool)
  for (const [id, limits, scale] of [
    ['terrainHeight', TERRAIN_HEIGHT, 1],
    ['terrainWidth', TERRAIN_SIZE, 2],
    ['terrainLength', TERRAIN_SIZE, 2],
  ]) {
    $(id).min = limits.min * scale
    $(id).max = limits.max * scale
    $(id).required = true
  }
  for (const [value, [label, help]] of Object.entries(tools)) {
    const b = document.createElement('button')
    b.textContent = label
    b.dataset.tool = value
    $('tools').append(b)
    b.onclick = () => {
      tool = value
      for (const btn of $('tools').children)
        btn.setAttribute('aria-pressed', btn === b)
      $('terrainBrush').hidden = !isTerrainTool()
      $('terrainHeightLabel').textContent = {
        hill: 'Height (yd)', valley: 'Depth (yd)', rolls: 'Amplitude (yd)',
      }[tool] ?? 'Height (yd)'
      $('toolHint').textContent = help + ' Click the map.'
    }
    if (value === tool) b.click()
  }
  $('plan').onclick = (e) => {
    const canvas = $('plan'),
      rect = canvas.getBoundingClientRect()
    const p = unproject(
        ((e.clientX - rect.left) * canvas.width) / rect.width,
        ((e.clientY - rect.top) * canvas.height) / rect.height,
      ),
      h = current()
    const terrain = isTerrainTool()
    const brush = terrain ? ['terrainHeight', 'terrainWidth', 'terrainLength'].map($) : []
    const invalid = brush.find((field) => !field.checkValidity())
    if (invalid) {
      invalid.reportValidity()
      return
    }
    if (terrain && h.terrain?.length >= TERRAIN_LIMIT) {
      say('This hole already has ' + TERRAIN_LIMIT + ' terrain features.')
      return
    }
    if (Array.isArray(h[tool]) && h[tool].length >= 32) {
      say('This hole already has 32 of that feature.')
      return
    }
    undo.push(structuredClone(h))
    if (undo.length > 50) undo.shift()
    if (terrain) {
      const [height, width, length] = brush.map((field) => field.valueAsNumber)
      ;(h.terrain ??= []).push({ ...p, kind: tool, height, rx: width / 2, rz: length / 2 })
    } else if (tool === 'tee' || tool === 'pin') h[tool] = p
    else if (tool === 'erase') {
      const nearby = ['fairway', 'bunkers', 'water', 'trees', 'terrain']
        .flatMap((group) =>
          (h[group] ?? []).map((v, i) => ({ group, i, d: distance(v, p) })),
        )
        .sort((a, b) => a.d - b.d)[0]
      if (nearby && nearby.d < 28) h[nearby.group].splice(nearby.i, 1)
    } else if (tool === 'fairway') {
      const line = [h.tee, ...h.fairway, h.pin]
      const costs = line
        .slice(1)
        .map(
          (b, i) =>
            distance(line[i], p) + distance(p, b) - distance(line[i], b),
        )
      h.fairway.splice(costs.indexOf(Math.min(...costs)), 0, p)
    } else
      h[tool].push(
        tool === 'water'
          ? { ...p, rx: 18, rz: 24 }
          : tool === 'bunkers'
            ? { ...p, rx: 10, rz: 13 }
            : p,
      )
    dirty = true
    say('')
    repaint()
  }
  $('undo').onclick = () => {
    course.holes[holeIndex] = undo.pop()
    dirty = true
    refresh()
  }
  const previewDialog = $('holePreview')
  let previewScene, previewFrame
  function playPreview() {
    cancelAnimationFrame(previewFrame)
    const hole = current()
    const start = performance.now()
    function render(now) {
      const progress = Math.min(1, (now - start) / HOLE_FLYOVER_MS)
      previewScene.render(hole.tee, bearing(hole.tee, hole.pin), now / 1000, {
        mode: 'flyover', wind: { mph: 0, heading: 0 }, flyover: progress,
      })
      if (progress < 1) previewFrame = requestAnimationFrame(render)
    }
    previewFrame = requestAnimationFrame(render)
  }
  $('previewHole').onclick = () => {
    const hole = current()
    if (!validCourse({ name: 'Preview', holes: [hole] })) {
      say('Give this hole a name and place the tee and pin on dry land at least 8 yards apart.')
      return
    }
    try {
      previewScene ??= createScene($('previewWorld'))
      previewScene.setHole(hole)
      $('previewTitle').textContent = hole.name + ' · Flyover'
      previewDialog.showModal()
      playPreview()
    } catch {
      say('The 3D hole preview needs WebGL 2.')
    }
  }
  $('replayPreview').onclick = playPreview
  previewDialog.onclose = () => {
    if (previewDialog.open) return
    cancelAnimationFrame(previewFrame)
    previewScene?.dispose()
    previewScene = null
  }
  function check() {
    if (validCourse(course)) return true
    say(
      'Give the course and every hole a name. Place the tee and pin on dry land at least 8 yards apart.',
    )
    return false
  }
  $('save').onclick = () => {
    if (!check()) return
    const list = library()
    if (!id)
      id =
        'course-' +
        Date.now().toString(36) +
        '-' +
        Math.random().toString(36).slice(2, 7)
    const existing = list.find((e) => e.id === id)
    if (existing) existing.course = course
    else list.push({ id, course })
    try {
      localStorage.setItem(key, JSON.stringify(list))
      dirty = false
      onSave(id)
    } catch {
      say(
        'Browser storage is full or unavailable. Export your course to keep a copy.',
      )
    }
  }
  $('exportCourse').onclick = () => {
    if (!check()) return
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(course, null, 2)], { type: 'application/json' }),
    )
    const a = document.createElement('a')
    a.href = url
    a.download =
      (course.name.replace(/[^a-z0-9-]/gi, '-') || 'course') + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }
  $('importCourse').onclick = () => {
    if (canReplace()) $('file').click()
  }
  $('file').onchange = async (e) => {
    try {
      const f = e.target.files[0]
      if (!f) return
      if (f.size > 240000) throw Error()
      const data = JSON.parse(await f.text())
      if (!validCourse(data)) throw Error()
      course = data
      id = ''
      holeIndex = 0
      undo = []
      dirty = true
      refresh()
      say('Course imported. Save it to your clubhouse.')
    } catch {
      say('Choose a valid golf course JSON file under 240 KB.')
    } finally {
      e.target.value = ''
    }
  }
  return open
}
