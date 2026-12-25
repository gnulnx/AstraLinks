// Render the same mesh and lighting as the live preview. No screenshot server required.
import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { roster } from '../../src/golf/roster.js'

const root = new URL('../../', import.meta.url)
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  await page.route('http://studio.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/')
      return route.fulfill({
        contentType: 'text/html',
        body: `<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js",
        "three/addons/":"/node_modules/three/examples/jsm/"}}</script>`,
      })
    const file = new URL(
      (path.startsWith('/golf/') ? 'public' : '') + path.slice(path.startsWith('/golf/') ? 0 : 1),
      root,
    )
    return route.fulfill({
      body: await readFile(file),
      contentType: path.endsWith('.js') ? 'text/javascript' : 'model/gltf-binary',
    })
  })
  await page.goto('http://studio.test/')
  for (const id of roster) {
    const url = await page.evaluate(async (id) => {
      const T = await import('three')
      const { loadPlayer } = await import('/src/golf/players.js')
      const { studio, portraitPose } = await import('/src/golf/player-preview.js')
      const { scene, stand, club } = studio()
      const player = await loadPlayer(id)
      club.visible = false
      stand.add(player.scene)
      stand.rotation.y = id === 'liv' || id === 'kai' ? -0.34 : 0.18
      player.pose(portraitPose(0, id), 0)
      const renderer = new T.WebGLRenderer({ antialias: true, alpha: true })
      renderer.setSize(384, 384)
      renderer.toneMapping = T.ACESFilmicToneMapping
      renderer.toneMappingExposure = 1.12
      const camera = new T.PerspectiveCamera(16, 1, 0.02, 7)
      const y = id === 'maya' ? 1.79 : 1.752
      camera.position.set(1.665, y + 0.09, 0)
      camera.lookAt(0.05, y, 0)
      renderer.render(scene, camera)
      const thumb = document.createElement('canvas')
      thumb.width = thumb.height = 192
      const ctx = thumb.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(renderer.domElement, 0, 0, 192, 192)
      return thumb.toDataURL('image/webp', 0.94)
    }, id)
    await writeFile(
      new URL('public/golf/players/' + id + '.webp', root),
      Buffer.from(url.split(',')[1], 'base64'),
    )
  }
} finally {
  await browser.close()
}
