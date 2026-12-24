import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGolfHost } from '../server/host.js'

const dataDir = mkdtempSync(join(tmpdir(), 'astra-stall-'))
const host = createGolfHost({ port: 0, hostname: '127.0.0.1', dataDir })
const baseUrl = await host.listen()

const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
})

async function waitForPowerReady(page) {
  // A delayed swap can arrive after two quick callbacks. Check that the
  // guard has actually taken over and the meter is updating before striking.
  await page.waitForFunction(
    () => {
      const meter = document.getElementById('swingMeter')
      if (meter.dataset.phase !== 'power') throw Error('Power expired before the swing guard settled')
      const recent = window.__astralinksPerf.snapshot().frames.slice(-6)
      return recent.length === 6 && recent.every((f) => f.reason === 'swing-guard' && f.rafDt <= 50)
    },
    null,
    { polling: 'raf', timeout: 3000 },
  )
}

async function waitForSettledRaf(page) {
  // Escape queues a fresh tee render. A single skipped frame can still
  // precede its delayed swap. Wait through the two-frame swap watch before
  // dispatching real input. Callbacks while a software draw is outstanding
  // do not count as settled. Fail setup explicitly if it never settles.
  await page.waitForFunction(
    () => {
      const snap = window.__astralinksPerf.snapshot()
      const recent = snap.frames.slice(-3)
      return (
        snap.renderGuardArmed &&
        document.getElementById('swingMeter').dataset.phase === 'idle' &&
        recent.length === 3 &&
        recent.every((f) => f.skipped && f.reason !== 'swing-guard' && f.reason !== 'gpu-pending' && f.rafDt <= 50) &&
        performance.now() - recent.at(-1).t < 30
      )
    },
    null,
    { polling: 'raf', timeout: 15000 },
  )
}

