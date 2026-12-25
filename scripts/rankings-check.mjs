import { chromium } from 'playwright'
import { createGolfHost } from '../server/host.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dataDir = mkdtempSync(join(tmpdir(), 'ranks-'))
const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
const url = await host.listen()
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
    deviceScaleFactor: process.env.CI ? 0.5 : 1,
  })
  page.setDefaultTimeout(process.env.CI ? 60000 : 20000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const snap = async (name) => {
    if (process.env.CARD_PREVIEW)
      await page.screenshot({ path: join(process.env.CARD_PREVIEW, name + '.png') })
  }
  await page.goto(url, { waitUntil: 'networkidle' })
  await snap('rank-home')
  const starts = []
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/rankings/') && path.endsWith('/start')) starts.push(path)
  })
  await page.click('#playRanked')
  await page.locator('#carousel').waitFor()
  assert.equal(await page.inputValue('#courseMode'), 'playRanked')
  assert.ok(await page.locator('#board').isHidden())
  await page.click('#courseRoutes button[value=tideline]')
  await page.click('#rankedTeeOff')
  await page.waitForSelector('#handle')
  assert.deepEqual(starts, [])
  assert.equal(await page.textContent('#boardTitle'), 'Tideline Links')
  assert.equal(await page.locator('#boardCourses').isVisible(), false)
  await page.click('#recover')
  assert.ok(await page.locator('#recoveryCode').isVisible())
  await page.click('#cancelCode')
  await page.click('#boardClose')
  await page.click('#rankings')
  await page.waitForSelector('#rankStart')
  assert.equal(await page.locator('#handle').isVisible(), false)
  assert.equal(await page.locator('#boardCourses button').count(), 4)
  assert.equal(await page.locator('#boardFormats button').count(), 3)
  await page.click('#boardCourses button[value=timberfall]')
  await page.click('#boardFormats button[value=timberfull]')
  assert.equal(await page.locator('#boardHole option').count(), 19)
  await page.selectOption('#boardHole', '17')
  await page.getByText(/Top 5/).waitFor()
  assert.equal(await page.locator('#boardCourses [aria-pressed=true]').getAttribute('value'), 'timberfall')
  assert.equal(await page.locator('#boardFormats [aria-pressed=true]').getAttribute('value'), 'timberfull')
  await page.selectOption('#boardHole', '')
  await page.getByText(/18 holes.*Par 72/).waitFor()
  await snap('rank-desktop')
  await page.setViewportSize({ width: 375, height: 740 })
  await page.click('#boardCourses button:last-child')
  assert.ok(await page.locator('#boardFormats').isHidden())
  await page.click('#rankStart')
  await page.waitForSelector('#handle')
  assert.equal(await page.textContent('#boardTitle'), 'Coastal Nine')
  assert.equal(await page.locator('#standings').isVisible(), false)
  assert.equal(await page.textContent('#rankStart'), 'Start ranked round')
  await snap('rank-phone')
  await page.fill('#handle', 'Captain_9')
  await page.click('#rankStart')
  await page.getByText('RANKED ROUND', { exact: true }).waitFor()
  assert.equal(await page.textContent('#courseLabel'), 'COASTAL NINE')
  await page.click('#exitGame')
  assert.match(await page.textContent('#modalBody'), /No strokes recorded yet/)
  assert.match(await page.textContent('#modalBody'), /Play Ranked/)
  assert.ok(await page.locator('#modal.club-dialog').isVisible())
  await page.keyboard.press('Escape')
  await page.locator('#modal').waitFor({ state: 'hidden' })
  await page.click('#exitGame')
  await page.locator('#modalActions button').last().click()
  await page.reload()
  await page.click('#rankings')
  await page.locator('#myRank').filter({ hasText: 'Captain_9' }).waitFor()
  await page.click('#boardClose')
  // A saved identity must only skip nickname entry, never the course choice.
  assert.deepEqual(starts, ['/api/rankings/stock/start'])
  starts.length = 0
  await page.click('#playRanked')
  await page.click('#closeChoices')
  assert.deepEqual(starts, [])
  for (const [id, section] of [
    ['tideline', '01 / 09'],
    ['back', '10 / BACK 9'],
    ['full', '01 / 18'],
    ['timberfall', '01 / 09'],
    ['timberback', '10 / BACK 9'],
    ['timberfull', '01 / 18'],
    ['stock', '01 / 09'],
  ]) {
    await page.click('#playRanked')
    await page.locator('#carousel').waitFor()
    if (id.startsWith('timber')) await page.click('#courseDots [aria-label="Timberfall Ridge"]')
    if (id === 'stock') await page.click('#courseDots [aria-label="Coastal Nine"]')
    assert.equal(await page.inputValue('#courseMode'), 'playRanked')
    assert.ok(await page.locator('#board').isHidden())
    assert.deepEqual(starts, [])
    await page.click('#courseRoutes button[value=' + id + ']')
    assert.deepEqual(starts, [])
    await page.click('#rankedTeeOff')
    if (id === 'stock') {
      // Coastal Nine already has an active ranked round from earlier in this session;
      // server-enforced active-round protection opens the board to Resume or confirm discard.
      await page.getByRole('button', { name: 'Resume ranked round' }).waitFor({ state: 'visible' })
      assert.equal(await page.locator('#rankDiscard').isVisible(), true)
      await page.click('#rankStart')
    }
    await page.getByText('RANKED ROUND', { exact: true }).waitFor()
    assert.deepEqual(starts, ['/api/rankings/' + id + '/start'])
    assert.equal((await page.textContent('#holeStats')).split('  ·  ')[0], 'HOLE ' + section)
    assert.equal(
      await page.textContent('#courseLabel'),
      id.startsWith('timber') ? 'TIMBERFALL RIDGE  /  CANADIAN ROCKIES' :
        id === 'stock' ? 'COASTAL NINE' : 'TIDELINE LINKS  /  MAINE',
    )
    await page.click('#exitGame')
    await page.locator('#modalActions button').last().click()
    starts.length = 0
  }
  // Lose a successful replacement response. The server has a new round,
  // but this browser still owns the old zero-stroke Back 9 save.
  const openBack = async () => {
    await page.click('#rankings')
    await page.click('#boardCourses button[value=tideline]')
    await page.click('#boardFormats button[value=back]')
    await page.getByRole('button', { name: 'Resume ranked round' }).waitFor()
  }
  const localTicket = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('astralinks.ranked.v1'))['Captain_9::back'].ticket)
  const original = await localTicket()
  await openBack()
  let replacement
  await page.route('**/api/rankings/back/start', async (route) => {
    const response = await route.fetch()
    replacement = (await response.json()).ticket
    await route.abort('connectionreset')
  }, { times: 1 })
  await page.click('#rankDiscard')
  await page.click('#rankDiscard')
  await page.locator('#boardStatus').filter({ hasText: 'Network error' }).waitFor()
  assert.ok(replacement && replacement !== original)
  assert.equal(await localTicket(), original)
  await page.reload()
  await openBack()
  await page.click('#rankStart')
  await page.getByText('RANKED ROUND', { exact: true }).waitFor()
  assert.equal(await localTicket(), replacement)
  await page.click('#exitGame')
  await page.locator('#modalActions button').last().click()
  console.log('PASS Back 9 recovery after a dropped replacement response')
  starts.length = 0
  await openBack()
  await page.click('#rankAbandon')
  assert.match(await page.textContent('#modalKicker'), /Tideline Back Nine.*Hole 10/)
  await page.keyboard.press('Escape')
  assert.equal(await page.textContent('#rankStart'), 'Resume ranked round')
  await page.click('#rankAbandon')
  await page.locator('#modal').getByRole('button', { name: 'Discard round' }).click()
  await page.locator('#rankStart').filter({ hasText: /^Play ranked$/ }).waitFor()
  assert.ok(await page.locator('#rankOptions').isHidden())
  assert.deepEqual(starts, [])
  await page.click('#boardClose')
  console.log('PASS discard an unplayed ranked round without starting a replacement')
  await page.click('#solo')
  await page.waitForSelector('#game')
  assert.equal(await page.textContent('#ownership'), 'SOLO ROUND')
  assert.deepEqual(errors, [])
  console.log('PASS ranked entry, browser identity, course choice and unranked solo')
} finally {
  await browser.close()
  await host.close()
  rmSync(dataDir, { recursive: true, force: true })
}
