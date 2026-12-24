import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { timberfallFull, bearing } from '../../src/golf/course.js'
import { newRound, takeShot } from '../../src/golf/round.js'
import { trainClock, trainPeriod } from '../../src/golf/rail.js'

// Check the usable hit area, including overlays, after fonts and layout settle.
export async function checkControls(page, selectors) {
  const issues = await page.evaluate(async (selectors) => {
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    const errors = []
    if (document.documentElement.scrollWidth > innerWidth + 1) errors.push('horizontal page overflow')
    for (const selector of selectors.split(' ')) {
      const controls = document.querySelectorAll(selector)
      if (!controls.length) errors.push('missing ' + selector)
      for (const el of controls) {
        const { x, y, width, height, right, bottom } = el.getBoundingClientRect()
        const name = el.id || el.value || selector
        if (!width || !height || x < -1 || y < -1 || right > innerWidth + 1 || bottom > innerHeight + 1)
          errors.push(name + ' is outside the viewport')
        if (!el.contains(document.elementFromPoint(x + width / 2, y + height / 2)))
          errors.push(name + ' is covered')
        if (el.scrollWidth > el.clientWidth + 1) errors.push(name + ' clips its label')
        if (el.id === 'swing' && (width < 100 || height < (innerWidth > innerHeight ? 38 : 44)))
          errors.push('swing tap target is too small')
      }
    }
    return errors
  }, selectors)
  assert.deepEqual(issues, [])
}

// Inspect the actual WebGL projection in CSS pixels, including the header offset.
// The world canvas can fill the screen even when the swing panel hides the ball.
async function checkAddress(page, panorama) {
  await page.waitForSelector('#game:not([hidden]) #swing:enabled')
  if (panorama) {
    // The course renders a gradient until the textures arrive.
    await page.waitForFunction((sky) => [sky, 'conifers', 'limestone'].every((name) =>
      performance.getEntriesByName(location.origin + '/golf/' + name + '.webp').length > 0), panorama)
  }
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => window.__astralinksPerf.enable())
  await page.waitForFunction(() => {
    const { drawingBuffer, drawCalls, triangles, ballNdc } = window.__astralinksPerf.snapshot()
    const canvas = document.querySelector('#world')
    return ballNdc && drawCalls && triangles && drawingBuffer[0] === canvas.width &&
      Math.abs(canvas.width / canvas.height - canvas.clientWidth / canvas.clientHeight) < 0.01
  })
  const { gap, visible } = await page.evaluate(() => {
    const { ballNdc: [x, y, z] } = window.__astralinksPerf.snapshot()
    window.__astralinksPerf.disable()
    const canvas = document.querySelector('#world')
    const { left, top, width, height } = canvas.getBoundingClientRect()
    const cx = left + width * (1 + x) / 2
    const cy = top + height * (1 - y) / 2
    return {
      gap: document.querySelector('.controls').getBoundingClientRect().top - cy,
      visible: Math.abs(z) < 1 && document.elementFromPoint(cx, cy) === canvas,
    }
  })
  console.log('Ball clearance', gap.toFixed(1), 'CSS px')
  assert.ok(visible && gap >= 14, 'ball is covered or too close to the swing panel')
  await checkControls(page, '#exitGame #club #left #right #stop #spin #flyover #swing')
}

// Compare the projected ball on the first flyover frame with the active
// address camera. A course postcard can show the same hole from far away.
async function checkFlyover(page, capture, name) {
  const read = () => page.evaluate(() =>
    ['shotStats', 'angle', 'clubName', 'powerVal', 'wind'].map(id => document.getElementById(id).textContent))
  const before = await read()
  await page.evaluate(() => window.__astralinksPerf.enable())
  await page.waitForFunction(() => window.__astralinksPerf.snapshot().ballNdc)
  const [start, first] = await page.evaluate(async () => {
    const snapshot = () => window.__astralinksPerf.snapshot()
    const start = snapshot().ballNdc
    document.getElementById('flyover').click()
    const first = await new Promise(resolve => requestAnimationFrame(() => resolve(snapshot().ballNdc)))
    return [start, first]
  })
  assert.ok(first.every((v, i) => Math.abs(v - start[i]) < 0.001), name + ' jumped at launch')
  assert.ok(await page.isDisabled('#swing'))
  await page.waitForFunction(([x, y]) => {
    const { phase, ballNdc } = window.__astralinksPerf.snapshot()
    return phase === 'flyover' && Math.hypot(ballNdc[0] - x, ballNdc[1] - y) > 0.25
  }, start)
  await capture('flyover-' + name)
  await page.tap('#flyover')
  await page.waitForSelector('#swing:enabled')
  await page.waitForFunction(([x, y]) => {
    const { phase, ballNdc } = window.__astralinksPerf.snapshot()
    return phase !== 'flyover' && Math.hypot(ballNdc[0] - x, ballNdc[1] - y) < 0.01
  }, start)
  await page.evaluate(() => window.__astralinksPerf.disable())
  assert.deepEqual(await read(), before)
  if (name === 'fairway') {
    await page.tap('#flyover')
    await page.waitForSelector('#game.scouting')
    await page.waitForSelector('#game:not(.scouting) #swing:enabled')
    assert.deepEqual(await read(), before)
  }
}

