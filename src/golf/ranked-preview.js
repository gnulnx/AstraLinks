import { bearing } from './course.js'
import { holeArt } from './hole-art.js'
import { createRenderGuard } from './render-guard.js'
import { createScene } from './scene.js'

// Each route gets a short section of one of its actual hole flyovers.
// The round itself always starts at the first tee in the selected route.
const views = {
  tideline: [0, 0.55],
  back: [4, 0.47],
  full: [8, 0.45],
  timberfall: [0, 0.385],
  timberback: [2, 0.37],
  timberfull: [8, 0.966],
  stock: [0, 0.44],
}
const wind = { heading: Math.PI / 2, mph: 8 }

export function rankedPreview(chooser, poster) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let canvas, gl, scene, guard, frame, timer, hole, loaded, position, started
  let failed = false

  function pause() {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    guard?.clearPendingRender()
  }
  function release() {
    pause()
    if (!canvas) return
    canvas.removeEventListener('webglcontextlost', fallback)
    scene?.dispose()
    if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext()
    canvas.remove()
    canvas = gl = scene = guard = loaded = null
  }
  function fallback() {
    failed = true
    release()
  }
  function draw(now) {
    if (!chooser.open || document.hidden || motion.matches) return
    try {
      if (!canvas) {
        canvas = document.createElement('canvas')
        canvas.id = 'rankedView'
        canvas.setAttribute('aria-hidden', 'true')
        gl = canvas.getContext('webgl2', { antialias: true })
        if (!gl) return fallback()
        canvas.addEventListener('webglcontextlost', fallback)
        poster.prepend(canvas)
        guard = createRenderGuard({ idleDelayMs: 0 })
        scene = createScene(canvas, undefined, guard)
      }
      if (loaded !== hole) {
        scene.setHole(hole)
        loaded = hole
        started = now
      }
      const { quality } = guard.beginFrame(now)
      if (guard.shouldRender3D(now).render) {
        const pixels = canvas.clientWidth * canvas.clientHeight
        scene.applyQuality({
          ...quality,
          maxPixelRatio: Math.min(quality.maxPixelRatio, 1.2, Math.sqrt(1_600_000 / pixels)),
          shadowMapSize: Math.min(quality.shadowMapSize, 1024),
        })
        const t = (now - started) / 1000
        scene.render(hole.tee, bearing(hole.tee, hole.pin), t, {
          mode: 'flyover',
          postcard: true,
          flyover: position + 0.022 * Math.sin(t * 0.33),
          wind,
        })
        guard.markRendered(now)
        canvas.classList.add('ready')
      }
      frame = requestAnimationFrame(draw)
    } catch {
      fallback()
    }
  }
  function schedule() {
    pause()
    if (motion.matches) return release()
    // Keep the poster and every control interactive while the player browses
    // quickly. Only the last selection needs to build scenery or compile shaders.
    if (failed || document.hidden) return
    timer = setTimeout(() => { frame = requestAnimationFrame(draw) }, 280)
  }
  document.addEventListener('visibilitychange', schedule)
  motion.addEventListener('change', schedule)
  return {
    show(route, art) {
      const [index, point] = views[route.id] ?? [0, 0.5]
      const next = route.course.holes[index] ?? route.course.holes[0]
      if (hole === next) return
      hole = next
      position = point
      poster.style.backgroundImage = 'url("' + (hole.layout ? holeArt(hole) : art) + '")'
      canvas?.classList.remove('ready')
      schedule()
    },
    dispose() {
      document.removeEventListener('visibilitychange', schedule)
      motion.removeEventListener('change', schedule)
      release()
    },
  }
}
