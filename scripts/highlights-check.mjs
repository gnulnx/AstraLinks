import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGolfHost } from '../server/host.js'
import { tideline } from '../src/golf/course.js'
import { exhibitions } from '../src/golf/highlights.js'
import { newRound } from '../src/golf/round.js'

const dataDir = mkdtempSync(join(tmpdir(), 'astra-replay-'))
const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
const url = await host.listen()
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 860, height: 540 } })
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const snap = async (name) => {
    if (process.env.CARD_PREVIEW)
      await page.screenshot({ path: join(process.env.CARD_PREVIEW, name + '.png') })
  }
  await page.goto(url)
  await snap('clubhouse')
  await page.click('#rankings')
  await page.selectOption('#boardHole', '0')
  await page.getByText(/Top 5/).waitFor()
  await page.click('#boardClose')
  await page.click('#topShots')
  await page.getByText(/Top Shots.*Exhibition/).waitFor()
  await page.click('#pauseClip')
  assert.equal(await page.textContent('#pauseClip'), 'Play')
  await snap('exhibition')
  await page.click('#nextClip')
  assert.match(await page.textContent('#clipDetail'), /Hole 17/)
  await page.keyboard.press('Escape')
  await page.locator('#lobby').waitFor()

  // Fix the host wind, then use the real three-click driver meter on Stormbreak.
  await page.click('#playRanked')
  await page.click('#courseRoutes button[value=tideline]')
  await page.click('#rankedTeeOff')
  await page.fill('#handle', 'AcePilot')
  const random = Math.random
  try {
    Math.random = () => 0.5
    await page.click('#rankStart')
    await page.locator('#game').waitFor()
  } finally {
    Math.random = random
  }
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowUp')
  await page.evaluate(() => {
    let now = performance.now()
    performance.now = () => now
    const swing = document.getElementById('swing')
    swing.click()
    now += 1350 * 0.65712927627 ** (1 / 1.4)
    swing.click()
    now += 530 - 0.147720565 * 210
    swing.click()
    delete performance.now
  })
  await page.getByText('Instant replay').waitFor()
  assert.equal(await page.textContent('#clipResult'), 'Hole in one')
  await page.keyboard.press('Escape')
  await page.locator('.hole-board .current-score').waitFor()
  assert.match(await page.locator('.hole-board').innerText(), /AcePilot/i)
  const [winner] = await (await fetch(url + '/api/rankings/top-shots')).json()
  assert.equal(winner.name, 'AcePilot')
  await snap('ranked-ace')
  await page.getByRole('button', { name: 'Next hole' }).click()
  await page.locator('#holeLabel').filter({ hasText: 'The Narrows' }).waitFor()

  let peer, joined
  const connected = new Promise((resolve) => {
    joined = resolve
  })
  await page.routeWebSocket('**/socket', (ws) => {
    peer = ws
    ws.onMessage(() => {
      ws.send(JSON.stringify({ type: 'seat', seat: 0, course: tideline, match: 'test' }))
      joined()
    })
  })
  // Exercise the scorecard with a tie near the top and a player below the cut.
  await page.route('**/api/rankings/tideline/hole?index=0', (route) =>
    route.fulfill({
      json: {
        rows: [
          { name: 'AcePilot', rank: 1, score: 1 },
          { name: 'Chipper', rank: 2, score: 2 },
          { name: 'BirdieBee', rank: 2, score: 2 },
          { name: 'Putter', rank: 4, score: 3 },
          { name: 'Wedge', rank: 4, score: 3 },
        ],
        counts: [0, 1, 2, 7, 13, 2],
      },
    }),
  )
  await page.setViewportSize({ width: 1100, height: 760 })
  await page.goto(url + '/?lan=1')
  await connected
  const round = newRound(tideline, 2)
  round.turn = 6
  round.stage = 'card'
  round.players.forEach((p, i) => {
    p.scores = [i ? 1 : 5]
    p.done = true
    p.ball = tideline.holes[0].pin
  })
  const packet = { type: 'golf', phase: 'ready', round }
  const { shot } = exhibitions()[0]
  peer.send(JSON.stringify({ ...packet, shot, elapsed: shot.duration - 1000 }))
  await page.locator('#game').waitFor()
  assert.equal(await page.isVisible('.score-sheet'), false)
  peer.send(JSON.stringify(packet))
  await page.getByText('Instant replay').waitFor()
  await page.click('#nextClip')
  await page.locator('.hole-board .current-score').first().waitFor()
  assert.equal(await page.locator('.hole-board .current-score').count(), 2)
  assert.equal(await page.locator('.hole-board .current-score span:first-child').last().textContent(), '#24')
  await snap('hole-board')
  assert.deepEqual(errors, [])
  console.log('PASS Top Shots playback, hole picker, instant replay and both multiplayer standings')
} finally {
  await browser.close()
  await host.close()
  rmSync(dataDir, { recursive: true, force: true })
}