// Save and reload the real No. 11 shot inside this disposable browser profile.
// A resumed hole must also fit the ball without the original flight animation.
async function needleRecovery(page, url, capture) {
  const course = timberfallFull
  const wind = { mph: 14, heading: 86 * Math.PI / 180 }
  const round = newRound(course, 1, wind)
  round.hole = course.holes.findIndex((hole) => hole.layout === 'needle')
  const { tee, pin } = course.holes[round.hole]
  round.winds = Array(round.hole + 1).fill(wind)
  round.players[0].scores = Array(round.hole).fill(4)
  round.players[0].ball = { ...tee }
  takeShot(course, round, { aim: bearing(tee, pin) - 4 * Math.PI / 180, club: 2, power: 1, timing: 0 })
  assert.equal(round.last, 'Clean strike · 181 yd · Rough')
  await page.evaluate((save) => localStorage.setItem('astralinks.solo.v1', save), JSON.stringify({ course, round }))
  await page.goto(url)
  await page.tap('#resume')
  await checkAddress(page, 'icefield')
  assert.equal(await page.textContent('#holeLabel'), 'The Needle')
  assert.equal(await page.textContent('#shotStats'), 'Stroke 2 · 27 yd · Rough')
  await capture('needle-recovery')
}

async function layupClubs(page, url, capture) {
  const pick = async (index) => {
    await page.tap('#club')
    await page.locator('#clubList button').nth(index).tap()
  }
  const check = async (club, angle, label) => {
    assert.equal(await page.textContent('#clubName'), club)
    assert.equal(await page.textContent('#angle'), angle)
    assert.equal(await page.textContent('#powerVal'), label)
    // The tick starts at the 20% address mark. Check its actual position
    // independently of the rounded percentage printed above the meter.
    const tick = await page.locator('#powerTarget').evaluate((el) => parseFloat(el.style.left))
    assert.ok(Math.abs(tick - (20 + 0.8 * parseInt(label, 10))) <= 0.401, club + ' gold tick')
  }
  await page.goto(url + '/?practice=fork&drill=approach')
  await page.tap('#solo')
  await page.waitForFunction(() => document.querySelector('#shotStats').textContent === 'Stroke 2 · 235 yd · Fairway')
  await check('8 Iron', '-7°', '84% layup')
  await pick(0)
  await check('Driver', '0°', '95% suggested')
  assert.match(await page.getAttribute('#radar', 'aria-label'), /Full Driver line, 250 yards/)
  await page.keyboard.press('ArrowDown')
  await check('3 Wood', '0°', '100% suggested')
  await pick(3)
  await check('8 Iron', '-7°', '84% layup')

  // Reopen real shots on each of the two routes that offer a layup.
  // On No. 6 a splash returns the player to the same fairway on stroke 4.
  for (const layout of ['fork', 'homeward']) {
    const fork = layout === 'fork'
    const course = timberfallFull
    const rad = Math.PI / 180
    const wind = fork ? { mph: 15, heading: 321 * rad } : { mph: 8, heading: 90 * rad }
    const round = newRound(course, 1, wind)
    round.hole = course.holes.findIndex((hole) => hole.layout === layout)
    round.winds = Array(round.hole + 1).fill(wind)
    const { tee, pin } = course.holes[round.hole]
    const player = round.players[0]
    player.scores = Array(round.hole).fill(4)
    player.ball = { ...tee }
    takeShot(course, round, {
      aim: bearing(tee, pin) + (fork ? -8 : 6) * rad, club: 0, power: fork ? 0.995 : 0.94, timing: 0,
    })
    if (fork) {
      takeShot(course, round, { aim: bearing(player.ball, pin) + 4 * rad, club: 3, power: 0.81, timing: 0 })
      assert.match(round.last, /^Penalty/)
    }
    await page.evaluate((save) => localStorage.setItem('astralinks.solo.v1', save), JSON.stringify({ course, round }))
    await page.goto(url)
    await page.tap('#resume')
    await checkAddress(page)
    if (fork) {
      assert.equal(await page.textContent('#shotStats'), 'Stroke 4 · 235 yd · Fairway')
      assert.equal(await page.textContent('#wind'), '15 mph toward NW')
      for (let i = 0; i < 6; i++) await page.tap('#right')
      await check('8 Iron', '-1°', '84% layup')
      await pick(0)
      await check('Driver', '-1°', '95% suggested')
      await capture('fork-driver')
      await checkFlyover(page, capture, 'fairway')
    } else {
      await check('5 Iron', '18°', '91% layup')
      await pick(0)
      await check('Driver', '0°', '91% suggested')
    }
  }
}

