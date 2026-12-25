import { chromium } from 'playwright'
import { once } from 'node:events'
import express from 'express'
import assert from 'node:assert/strict'

const server = express().use(express.static('dist-static')).listen(0, '127.0.0.1')
await once(server, 'listening')
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('websocket', () => errors.push('Unexpected socket'))
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) errors.push('Unexpected API')
  })
  await page.goto(
    'http://127.0.0.1:' + server.address().port + '/?practice=stormbreak&wind=12,1&beat=3',
  )
  assert.equal(
    await page
      .locator('#daily, #lan, #rankings, #playRanked')
      .evaluateAll((els) => els.every((el) => el.hidden)),
    true,
  )
  assert.equal(await page.locator('#lan,#builder,#editor,#holePreview').count(), 0)
  assert.equal(await page.textContent('#soloLabel'), 'Play challenge')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.locator('#carousel').waitFor()
  assert.ok(await page.locator('#courseMode').isHidden())
  await page.keyboard.press('Escape')
  await page.tap('#openProfile')
  assert.ok(await page.locator('#profileTools').isHidden())
  await page.tap('#golferChoices [value=liv]')
  await page.waitForSelector('#athleteView[data-model=liv]')
  await page.tap('#useGolfer')
  assert.match(await page.getAttribute('#openProfile img', 'src'), /liv\.webp$/)
  await page.tap('#solo')
  await page.locator('#game').waitFor()
  assert.match(await page.textContent('#wind'), /12 mph/)
  assert.equal(await page.textContent('#holeLabel'), 'Stormbreak Cove')
  await page.tap('#exitGame')
  await page.locator('#modalActions button').last().tap()
  await page.tap('#practice')
  await page.tap('#practiceRoutes button[value=back]')
  await page.locator('#choices button').nth(4).tap()
  assert.ok(await page.locator('#game').isVisible())
  assert.equal(await page.textContent('#holeLabel'), 'The Bellows')
  assert.match(await page.textContent('#holeStats'), /14.*PRACTICE/)
  await page.goto('http://127.0.0.1:' + server.address().port + '/?practice=plunge&wind=8,1&beat=3')
  assert.equal(await page.textContent('#soloLabel'), 'Play challenge')
  await page.tap('#solo')
  await page.locator('#game').waitFor()
  assert.equal(await page.textContent('#holeLabel'), 'The Plunge')
  assert.match(await page.textContent('#holeStats'), /13.*PRACTICE/)
  assert.match(await page.textContent('#wind'), /8 mph/)
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.tap('#solo')
  await page.tap('#exitGame')
  await page.locator('#modalActions button').last().tap()
  await page.tap('#discardSolo')
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('#resume').isVisible())
  await page.tap('#discardSolo')
  await page.getByRole('button', { name: 'Discard round', exact: true }).tap()
  await page.reload()
  assert.ok(await page.locator('#resume').isHidden())
  assert.equal(await page.evaluate(() => localStorage.getItem('astralinks.solo.v1')), null)
  assert.deepEqual(errors, [])
  console.log(
    'PASS standalone build, keyboard menu, direct practice and same-wind challenge with no server requests',
  )
} finally {
  await browser.close()
  server.close()
}