async function measureHole(context, layout, maxTris) {
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  try {
    // 1. Default load has diagnostics disabled and no HUD mounted in DOM
    await page.goto(`${baseUrl}/?practice=${layout}`, { waitUntil: 'networkidle' })
    assert.equal(await page.evaluate(() => window.__astralinksPerf.enabled), false)
    assert.equal(await page.locator('#perfHud').count(), 0)

    // 2. Opt-in ?perf=1 enables bounded diagnostics
    await page.goto(`${baseUrl}/?practice=${layout}&perf=1`, { waitUntil: 'networkidle' })
    await page.click('#solo')
    await page.locator('#game').waitFor()
    await page.locator('#perfHud').waitFor({ state: 'visible' })

    // Drive active SwiftShader frames so adaptive quality + swing render guard engage naturally.
    await page.waitForFunction(
      () => {
        const snap = window.__astralinksPerf.snapshot()
        return snap.frames.length >= 12 && snap.triangles > 0
      },
      null,
      { timeout: 30000 },
    )
    for (let i = 0; i < 6; i++) {
      await page.click('#right')
      await page.waitForTimeout(180)
    }
    await page.waitForFunction(
      () => {
        const snap = window.__astralinksPerf.snapshot()
        return snap.frames.length >= 25 && snap.renderGuardArmed === true
      },
      null,
      { timeout: 30000 },
    )

    const teeSnap = await page.evaluate(() => window.__astralinksPerf.snapshot())
    assert.match(teeSnap.renderer, /SwiftShader/i, 'Expected SwiftShader software renderer')
    assert.equal(teeSnap.renderGuardArmed, true, `${layout}: expected swing render guard to arm under SwiftShader`)
    assert.ok(
      teeSnap.triangles > 0 && teeSnap.triangles <= maxTris,
      `${layout} triangles (${teeSnap.triangles}) exceeded ceiling (${maxTris})`,
    )
    assert.ok(teeSnap.frames.length <= 120, 'Frame ring buffer must stay bounded')
    assert.ok(teeSnap.stalls.length <= 32, 'Stall ring buffer must stay bounded')
    assert.equal(teeSnap.hole?.layout, layout)

    // 3. Real pointer hold/release + visible painted rAF meter geometry during downswing (M8)
    const swingBox = await page.locator('#swing').boundingBox()
    assert.ok(swingBox, 'Swing button must be visible')
    const sx = swingBox.x + swingBox.width / 2
    const sy = swingBox.y + swingBox.height / 2

    // Hold pointerdown for 250ms then release: holding & releasing MUST NOT set power or strike.
    await page.mouse.move(sx, sy)
    await waitForSettledRaf(page)
    await page.mouse.down()
    await page.waitForTimeout(250)
    const phaseWhileHeld = await page.locator('#swingMeter').getAttribute('data-phase')
    await page.mouse.up()
    await page.waitForTimeout(200)
    const phaseAfterRelease = await page.locator('#swingMeter').getAttribute('data-phase')
    assert.equal(phaseWhileHeld, 'power', 'Holding pointer must stay in power phase')
    assert.equal(phaseAfterRelease, 'power', 'Releasing pointer must never trigger power/strike')

    // Measure a fresh swing. The hold and the cross-process UI reads above
    // can consume the rest of the backswing on a busy software renderer.
    await page.keyboard.press('Escape')
    await waitForSettledRaf(page)
    await page.mouse.click(sx, sy)
    await waitForPowerReady(page)

    // Start painted-frame rAF observer measuring actual layout geometry of #swingNeedle
    await page.evaluate(() => {
      const meterEl = document.getElementById('swingMeter')
      if (meterEl.dataset.phase !== 'power') throw Error('Power expired before the strike probe')
      window.meterPaint = new Promise((resolve) => {
        const track = meterEl.querySelector('.meter-track')
        const needle = document.getElementById('swingNeedle')
        const samples = []
        // Anchor the ±29 ms window to the input, just like swingTiming.
        // The first rAF may be late and is not the start of the downswing.
        let strikeStart = null
        document.getElementById('swing').addEventListener('pointerdown', () => {
          strikeStart = performance.now()
        }, { capture: true, once: true })
        const deadline = performance.now() + 1400
        function tick(t) {
          const phase = meterEl.dataset.phase
          if (phase === 'strike' && strikeStart !== null) {
            const tr = track.getBoundingClientRect()
            const nr = needle.getBoundingClientRect()
            const pct = tr.width > 0 ? ((nr.left + nr.width / 2 - tr.left) / tr.width) * 100 : -1
            samples.push({ dt: Math.round((t - strikeStart) * 10) / 10, pct: Math.round(pct * 10) / 10 })
          }
          if (t < deadline && (strikeStart === null || t - strikeStart < 850)) {
            requestAnimationFrame(tick)
          } else {
            let maxGapMs = 0
            for (let i = 1; i < samples.length; i++) {
              maxGapMs = Math.max(maxGapMs, samples[i].dt - samples[i - 1].dt)
            }
            const inPerfectWindow = samples.filter((s) => s.dt >= 501 && s.dt <= 559).length
            const nearGreen = samples.filter((s) => s.pct >= 14 && s.pct <= 28).length
            // H13: Verify the SAME samples are simultaneously inside the perfect window AND near green,
            // and count distinct moved needle positions across consecutive presented frames.
            const correlatedTarget = samples.filter(
              (s) => s.dt >= 501 && s.dt <= 559 && s.pct >= 14 && s.pct <= 28,
            ).length
            let distinctMoves = 0
            for (let i = 1; i < samples.length; i++) {
              if (Math.abs(samples[i].pct - samples[i - 1].pct) >= 0.5) distinctMoves++
            }
            resolve({
              strikeUpdates: samples.length,
              distinctMoves,
              maxGapMs: Math.round(maxGapMs * 10) / 10,
              inPerfectWindow,
              nearGreen,
              correlatedTarget,
            })
          }
        }
        requestAnimationFrame(tick)
      })
    })
    // Tap to set power and enter strike phase (unblocked rAF sweep measurement)
    await page.mouse.down()
    await page.mouse.up()
    const meter = await page.evaluate(() => window.meterPaint)

    console.log(layout, 'downswing', meter)
    const postSwingSnap = await page.evaluate(() => window.__astralinksPerf.snapshot())
    const swingGuardSkipped = postSwingSnap.frames.filter(
      (f) => f.skipped && f.reason === 'swing-guard',
    ).length
    assert.ok(
      swingGuardSkipped >= 5,
      `${layout}: expected swing-guard to actually skip 3D frames during downswing, got ${swingGuardSkipped}`,
    )

    // Wait for first downswing sweep to finish and return cleanly to idle before starting screenshot sweep.
    await page.waitForFunction(
      () => document.getElementById('swingMeter').dataset.phase === 'idle',
      null,
      { timeout: 5000 },
    )

    // H13: Prove actual browser compositor frame presentation under SwiftShader by taking two real
    // #swingMeter PNG screenshots during a live stressed downswing sweep and asserting pixels change.
    // A locator click waits for two more stable frames and can miss the
    // idle slot entirely. Use the same physical pointer as the hold test.
    await waitForSettledRaf(page)
    await page.mouse.click(sx, sy)
    await waitForPowerReady(page)
    assert.equal(
      await page.locator('#swingMeter').getAttribute('data-phase'),
      'power',
      `${layout}: expected power phase before compositor screenshot strike`,
    )
    await page.waitForTimeout(200)
    await page.mouse.click(sx, sy)
    await page.waitForFunction(
      () => document.getElementById('swingMeter').dataset.phase === 'strike',
      null,
      { polling: 'raf', timeout: 5000 },
    )
    const earlyMeterPng = await page.locator('#swingMeter').screenshot()
    await page.waitForTimeout(160)
    const targetMeterPng = await page.locator('#swingMeter').screenshot()
    assert.equal(
      earlyMeterPng.equals(targetMeterPng),
      false,
      `${layout}: compositor screenshots of #swingMeter must show actual presented needle motion`,
    )
    await page.waitForFunction(
      () => document.getElementById('swingMeter').dataset.phase === 'idle',
      null,
      { timeout: 5000 },
    )
    assert.ok(
      meter.strikeUpdates >= 15,
      `${layout} expected >=15 painted downswing meter frames, got ${meter.strikeUpdates}`,
    )
    assert.ok(
      meter.maxGapMs <= 75,
      `${layout} painted downswing max gap ${meter.maxGapMs}ms too large to hit strike window`,
    )
    assert.ok(
      meter.inPerfectWindow >= 2,
      `${layout} expected >=2 painted frames inside ±29ms perfect strike window, got ${meter.inPerfectWindow}`,
    )
    assert.ok(
      meter.nearGreen >= 2,
      `${layout} expected >=2 visibly painted needle frames near the green target line, got ${meter.nearGreen}`,
    )
    assert.ok(
      meter.correlatedTarget >= 2,
      `${layout} expected >=2 samples simultaneously in perfect window AND at green target, got ${meter.correlatedTarget}`,
    )
    assert.ok(
      meter.distinctMoves >= 12,
      `${layout} expected >=12 distinct presented needle movements across downswing, got ${meter.distinctMoves}`,
    )

    // 4. Select Putter so a straight tee tap never hits a hazard -> exact Stroke 2 verification.
    // Correlate the real accepted keyboard press with the displayed needle position, AND verify
    // real Playwright touchscreen taps under SwiftShader load (H13).
    await page.click('#club')
    await page.locator('#clubList button').last().click()
    await page.locator('#clubList').waitFor({ state: 'hidden' })
    await page.locator('#swing').focus()
    await waitForSettledRaf(page)

    await page.keyboard.down('Space')
    await page.waitForTimeout(160)
    const phaseAfterHold = await page.locator('#swingMeter').getAttribute('data-phase')
    assert.equal(phaseAfterHold, 'power', 'Held Space must stay in power phase')
    await page.keyboard.up('Space')
    await page.waitForTimeout(180)
    assert.equal(
      await page.locator('#swingMeter').getAttribute('data-phase'),
      'power',
      'Releasing Space must never advance swing phase',
    )
    await waitForPowerReady(page)

    // H13: Trigger real Space strike right as the needle enters the green target zone (~20%),
    // and assert tight needle correlation (14%–26%) within the usable strike window!
    const strikeCapture = page.evaluate(() => {
      return new Promise((resolve) => {
        const meterEl = document.getElementById('swingMeter')
        const track = meterEl.querySelector('.meter-track')
        const needle = document.getElementById('swingNeedle')
        let seenStrike = false
        const onKey = (e) => {
          if (e.code !== 'Space' || e.repeat) return
          if (meterEl.dataset.phase === 'strike' && !seenStrike) {
            seenStrike = true
            const tr = track.getBoundingClientRect()
            const nr = needle.getBoundingClientRect()
            const pct = tr.width > 0 ? ((nr.left + nr.width / 2 - tr.left) / tr.width) * 100 : -1
            document.removeEventListener('keydown', onKey, true)
            resolve({ pct: Math.round(pct * 10) / 10, t: performance.now() })
          }
        }
        document.addEventListener('keydown', onKey, true)
      })
    })
    await page.keyboard.press('Space')
    await page.waitForFunction(
      () => {
        const meterEl = document.getElementById('swingMeter')
        if (meterEl.dataset.phase !== 'strike') return false
        const pct = parseFloat(document.getElementById('swingNeedle').style.left)
        return Number.isFinite(pct) && pct <= 20.7
      },
      null,
      { polling: 'raf', timeout: 5000 },
    )
    await page.keyboard.press('Space')
    await page.waitForTimeout(10)
    await page.keyboard.press('Space')
    const acceptedPress = await strikeCapture
    assert.ok(
      acceptedPress.pct >= 16.5 && acceptedPress.pct <= 23.0,
      `${layout}: accepted Space press needle position ${acceptedPress.pct}% must fall tightly inside 16.5%–23.0% near 20% green target`,
    )

    await page.waitForFunction(
      () => document.getElementById('ownership').textContent === 'BALL IN PLAY',
      null,
      { timeout: 10000 },
    )
    // Wait for ball to settle and assert EXACTLY Stroke 2 AND Clean strike (within ±29ms perfect window!)
    await page.waitForFunction(
      () =>
        document.getElementById('ownership').textContent !== 'BALL IN PLAY' &&
        !document.getElementById('modal').open,
      null,
      { timeout: 25000 },
    )
    const afterStats = await page.textContent('#shotStats')
    assert.match(afterStats, /^Stroke 2 ·/, `${layout}: expected exact Stroke 2, got "${afterStats}"`)
    const lastShotText = await page.textContent('#lastShot')
    assert.match(lastShotText || '', /Clean strike/i, `${layout}: expected Space swing to land Clean strike, got "${lastShotText}"`)

    // 4b. Real Playwright touchscreen tap swing under SwiftShader load -> exact Stroke 3 & Clean strike (H13)
    await page.click('#club')
    await page.locator('#clubList button').last().click()
    await page.locator('#clubList').waitFor({ state: 'hidden' })
    const touchBox = await page.locator('#swing').boundingBox()
    assert.ok(touchBox)
    const tx = touchBox.x + touchBox.width / 2
    const ty = touchBox.y + touchBox.height / 2
    const touchCapture = page.evaluate(() => {
      return new Promise((resolve) => {
        const btn = document.getElementById('swing')
        const meterEl = document.getElementById('swingMeter')
        const track = meterEl.querySelector('.meter-track')
        const needle = document.getElementById('swingNeedle')
        const onDown = () => {
          if (meterEl.dataset.phase === 'strike') {
            const tr = track.getBoundingClientRect()
            const nr = needle.getBoundingClientRect()
            const pct = tr.width > 0 ? ((nr.left + nr.width / 2 - tr.left) / tr.width) * 100 : -1
            btn.removeEventListener('pointerdown', onDown, true)
            resolve({ pct: Math.round(pct * 10) / 10 })
          }
        }
        btn.addEventListener('pointerdown', onDown, true)
      })
    })
    await waitForSettledRaf(page)
    await page.touchscreen.tap(tx, ty)
    await waitForPowerReady(page)
    await page.waitForTimeout(180)
    assert.equal(await page.locator('#swingMeter').getAttribute('data-phase'), 'power')
    await page.touchscreen.tap(tx, ty)
    await page.waitForFunction(
      () => {
        const meterEl = document.getElementById('swingMeter')
        if (meterEl.dataset.phase !== 'strike') return false
        const pct = parseFloat(document.getElementById('swingNeedle').style.left)
        return Number.isFinite(pct) && pct <= 21.0
      },
      null,
      { polling: 'raf', timeout: 5000 },
    )
    await page.touchscreen.tap(tx, ty)
    const touchPress = await touchCapture
    assert.ok(
      touchPress.pct >= 16.5 && touchPress.pct <= 23.0,
      `${layout}: accepted touch press needle position ${touchPress.pct}% must fall tightly inside 16.5%–23.0% near 20% green target`,
    )
    await page.waitForFunction(
      () => document.getElementById('ownership').textContent === 'BALL IN PLAY',
      null,
      { timeout: 10000 },
    )
    await page.waitForFunction(
      () =>
        document.getElementById('ownership').textContent !== 'BALL IN PLAY' &&
        !document.getElementById('modal').open,
      null,
      { timeout: 25000 },
    )
    const afterTouchStats = await page.textContent('#shotStats')
    assert.match(afterTouchStats, /^Stroke 3 ·/, `${layout}: expected exact Stroke 3 after touch tap, got "${afterTouchStats}"`)
    const touchShotText = await page.textContent('#lastShot')
    assert.match(touchShotText || '', /Clean strike/i, `${layout}: expected touch swing to land Clean strike, got "${touchShotText}"`)

    // 5. Real between-shot aim responsiveness under SwiftShader load (H13):
    // Measure FULL latency from BEFORE Playwright dispatches click -> #angle updates ->
    // first fresh non-skipped 3D frame renders strictly after #angle changed -> presentation rAF commit!
    const beforeAngle = await page.textContent('#angle')
    const latencies = []
    for (let i = 0; i < 4; i++) {
      const tBeforeClick = await page.evaluate(() => performance.now())
      const aimDonePromise = page.evaluate(
        (startAt) =>
          new Promise((resolve) => {
            const btn = document.getElementById('right')
            const prevAngle = document.getElementById('angle').textContent
            const onClick = () => {
              const tAngleChanged = performance.now()
              window.__astralinksPerf.clear()
              const waitRender = () => {
                const changed = document.getElementById('angle').textContent !== prevAngle
                const snap = window.__astralinksPerf.snapshot()
                const rendered = snap.frames.find((f) => !f.skipped && f.t >= Math.floor(tAngleChanged))
                if (changed && rendered) {
                  requestAnimationFrame(() => resolve(performance.now() - startAt))
                  return
                }
                requestAnimationFrame(waitRender)
              }
              requestAnimationFrame(waitRender)
            }
            btn.addEventListener('click', onClick, { once: true })
          }),
        tBeforeClick,
      )
      await page.click('#right')
      latencies.push(await aimDonePromise)
    }
    const afterAngle = await page.textContent('#angle')
    assert.notEqual(beforeAngle, afterAngle, 'Aim button must update angle')
    const aimAvgMs = Math.round((latencies.reduce((a, b) => a + b, 0) / latencies.length) * 10) / 10
    const aimMaxMs = Math.round(Math.max(...latencies) * 10) / 10
    assert.ok(
      aimAvgMs <= 900,
      `${layout} full click-dispatch-to-presented-scene aim latency ${aimAvgMs}ms should stay responsive under load`,
    )

    assert.deepEqual(errors, [])
    return {
      layout,
      renderer: teeSnap.renderer,
      quality: teeSnap.quality,
      triangles: teeSnap.triangles,
      drawCalls: teeSnap.drawCalls,
      swingGuardSkipped,
      strikeUpdates: meter.strikeUpdates,
      maxGapMs: meter.maxGapMs,
      inPerfectWindow: meter.inPerfectWindow,
      nearGreen: meter.nearGreen,
      aimAvgMs,
      aimMaxMs,
    }
  } finally {
    await page.close()
  }
}