async function trainCrossing(page, url, capture) {
  // Same 96% drive twice. Change only the wait on the tee. Phase zero
  // would miss both, even with a visible coach in the ball's path.
  for (const [phase, result] of [
    [2500, 'Train ricochet · Clean strike · 205 yd · Fairway'],
    [8200, 'Clean strike · 282 yd · Rough'],
  ]) {
    await page.goto(url + '/?practice=trestle&drill=train')
    await page.waitForSelector('#solo')
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 2000))
    await page.evaluate(() => document.querySelector('#solo').click())
    await page.clock.fastForward(16)
    await page.waitForLoadState('networkidle')
    await page.clock.runFor(96)
    assert.equal(await page.textContent('#angle'), '6°')
    assert.equal(await page.textContent('#powerVal'), '90% suggested')
    assert.equal(await page.textContent('#wind'), '18 mph toward N')
    await page.evaluate(() => {
      for (let i = 0; i < 4; i++) document.querySelector('#right').click()
    })
    const { x, y, width, height } = await page.locator('#swing').boundingBox()
    const tap = () => page.touchscreen.tap(x + width / 2, y + height / 2)
    const first = trainClock().frame(0, null, 0, false)
    const power = 1311, strike = 530, release = 80
    await page.clock.fastForward((phase + trainPeriod - first - 96 - power - strike - release) % trainPeriod)
    await tap()
    await page.clock.fastForward(power)
    await tap()
    await page.clock.fastForward(strike)
    await tap()
    await page.clock.fastForward(release)
    await page.clock.fastForward(14000)
    await page.clock.runFor(48)
    await page.clock.resume()
    assert.equal(await page.textContent('#lastShot'), result)
    await capture('trestle-' + phase)
  }
}

async function sandSave(page, url, capture) {
  await page.goto(url + '/?practice=meadow&drill=sand')
  await page.tap('#solo')
  await page.waitForFunction(() => document.querySelector('#shotStats').textContent === 'Stroke 2 · 23 yd · Bunker')
  await checkAddress(page)
  assert.equal(await page.textContent('#clubName'), 'Wedge')
  await page.tap('#right')
  assert.notEqual(await page.textContent('#angle'), '0°')
  await page.tap('#left')
  assert.equal(await page.textContent('#angle'), '0°')
  await page.tap('#spin')
  assert.equal(await page.getAttribute('#spin', 'aria-pressed'), 'true')
  await page.tap('#spin')
  await capture('bunker')
  const { x, y, width, height } = await page.locator('#swing').boundingBox()
  const press = () => page.touchscreen.tap(x + width / 2, y + height / 2)
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 2000))
  await press()
  assert.equal(await page.getAttribute('#swingMeter', 'data-phase'), 'power')
  await page.clock.fastForward(570)
  await press()
  assert.equal(await page.getAttribute('#swingMeter', 'data-phase'), 'strike')
  await page.clock.fastForward(530)
  await press()
  await page.clock.fastForward(100)
  assert.equal(await page.textContent('#shotStats'), 'Following shot')
  await page.clock.fastForward(130)
  await page.clock.runFor(80)
  await capture('sand-impact')
  await page.clock.resume()
  await page.waitForFunction(() => document.querySelector('#shotStats').textContent.startsWith('Stroke 3'))
  assert.ok(await page.isEnabled('#swing'))
}

