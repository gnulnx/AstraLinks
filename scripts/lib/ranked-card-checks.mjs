import assert from 'node:assert/strict'
import { saveRanked } from '../../src/golf/progress.js'
import { checkControls } from './phone-checks.mjs'

// Seed an isolated Worker at the penultimate stroke of each nine, then use
// the real player controls, verification, standings and recovery UI.
export async function checkRankedCards(page, { url, dropNextReply }) {
  assert.equal(new URL(url).hostname, '127.0.0.1')
  page.setDefaultTimeout(45000)
  const errors = []
  const posts = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('request', (req) => {
    if (req.method() === 'POST') posts.push(new URL(req.url()).pathname)
  })
  let token
  const api = async (path, body) => {
    const res = await fetch(url + '/api/rankings/' + path, {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    })
    assert.ok(res.ok, path + ' returned ' + res.status)
    return res.json()
  }
  const { name, token: key } = await api('players', { name: 'TurnTester' })
  token = key
  const game = await api('full/start', {})
  const bump = { aim: 0, club: 5, power: 0.001, timing: 0, spin: 'none' }
  const shots = Array(12).fill(bump)
  const swing = () => page.evaluate(() => {
    for (let i = 0; i < 3; i++) document.getElementById('swing').click()
  })
  async function playTo(start, hole) {
    for (let i = start; i < hole; i++)
      await api('full/hole', { index: i, ticket: game.ticket, shots })
    const verified = await api('full/start', { resume: true })
    assert.equal(verified.completedHoles, hole)
    const values = { 'astralinks.player': token }
    const storage = { getItem: (k) => values[k] ?? null, setItem: (k, v) => { values[k] = v } }
    assert.ok(saveRanked({
      ...game, player: name, ackedHoles: hole, shots: [...verified.shots, ...Array(11).fill(bump)],
    }, { storage }))
    await page.evaluate((items) => Object.assign(localStorage, items), values)
    await page.reload()
    await page.tap('#resumeRanked')
    await page.waitForSelector('#swing:enabled')
    assert.match(await page.textContent('#shotStats'), /^Stroke 12/)
    posts.length = 0
  }
  await page.goto(url + '/?course=full')
  await playTo(0, 8)
  await swing()
  const front = page.locator('.ranked-result[value=tideline]')
  await front.waitFor()
  assert.match(await page.textContent('.ranked-results strong'), /Front 9 posted/)
  assert.match(await front.getAttribute('aria-label'), /Front 9, 108 strokes, New best, best ranks #1/)
  await checkControls(page, '.ranked-result #modalActions>button')
  await front.tap()
  await page.locator('.ranked-results li').filter({ hasText: name }).waitFor()
  assert.deepEqual(posts, ['/api/rankings/full/hole'])
  assert.equal((await api('full')).activeRound.completedHoles, 9)
  assert.equal((await api('tideline')).personal.score, 108)
  assert.equal((await api('back')).rows.length, 0)
  await page.getByRole('button', { name: 'Next hole' }).tap()
  await page.waitForSelector('#swing:enabled')
  assert.match(await page.textContent('#holeStats'), /HOLE 10/)
  await page.tap('#exitGame')
  assert.match(await page.textContent('#modalBody'), /Front 9 is on the leaderboard/)
  await page.locator('#modal').getByRole('button', { name: 'Clubhouse' }).tap()
  const portrait = page.viewportSize()
  await page.setViewportSize({ width: 568, height: 320 })
  await page.tap('#rankings')
  await page.waitForSelector('#rankAbandon')
  await checkControls(page, '#boardClose #boardCourses>button #boardFormats>button #boardHole #rankStart #rankDiscard #rankAbandon #backup')
  await page.tap('#boardClose')
  await page.setViewportSize(portrait)
  console.log('Front 9 posted at the turn without leaving All 18')

  // Only /finish should be in flight for the final shot. Break the connection
  // AFTER it commits. Both the board and the saved card must allow recovery.
  await playTo(9, 17)
  const lost = dropNextReply('/api/rankings/full/finish')
  await swing()
  await page.locator('.ranked-results button').filter({ hasText: 'Retry' }).waitFor()
  assert.equal(await page.textContent('#modalTitle'), 'Round complete')
  assert.equal(lost.committed?.score, 216)
  assert.deepEqual(posts, ['/api/rankings/full/finish'])
  assert.equal((await api('full')).activeRound, null)
  assert.equal((await api('back')).personal.score, 108)
  await page.reload()
  await page.locator('#resumeRanked').filter({ hasText: 'Confirm score' }).waitFor()
  await page.tap('#rankings')
  await page.tap('#boardFormats button[value=full]')
  await page.locator('#rankStart').filter({ hasText: 'Confirm score' }).waitFor()
  await page.tap('#boardClose')
  await page.tap('#resumeRanked')
  await page.waitForSelector('.ranked-result[value=full]')
  assert.deepEqual(posts, ['/api/rankings/full/finish', '/api/rankings/full/finish'])
  assert.deepEqual(await page.locator('.ranked-result').evaluateAll((els) => els.map((e) => e.value)),
    ['tideline', 'back', 'full'])
  await checkControls(page, '.ranked-result #modalActions>button')
  await page.setViewportSize({ width: 568, height: 320 })
  await checkControls(page, '.ranked-result #modalActions>button')
  await page.tap('.ranked-result[value=back]')
  await page.waitForSelector('#rankStart')
  assert.equal(await page.getAttribute('#boardFormats [aria-pressed=true]', 'value'), 'back')
  assert.match(await page.textContent('#myRank'), /Best 108/)
  await page.tap('#boardClose')
  assert.ok(await page.locator('#rankedSave').isHidden())
  for (const course of ['tideline', 'back', 'full']) assert.equal((await api(course)).rows.length, 1)
  assert.deepEqual(errors, [])
  console.log('All 18 posted once, recovered a lost finish response, opened Back 9 standings')
}
