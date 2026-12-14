import { caption, localClips, exhibitions, replayFrame } from './highlights.js'
import { rankedCourses } from './course.js'

const $ = (id) => document.getElementById(id)

export function broadcast(getScene, finish) {
  let current, list, position, start, paused
  function show(clip, course) {
    current = clip
    const { shot, index, name } = clip
    $('game').classList.add('broadcasting')
    $('broadcast').hidden = false
    $('pauseClip').hidden = $('endClip').hidden = !list
    $('nextClip').textContent = list ? 'Next' : 'Skip replay'
    $('pauseClip').textContent = 'Pause'
    $('clipSource').textContent = list ? 'Top Shots  /  ' + name : 'Instant replay'
    $('clipResult').textContent = shot.highlight.label
    $('clipDetail').textContent = caption(course, index, shot)
    $('clipProgress').style.transform = 'scaleX(0)'
    start = paused = null
  }
  function next() {
    if (!list) return finish(false)
    position = (position + 1) % list.length
    const clip = list[position]
    const course = rankedCourses.get(clip.id)
    const h = course.holes[clip.index]
    if (current?.id !== clip.id || current.index !== clip.index) getScene().setHole(h)
    show(clip, course)
  }
  function clear() {
    current = list = null
    $('game').classList.remove('broadcasting')
    $('broadcast').hidden = true
  }
  $('endClip').onclick = () => finish(true)
  $('nextClip').onclick = next
  $('pauseClip').onclick = () => {
    if (paused === null) paused = performance.now()
    else {
      if (start !== null) start += performance.now() - paused
      paused = null
    }
    $('pauseClip').textContent = paused === null ? 'Pause' : 'Play'
  }
  return {
    get active() {
      return Boolean(current)
    },
    get reel() {
      return Boolean(list)
    },
    clear,
    next,
    play(clips) {
      list = [...clips, ...localClips()]
      if (!list.length) list = exhibitions()
      if (!list.length) return finish(true)
      position = -1
      next()
    },
    instant(course, index, wind, shot) {
      show({ shot, wind, index }, course)
    },
    draw(now) {
      start ??= paused ?? now
      const { shot, wind } = current
      const { elapsed, fraction, ball, progress, done } = replayFrame(shot, (paused ?? now) - start, list)
      if (done) return next()
      $('clipProgress').style.transform = 'scaleX(' + progress + ')'
      getScene().render(ball, shot.aim, (paused ?? now) / 1000, {
        mode: 'flight',
        replay: list ? 'reel' : 'instant',
        wind,
        shot,
        fraction,
        elapsed,
      })
    },
  }
}