async function checkRefreshRecovery(context) {
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  try {
    const quickSwing = async () => {
      await page.evaluate(() => {
        for (let i = 0; i < 3; i++) document.querySelector('#swing').click()
      })
      await page.waitForFunction(
        () => document.getElementById('ownership').textContent === 'BALL IN PLAY',
        null,
        { timeout: 10000 },
      )
      await page.waitForFunction(
        () => document.getElementById('ownership').textContent !== 'BALL IN PLAY',
        null,
        { timeout: 20000 },
      )
    }

    // A. Quick Play refresh recovery
    await page.goto(`${baseUrl}/?perf=1`, { waitUntil: 'load' })
    await page.locator('#solo').waitFor({ state: 'visible' })
    await page.click('#solo')
    await page.locator('#game').waitFor()
    const soloWind = await page.innerText('#wind')
    await quickSwing()
    const soloStroke = await page.innerText('#shotStats')
    await page.reload({ waitUntil: 'load' })
    await page.locator('#resume').waitFor({ state: 'visible' })
    await page.click('#resume')
    await page.locator('#game').waitFor()
    assert.equal(await page.innerText('#wind'), soloWind)
    assert.equal(await page.innerText('#shotStats'), soloStroke)
    await page.click('#exitGame')
    await page.locator('#modalActions button').last().click()
    await page.locator('#lobby').waitFor()

    // B. Ranked round mid-hole refresh recovery + transient 503 resilience (B2) + hole-tab protection (B3)
    await page.click('#rankings')
    await page.locator('#boardCourses button[value=stock]').click()
    await page.click('#rankStart')
    await page.fill('#handle', 'StallTester')
    await page.click('#rankStart')
    await page.getByText('RANKED ROUND', { exact: true }).waitFor()
    const rankedWind = await page.innerText('#wind')
    await quickSwing()
    const rankedStroke = await page.innerText('#shotStats')
    const playerToken = await page.evaluate(() => localStorage.getItem('astralinks.player'))
    assert.ok(playerToken && playerToken.length === 64)

    // Verify opt-in diagnostics recorded ranked requests WITHOUT leaking token
    const diagJson = await page.evaluate(() => JSON.stringify(window.__astralinksPerf.snapshot()))
    assert.doesNotMatch(diagJson, new RegExp(playerToken), 'Diagnostics must never leak auth token')

    // Reload mid-hole and inject a transient 503 outage on first Resume attempt (B2)
    await page.reload({ waitUntil: 'load' })
    await page.locator('#resumeRanked').waitFor({ state: 'visible' })
    assert.match(await page.textContent('#resumeRanked'), /Coastal Nine.*Hole 1/)

    let failOnce = true
    await page.route('**/api/rankings/stock/start', async (route) => {
      if (failOnce) {
        failOnce = false
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Temporary server maintenance' }),
        })
        return
      }
      await route.continue()
    })
    await page.click('#resumeRanked')
    await page.waitForFunction(
      () => /Temporary server maintenance/.test(document.getElementById('message').textContent),
      null,
      { timeout: 10000 },
    )
    // Local ranked save MUST still be intact and #resumeRanked MUST stay visible for retry!
    assert.equal(await page.locator('#resumeRanked').isVisible(), true)
    assert.ok(await page.evaluate(() => Boolean(localStorage.getItem('astralinks.ranked.v1'))))

    // Second click succeeds and restores exact wind & stroke
    await page.click('#resumeRanked')
    await page.getByText('RANKED ROUND', { exact: true }).waitFor()
    assert.equal(await page.innerText('#wind'), rankedWind)
    assert.equal(await page.innerText('#shotStats'), rankedStroke)
    await page.unroute('**/api/rankings/stock/start')

    // Check exit text accurately reflects local save state
    await page.click('#exitGame')
    assert.match(await page.textContent('#modalBody'), /saved on this device/i)
    await page.locator('#modalActions button').last().click()
    await page.locator('#lobby').waitFor()

    // B3: Switching to an individual hole tab inside Leaderboard MUST preserve Resume & confirm-discard!
    await page.click('#rankings')
    await page.locator('#boardCourses button[value=stock]').click()
    await page.getByRole('button', { name: 'Resume ranked round' }).waitFor({ state: 'visible' })
    await page.selectOption('#boardHole', '0')
    await page.waitForTimeout(250)
    assert.equal(await page.textContent('#rankStart'), 'Resume ranked round')
    assert.equal(await page.locator('#rankDiscard').isVisible(), true)
    await page.click('#rankDiscard')
    assert.match(await page.textContent('#rankDiscard'), /Confirm discard/i)
    // Still safe to click Resume instead of confirming discard!
    await page.click('#rankStart')
    await page.getByText('RANKED ROUND', { exact: true }).waitFor()
    assert.equal(await page.innerText('#shotStats'), rankedStroke)
    await page.click('#exitGame')
    await page.locator('#modalActions button').last().click()
    await page.locator('#lobby').waitFor()

    // C. Daily Hole refresh recovery
    await page.click('#daily')
    await page.getByRole('button', { name: /Play today/ }).click()
    await page.getByText('DAILY HOLE', { exact: true }).waitFor()
    const dailyWind = await page.innerText('#wind')
    const shotReq = page.waitForResponse((r) => r.url().endsWith('/daily/shot'))
    await page.evaluate(() => {
      for (let i = 0; i < 3; i++) document.querySelector('#swing').click()
    })
    assert.equal((await shotReq).status(), 200)
    await page.reload({ waitUntil: 'networkidle' })
    await page.click('#daily')
    await page.getByRole('button', { name: 'Resume daily' }).click()
    await page.getByText('DAILY HOLE', { exact: true }).waitFor()
    assert.equal(await page.innerText('#wind'), dailyWind)
    assert.match(await page.innerText('#shotStats'), /^Stroke [23] ·/)

    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

try {
  const context = await browser.newContext({
    viewport: { width: 412, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  })
  const stormbreak = await measureHole(context, 'stormbreak', 500000)
  const home = await measureHole(context, 'home', 680000)
  await checkRefreshRecovery(context)
  await context.close()
  console.log('PASS render-stall check:', JSON.stringify({ stormbreak, home }))
} finally {
  await browser.close()
  await host.close()
  rmSync(dataDir, { recursive: true, force: true })
}