export async function checkPhone(page, url, sizes, directory) {
  await mkdir(directory, { recursive: true })
  page.setDefaultTimeout(45000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.status() + ' ' + new URL(res.url()).pathname)
  })
  const capture = (step) => {
    const { width, height } = page.viewportSize()
    return page.screenshot({ path: directory + '/' + width + 'x' + height + '-' + step + '.png', scale: 'css' })
  }
  try {
    for (const [width, height] of sizes) {
      console.log(width + 'x' + height, 'clubhouse, routes, First Car')
      await page.setViewportSize({ width, height })
      await page.goto(url + '/?course=timberfull')
      await page.waitForSelector('#courses')
      assert.equal(await page.locator('#lan, #editor, #builder, #holePreview').count(), 0)
      await checkControls(page, '#solo #playRanked #courses #practice #rankings #topShots')
      await capture('clubhouse')
      if (width < height) {
        await page.tap('#rankings')
        await page.waitForSelector('#rankEntry')
        await page.tap('#boardCourses>button[value=timberfall]')
        await page.tap('#boardFormats>button[value=timberfull]')
        await page.waitForSelector('#rankEntry')
        assert.equal(await page.locator('#boardHole option').count(), 19)
        await checkControls(page, '#boardClose #boardCourses>button #boardFormats>button #boardHole #rankStart')
        await capture('board')
        await page.tap('#boardClose')
      }
      await page.tap('#playRanked')
      await page.waitForSelector('#rankedTeeOff')
      await checkControls(page, '#previous #next #closeChoices #courseDots>button #courseRoutes>button #rankedTeeOff')
      assert.equal(await page.locator('#courseRoutes [aria-pressed=true]').getAttribute('value'), 'timberfull')
      await capture('ranked')
      await page.tap('#courseRoutes button[value=timberback]')
      assert.match(await page.textContent('#courseStats'), /9 holes.*Par 36.*3,300/)
      await page.tap('#closeChoices')
      await page.tap('#courses')
      await page.waitForSelector('#carousel')
      await checkControls(page, '#previous #next #closeChoices #courseRoutes>button')
      assert.deepEqual(await page.locator('#courseRoutes button').evaluateAll((els) => els.map((e) => e.value)),
        ['timberfall', 'timberback', 'timberfull'])
      await capture('routes')
      await page.tap('#courseRoutes button[value=timberfull]')
      await checkAddress(page, 'split-summit')
      assert.equal(await page.textContent('#holeLabel'), 'First Car')
      assert.match(await page.textContent('#holeStats'), /^HOLE 01 \/ 18/)
      await capture('first-car')
    }
    const [width, height] = sizes[0]
    await page.setViewportSize({ width, height })
    await checkAddress(page, 'split-summit')
    // Different holes exercise different geometry, water and sky paths.
    // Keep all 18 playable in both engines, including the larger rock meshes.
    for (const hole of timberfallFull.holes.slice(1)) {
      console.log('Practice', hole.name)
      await page.goto(url + '/?practice=' + hole.layout)
      await page.tap('#solo')
      await checkAddress(page)
      assert.equal(await page.textContent('#holeLabel'), hole.name)
      assert.match(await page.textContent('#shotStats'), /^Stroke 1 .*Tee$/)
      if (hole.layout === 'trestle') {
        assert.equal(await page.textContent('#angle'), '17°')
        assert.equal(await page.textContent('#powerVal'), '67% suggested')
      }
      await capture('tee-' + hole.layout)
      if (hole.layout === 'snowmelt') await checkFlyover(page, capture, 'tee')
    }
    console.log('Checking saved recovery, Tideline, putting and Bell Meadow')
    await needleRecovery(page, url, capture)
    console.log('Checking layup and driver targets on Devil’s Fork and Homeward Bound')
    await layupClubs(page, url, capture)
    await page.goto(url + '/?practice=stormbreak')
    await page.tap('#solo')
    await checkAddress(page)
    assert.equal(await page.textContent('#holeLabel'), 'Stormbreak Cove')
    await capture('stormbreak')
    await page.goto(url + '/?putting=1')
    await page.waitForSelector('#labPanel')
    await checkControls(page, '#left #right #swing')
    await page.tap('#right')
    assert.equal(await page.textContent('#angle'), '0.5°')
    await capture('putting')
    // Control meter timing so software rendering cannot choose a strike time.
    await page.clock.install()
    await trainCrossing(page, url, capture)
    await sandSave(page, url, capture)
    assert.deepEqual(errors, [])
    console.log('Phone checks passed. Screenshots in ' + directory)
  } catch (error) {
    await capture('failure').catch(() => {})
    if (errors.length) console.error(errors)
    throw error
  }
}
