// Capture only gameplay frames. Pass layout names to update individual holes,
// e.g. node scripts/timberfall-art.mjs veil stillwater
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { timberfallFull } from '../src/golf/course.js'

// Position along each hole's flyover. A null selects the address camera.
const frames = {
  firstcar: 0.385,
  moraine: 0.24,
  meadow: 0.35,
  trestle: 0.31,
  logjam: 0.58,
  fork: 0.395,
  spillway: 0.36,
  boathouse: 0.21,
  veil: 0.975,
  midstation: 0.325,
  needle: null,
  snowmelt: 0.37,
  plunge: 0.3,
  cloudbreak: 0,
  spine: 0.03,
  switchback: 0.15,
  stillwater: 0.19,
  homeward: null,
}
const requested = process.argv.slice(2)
const layouts = timberfallFull.holes.map((h) => h.layout)
for (const id of requested) if (!layouts.includes(id)) throw Error('Unknown layout ' + id)

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? [] :
      ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  })
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/capture.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><style>body{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas>',
    }),
  )
  for (const id of requested.length ? requested : layouts) {
    if (!(id in frames)) throw Error('Missing camera selection for ' + id)
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/capture.html')
    await page.evaluate(
      async ({ id, flyover }) => {
        const { createScene } = await import('/src/golf/scene.js')
        const { timberfallFull } = await import('/src/golf/course.js')
        const { setupShot } = await import('/src/golf/round.js')
        const hole = timberfallFull.holes.find((h) => h.layout === id)
        const canvas = document.querySelector('canvas')
        const s = createScene(canvas)
        const { aim, club } = setupShot(hole, hole.tee)
        const options = {
          mode: flyover === null ? 'aim' : 'flyover',
          wind: { heading: Math.PI / 2, mph: 8 },
          club,
          flyover,
          postcard: true,
        }
        s.setHole(hole)
        s.render(hole.tee, aim, 0, options)
        window.capture = () => {
          s.markShadowDirty()
          s.render(hole.tee, aim, 4, options)
          const out = document.createElement('canvas')
          out.width = 1248
          out.height = 702
          const ctx = out.getContext('2d')
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(canvas, 0, 0, out.width, out.height)
          s.dispose()
          const row = ctx.getImageData(0, out.height / 2, out.width, 1).data
          if (!row.some((channel, i) => channel !== row[i % 4])) throw Error('Blank course capture')
          return out.toDataURL('image/webp', 0.89)
        }
      },
      { id, flyover: frames[id] },
    )
    await page.waitForLoadState('networkidle')
    await page.waitForFunction(() => !document.querySelector('canvas').getContext('webgl2').isContextLost())
    const data = await page.evaluate(() => window.capture())
    if (errors.length || !data.startsWith('data:image/webp;base64,'))
      throw Error(errors.join('\n') || 'No WebP')
    const file = 'public/golf/holes/' + id + '.webp'
    await writeFile(file, Buffer.from(data.split(',')[1], 'base64'))
    console.log(file)
  }
} finally {
  await browser?.close()
  await server.close()
}
