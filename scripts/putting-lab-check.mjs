import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createGolfHost } from '../server/host.js'
import { starts } from '../src/golf/green-read.js'

const host = createGolfHost({ port: 0, hostname: '127.0.0.1' })
const url = await host.listen()
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, hasTouch: true })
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
  await tap('right')
  assert.equal(await text('angle'), '0.5°')
  assert.match(await text('labOffset'), /3.1 in R/)
  const animated = await map()
  await page.waitForTimeout(160)
  assert.ok(await map() !== animated)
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
  await tap('labCompare')
  assert.ok(await page.isVisible('#shotStats'))
  await tap('labCompare')
  assert.ok(await page.isHidden('#shotStats'))
  assert.equal(await option('fine').getAttribute('aria-pressed'), 'false')
  await tap('labAll')
  assert.equal(await page.locator('#labSwitches [aria-pressed=true]').count(), 11)
  await tap('cupUp')
  await page.reload()
  assert.equal(await page.getAttribute('#cupUp', 'aria-pressed'), 'false')
  await tap('cupUp')
  for (const [i, start] of starts.entries()) {
    await page.selectOption('#spot', String(i))
    assert.ok((await text('labMetrics')).includes(start.feet + ' ft'))
    assert.equal(await text('angle'), '0°')
    assert.ok(await page.isEnabled('#swing'))
  }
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
  assert.equal(await page.locator('#labPanel').count(), 0)
  assert.ok(await page.isEnabled('#club'))
  assert.equal(await page.getAttribute('#cupUp', 'aria-pressed'), 'false')
  assert.deepEqual(errors, [])
  console.log('PASS six starts, map overlays, individual switches, comparison, make, miss, reset and clean exit')
} finally {
  await browser.close()
  await host.close()
}
