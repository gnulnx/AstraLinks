import assert from 'node:assert/strict'
import { join } from 'node:path'
import { timberfallBack } from '../../src/golf/course.js'
import { newRound, takeShot } from '../../src/golf/round.js'
import { checkControls } from './phone-checks.mjs'

export async function checkRoundControls(browser, url) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const tap = (id) => page.tap('#' + id)
  const text = (id) => page.textContent('#' + id)
  const action = (name) => page.locator('#modalActions').getByRole('button', { name }).tap()
  const read = () => page.evaluate(() => localStorage.getItem('astralinks.solo.v1'))
  const leave = async () => {
    await tap('exitGame')
    await action(/^clubhouse$/i)
  }
  const snap = async (name) => {
    if (process.env.CARD_PREVIEW)
      await page.screenshot({ path: join(process.env.CARD_PREVIEW, name + '.png') })
  }
  try {
    await page.goto(url + '/?course=timberfull')
    await tap('routing')
    assert.equal(await text('routeRegion'), 'CANADIAN ROCKIES')
    const close = page.getByRole('button', { name: 'Close scorecard' })
    const top = await close.boundingBox()
    assert.ok(top.y + top.height < 160)
    await page.locator('#routeRows').evaluate((el) => { el.scrollTop = el.scrollHeight })
    assert.deepEqual(await close.boundingBox(), top)
    await snap('scorecard-scrolled')
    await close.tap()
    await tap('routing')
    assert.equal(await page.locator('#routeRows').evaluate((el) => el.scrollTop), 0)
    await page.keyboard.press('Escape')
    assert.ok(await page.isHidden('#routeCard'))

    // Save a real local stroke and seed a second, independent ranked save.
    const wind = { mph: 12, heading: Math.PI }
    const stroke = { aim: 0, club: 5, power: 0.001, timing: 0 }
    const round = newRound(timberfallBack, 1, wind)
    round.winds = [wind]
    takeShot(timberfallBack, round, stroke)
    const original = JSON.stringify({ course: timberfallBack, round })
    const ranked = JSON.stringify({
      timberback: {
        id: 'timberback', ticket: 'fixture', winds: Array(9).fill(wind), shots: [stroke], savedAt: Date.now(),
      },
    })
    await page.evaluate(([solo, ranked]) => {
      localStorage.setItem('astralinks.solo.v1', solo)
      localStorage.setItem('astralinks.ranked.v1', ranked)
    }, [original, ranked])
    await page.goto(url + '/?practice=staircase')
    await tap('solo')
    await tap('help')
    await page.setViewportSize({ width: 844, height: 390 })
    const steps = page.locator('.swing-steps li')
    assert.equal(await steps.count(), 3)
    assert.match(await steps.nth(1).textContent(), /gold/)
    assert.match(await steps.last().textContent(), /green/)
    const third = await steps.last().boundingBox()
    assert.ok(third.y + third.height <= (await page.locator('#modalActions').boundingBox()).y)
    await snap('swing-help')
    await page.keyboard.press('Escape')
    await leave()
    assert.equal(await text('soloLabel'), 'Quick play')
    assert.match(await text('selectionMode'), /Tideline Links.*Back 9/)
    const controls = '#solo #playRanked #replayPractice #routing #resume #discardSolo #resumeRanked #discardRanked'
    for (const [width, height] of [[320, 568], [568, 320], [750, 340], [390, 844]]) {
      await page.setViewportSize({ width, height })
      await checkControls(page, controls)
    }
    await snap('practice-return')
    await tap('routing')
    assert.equal(await text('routeRegion'), 'MAINE')
    await close.tap()
    await tap('replayPractice')
    assert.match(await text('holeStats'), /16.*PRACTICE/)
    await leave()
    await tap('practice')
    await tap('openLab')
    await tap('exitGame')
    await checkControls(page, controls)
    assert.equal(await text('soloLabel'), 'Quick play')
    assert.equal(await read(), original)

    await tap('solo')
    assert.match(await text('modalKicker'), /Timberfall Back Nine.*Hole 10/)
    assert.match(await text('modalBody'), /Tideline Back Nine.*first stroke/)
    await snap('quick-play-prompt')
    await page.keyboard.press('Escape')
    assert.ok(await page.isHidden('#modal'))
    await tap('solo')
    await action(/replace round/i)
    assert.match(await text('holeStats'), /10.*BACK 9/)
    assert.match(await text('courseLabel'), /TIDELINE/)
    await tap('swing')
    await leave()
    assert.equal(await read(), original, 'leaving before the strike keeps the original save')
    await tap('solo')
    await action(/resume round/i)
    assert.match(await text('courseLabel'), /TIMBERFALL/)
    assert.match(await text('shotStats'), /Stroke 2/)
    await leave()
    assert.equal(await text('selectionName'), 'Timberfall Ridge')
    assert.match(await text('selectionMode'), /Back 9/)

    const other = await context.newPage()
    await other.goto(url)
    await tap('solo')
    takeShot(timberfallBack, round, stroke)
    const newer = JSON.stringify({ course: timberfallBack, round })
    await other.evaluate((data) => localStorage.setItem('astralinks.solo.v1', data), newer)
    await action(/replace round/i)
    assert.equal(await read(), newer)
    assert.match(await text('message'), /save changed/i)
    await tap('solo')
    await action(/replace round/i)
    await other.evaluate(() => localStorage.removeItem('astralinks.solo.v1'))
    await tap('swing')
    assert.ok(await page.isVisible('#lobby'))
    assert.equal(await read(), null, 'a stale tee must not resurrect a discarded round')
    await other.evaluate((data) => localStorage.setItem('astralinks.solo.v1', data), newer)
    await other.close()

    // A practice ace opens the real end-of-hole card. Play nine must use
    // the same confirmation and Cancel must restore that exact card.
    await page.goto(url + '/?practice=stormbreak&wind=12,' + Math.PI + '&beat=3')
    await tap('solo')
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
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
    await action(/play nine/i)
    await action(/cancel/i)
    assert.match(await text('modalBody'), /Challenge won/)
    assert.equal(await read(), newer)
    await action(/play nine/i)
    await action(/replace round/i)
    assert.equal(await read(), newer)
    await page.evaluate(() => {
      for (let i = 0; i < 3; i++) document.getElementById('swing').click()
    })
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('astralinks.solo.v1')).round.turn === 1)
    assert.equal(JSON.parse(await read()).course.name, 'Tideline Links')
    assert.equal(await page.evaluate(() => localStorage.getItem('astralinks.ranked.v1')), ranked)
    assert.deepEqual(errors, [])
    console.log('PASS touch help, scorecard, practice return and Quick Play save protection')
  } catch (error) {
    await snap('controls-failure')
    throw error
  } finally {
    await context.close()
  }
}
