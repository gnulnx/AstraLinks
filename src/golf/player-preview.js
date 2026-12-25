import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { displayDriver } from './golfer.js'
import { loadPlayer } from './players.js'
import { clubsAtAddress } from './pose.js'

const v = (x, y, z) => new Vector3(x, y, z)
const axis = v(0, 1, 0)
const yaw = (angle) => new Quaternion().setFromAxisAngle(axis, angle)
const shaft = clubsAtAddress[0].shaft.clone().normalize()

// The two clubhouse stances share the in-game bones. The club rests over the
// lead shoulder or is planted on the turf at the player's side.
export function portraitPose(time, id) {
  const breath = 0.005 * Math.sin(time * 1.9)
  const high = id === 'grant' || id === 'liv'
  const [turn, look, tilt, shift] = {
    grant: [-0.45, -0.24, 0.035, 0.016],
    liv: [-0.28, 0.13, -0.071, 0.023],
    kai: [0.5, 0.18, 0.04, -0.016],
    maya: [0.32, -0.11, -0.08, -0.02],
  }[id]
  const chest = yaw(turn + 0.03 * Math.sin(time * 0.86))
  chest.multiply(new Quaternion().setFromAxisAngle(v(1, 0, 0), high ? 0.032 : -0.035))
  const shoulder = v(0.018, 1.525 + breath, 0.0)
  const head = yaw(look + 0.07 * Math.sin(time * 0.8))
  head.multiply(new Quaternion().setFromAxisAngle(v(1, 0, 0), tilt))
  head.multiply(new Quaternion().setFromAxisAngle(v(0, 0, 1), id === 'kai' ? -0.096 : -0.043))
  const hips = yaw(turn * 0.78)
  const pelvis = v(0, 0.988, shift)
  const grip = high ? v(0.227, 1.505 + breath, -0.355) : v(0.298, 1.16, -0.314)
  const clubRotation = new Quaternion().setFromUnitVectors(
    shaft,
    high ? v(-0.755, 0.31, 0.592).normalize() : v(0.095, -1, 0.104).normalize(),
  )
  const arms = [-1, 1].map((side) => ({
    socket: v(0, -0.008, side * (id === 'maya' ? 0.184 : 0.202))
      .applyQuaternion(chest)
      .add(shoulder),
    elbow:
      side < 0
        ? high
          ? v(0.125, 1.192 + breath, -0.307)
          : v(-0.09, 1.225, -0.303)
        : id === 'kai' || id === 'grant'
          ? v(turn * 0.12, 1.201, 0.286)
          : v(-0.084, 1.232, 0.377),
    hand:
      side < 0
        ? grip
        : id === 'kai' || id === 'grant'
          ? v(0.109, 0.851, 0.288)
          : v(0.092, 0.975, 0.18 + shift),
  }))
  const handRotation = yaw(-0.9)
  const legs = [-1, 1].map((s) => ({
    hip: v(0, -0.045, 0.105 * s)
      .applyQuaternion(hips)
      .add(pelvis),
    knee: v(0.073, 0.508, 0.155 * s + 0.024),
    ankle: v(0.002, 0.105, 0.184 * s),
    toe: v(0.196, 0, 0.184 * s),
    q: yaw(-0.15 * s),
  }))
  return { pelvis, hips, shoulder, chest, head, grip, clubRotation, arms, legs, handRotation }
}

export function studio() {
  const scene = new Scene()
  const stand = new Group()
  const club = displayDriver()
  stand.add(club)
  scene.add(stand)
  scene.add(new HemisphereLight('#e4eeff', '#e8afa0', 1.26))
  for (const [x, y, z, color, power] of [
    [4, 4, -3, '#fff3e4', 2.4],
    [-4, 2.5, 2, '#fff3c2', 5.85],
    [1, 1, 4, '#b6e4ff', 0.92],
  ]) {
    const light = new DirectionalLight(color, power)
    light.position.set(x, y, z)
    scene.add(light)
  }
  return { scene, stand, club }
}

