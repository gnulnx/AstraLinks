import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createGolfHost } from '../server/host.js'
import { newRound } from '../src/golf/round.js'
import { starts, practiceGreen } from '../src/golf/green-read.js'

const host = createGolfHost({ port: 0, hostname: '127.0.0.1' })
const url = await host.listen()
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 860 },
    hasTouch: true,
    deviceScaleFactor: process.env.CI ? 0.5 : 1,
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => {
    if (new URL(r.url()).pathname.startsWith('/api/') && r.method() !== 'GET') errors.push(r.method())
  })
  const tap = id => page.tap('#' + id)
  const text = id => page.textContent('#' + id)
  const map = () => page.evaluate(() => document.getElementById('radar').toDataURL())
  const option = name => page.locator('[data-option=' + name + ']')
  await page.goto(url + '/?putting=1')
  await page.waitForSelector('#labPanel')
  assert.match(await text('labMetrics'), /30 ft.*−16 in.*−4.3%/)
  assert.match(await text('labBreak'), /← 3.0%.*→ 2.9%/)
  assert.equal(await page.locator('#labCompare, #cupUp').count(), 0)
  assert.equal(await option('cupUp').getAttribute('aria-pressed'), 'true')
  await tap('right')
  assert.equal(await text('angle'), '0.5°')
  assert.match(await text('labOffset'), /3.1 in R/)
  const animated = await map()
  await page.waitForFunction(before => document.getElementById('radar').toDataURL() !== before, animated)
  await option('motion').click()
  const still = await map()
  await page.waitForTimeout(160)
  assert.ok(await map() === still)
  for (const key of ['line', 'contrast', 'contours', 'arrows']) {
    const before = await map()
    await option(key).click()
    assert.ok(before !== await map(), key)
  }
  await tap('labNone')
  assert.equal(await text('labMetrics'), 'Distance10.0 yd')
  assert.ok(await page.isHidden('#labBreak'))
  assert.ok(await page.isHidden('#labOffset'))
  await tap('right')
  assert.equal(await text('angle'), '1.5°')
  assert.equal(await page.locator('#labSwitches [aria-pressed=true]').count(), 0)
  assert.ok(await page.isHidden('#shotStats'))
  await tap('labAll')
  assert.equal(await page.locator('#labSwitches [aria-pressed=true]').count(), 12)
  await option('cupUp').click()
  await option('motion').click()
  await tap('lowView')
  await page.selectOption('#spot', '4')
  await page.reload()
  await page.waitForSelector('#labPanel')
  assert.equal(await page.inputValue('#spot'), '4')
  assert.equal(await option('cupUp').getAttribute('aria-pressed'), 'false')
  assert.equal(await option('motion').getAttribute('aria-pressed'), 'false')
  assert.equal(await page.getAttribute('#lowView', 'aria-pressed'), 'true')
  assert.match(await text('labBreak'), /← 4.7%.*← 4.7%.*← 4.8%/)
  await tap('lowView')
  for (const [i, start] of starts.entries()) {
    await page.selectOption('#spot', String(i))
    assert.ok((await text('labMetrics')).includes(start.feet + ' ft'))
    assert.equal(await text('angle'), '0°')
    assert.ok(await page.isEnabled('#swing'))
  }
  await tap('labSettings')
  await page.setViewportSize({width:390,height:844})
  await page.selectOption('#spot', '1')
  const putt = async pull => page.evaluate(pull => {
    const clock = performance.now
    let now = performance.now()
    performance.now = () => now
    const swing = document.getElementById('swing')
    swing.click()
    now += 1350 * pull
    swing.click()
    now += 530
    swing.click()
    performance.now = clock
  }, pull)
  await putt(.5)
  await page.waitForSelector('#labFeedback')
  assert.match(await text('labFeedback'), /Sunk!.*1 of 1/)
  await tap('left')
  await putt(.1)
  await page.getByText(/1 of 2 made/).waitFor()
  assert.equal(await text('angle'), '-0.5°')
  await tap('labReset')
  assert.equal(await text('angle'), '0°')
  assert.equal(await page.evaluate(() => localStorage.getItem('astralinks.solo.v1')), null)
  await tap('exitGame')
  await tap('practice')
  await tap('openLab')
  assert.equal(await page.inputValue('#spot'), '1')
  await tap('exitGame')
  await tap('solo')
  assert.ok(await page.isHidden('#labPanel'))
  assert.ok(await page.isEnabled('#club'))
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown')
  await tap('puttingOptions')
  assert.ok(await page.isHidden('#labStarts'))
  assert.equal(await option('motion').getAttribute('aria-pressed'), 'false')
  assert.equal(await option('cupUp').getAttribute('aria-pressed'), 'false')
  await option('cupUp').click()
  await tap('labSettings')
  assert.ok(await page.isHidden('#labPanel'))
  assert.match(await page.getAttribute('#radar', 'aria-label'), /cup above ball/)
  // Resume a saved green and check that the normal round reads the same
  // preferences, including choices made while in the lab.
  const course = { name: 'Tideline Links', holes: [practiceGreen] }
  const round = newRound(course)
  round.winds = [round.wind]
  round.players[0].ball = starts[4].ball
  round.players[0].strokes = 3
  await page.evaluate(save => localStorage.setItem('astralinks.solo.v1', JSON.stringify(save)), { course, round })
  await page.clock.install()
  await page.goto(url + '/')
  await tap('resume')
  await page.waitForSelector('#greenRead')
  assert.match(await text('labMetrics'), /Stroke 4.*24 ft/)
  assert.match(await text('labBreak'), /← 4.7%/)
  await tap('puttingOptions')
  assert.equal(await option('cupUp').getAttribute('aria-pressed'), 'true')
  assert.equal(await option('motion').getAttribute('aria-pressed'), 'false')
  await option('breaks').click()
  assert.ok(await page.isHidden('#labBreak'))
  await page.keyboard.press('ArrowUp')
  assert.ok(await page.isHidden('#greenRead'))
  await page.keyboard.press('ArrowDown')
  assert.ok(await page.isVisible('#greenRead'))
  assert.ok(await page.isHidden('#labBreak'))
  // Separate real touch starts from releases. Holding the second press until
  // the green line and lifting must not strike the ball.
  const box = await page.locator('#swing').boundingBox()
  const finger = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const cdp = await page.context().newCDPSession(page)
  const down = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [finger] })
  const up = () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const phase = () => page.getAttribute('#swingMeter', 'data-phase')
  await page.clock.pauseAt(new Date(Date.now() + 1500))
  await down()
  assert.equal(await phase(), 'power')
  await up()
  assert.equal(await phase(), 'power')
  await page.clock.fastForward(675)
  await down()
  assert.equal(await phase(), 'strike')
  await page.clock.fastForward(530)
  await up()
  await page.clock.fastForward(100)
  assert.equal(await phase(), 'strike')
  await down()
  await page.clock.fastForward(100)
  assert.ok(await page.isDisabled('#swing'), 'third press should launch before release')
  await up()
  assert.deepEqual(errors, [])
  console.log('PASS six starts, map overlays, individual switches, low view, saved HUD, make, miss, reset, clean exit and press-only touch swings')
} finally {
  await browser.close()
  await host.close()
}