export function previewPlayer(host) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true })
  if (!gl) return null
  const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  const { scene, stand, club } = studio()
  const camera = new PerspectiveCamera(22, 1, 0.03, 12)
  let player,
    request = 0,
    frame,
    last = 0,
    rotation = 0,
    start,
    drag,
    requested
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'slider')
  canvas.setAttribute('aria-label', 'Rotate golfer')
  canvas.setAttribute('aria-valuemin', '0')
  canvas.setAttribute('aria-valuemax', '359')
  canvas.setAttribute('aria-valuenow', '0')
  host.append(canvas)
  function draw(now = performance.now()) {
    cancelAnimationFrame(frame)
    if (!player || document.hidden || gl.isContextLost()) return
    if (!motion.matches) frame = requestAnimationFrame(draw)
    if (last && now - last < 1000 / 30 && !motion.matches && !drag) return
    last = now
    const degrees = ((Math.round((rotation * 180) / Math.PI) % 360) + 360) % 360
    if (canvas.getAttribute('aria-valuenow') !== String(degrees))
      canvas.setAttribute('aria-valuenow', String(degrees))
    const t = motion.matches ? 0 : (now - start) / 1000
    const pose = portraitPose(t, player.id)
    stand.rotation.y = rotation + (motion.matches ? 0 : 0.23 * Math.exp(-t * 6))
    player.pose(pose, 0)
    club.position.copy(pose.grip)
    club.quaternion.copy(pose.clubRotation)
    renderer.render(scene, camera)
  }
  function fit() {
    const w = host.clientWidth,
      h = host.clientHeight
    if (!w || !h) return
    const ratio = Math.min(2, devicePixelRatio, Math.sqrt(1250000 / (w * h)))
    renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
    camera.aspect = w / h
    const height = Math.max(0.94 / camera.aspect, camera.aspect > 1.18 ? 0.78 : 1.27)
    const center = 2.07 - height * 0.5
    camera.position.set(height / (2 * Math.tan((11 * Math.PI) / 180)), center + 0.04, 0)
    camera.lookAt(0, center, 0)
    camera.updateProjectionMatrix()
    last = 0
    draw()
  }
  const observer = new ResizeObserver(fit)
  observer.observe(host)
  canvas.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    if (e.key === 'Home') rotation = 0
    else if (e.key === 'End') rotation = (359 * Math.PI) / 180
    else rotation += ((['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1) * Math.PI) / 12
    last = 0
    draw()
  }
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return
    drag = { x: e.clientX, rotation }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (!drag || !canvas.hasPointerCapture(e.pointerId)) return
    rotation = drag.rotation + (e.clientX - drag.x) * 0.012
    draw()
  }
  canvas.onlostpointercapture = () => {
    drag = null
  }
  function reset() {
    last = 0
    draw()
  }
  motion.addEventListener('change', reset)
  document.addEventListener('visibilitychange', reset)
  function fallback() {
    player?.dispose()
    player = null
    host.removeAttribute('data-model')
  }
  canvas.addEventListener('webglcontextlost', fallback)
  return {
    async show(id) {
      if (requested === id) return
      const version = ++request
      requested = id
      fallback()
      try {
        const next = await loadPlayer(id)
        if (version !== request) return next.dispose()
        player = next
        rotation = 0
        start = performance.now()
        stand.add(player.scene)
        fit()
        host.dataset.model = id
      } catch {
        if (version === request) {
          requested = null
          fallback()
        }
      }
    },
    dispose() {
      request++
      fallback()
      observer.disconnect()
      cancelAnimationFrame(frame)
      motion.removeEventListener('change', reset)
      document.removeEventListener('visibilitychange', reset)
      canvas.removeEventListener('webglcontextlost', fallback)
      club.traverse((o) => {
        o.geometry?.dispose()
        o.material?.dispose()
      })
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
