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

async function measureHole(context, layout, maxTris) {
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  try {
    // 1. Default load has diagnostics disabled
    await page.goto(`${baseUrl}/?practice=${layout}`, { waitUntil: 'networkidle' })
    assert.equal(await page.evaluate(() => window.__astralinksPerf.enabled), false)
    assert.equal(await page.locator('#perfHud').isVisible(), false)

    // 2. Opt-in ?perf=1 enables bounded diagnostics
    await page.goto(`${baseUrl}/?practice=${layout}&perf=1`, { waitUntil: 'networkidle' })
    await page.click('#solo')
    await page.locator('#game').waitFor()
    await page.locator('#perfHud').waitFor({ state: 'visible' })

    // Let the tee render long enough for adaptive guard + steady-state measurement
    await page.waitForFunction(
      () => {
        const snap = window.__astralinksPerf.snapshot()
        return snap.frames.length >= 25 && snap.triangles > 0
      },
      { timeout: 30000 },
    )
    // Give SwiftShader a short settle window so idle throttling / quality tiers can engage
    await page.waitForTimeout(1600)

    const teeSnap = await page.evaluate(() => window.__astralinksPerf.snapshot())
    assert.match(teeSnap.renderer, /SwiftShader/i, 'Expected SwiftShader software renderer')
    assert.ok(
      teeSnap.triangles > 0 && teeSnap.triangles <= maxTris,
      `${layout} triangles (${teeSnap.triangles}) exceeded ceiling (${maxTris})`,
    )
    assert.ok(teeSnap.frames.length <= 120, 'Frame ring buffer must stay bounded')
    assert.ok(teeSnap.stalls.length <= 32, 'Stall ring buffer must stay bounded')
    assert.equal(teeSnap.hole?.layout, layout)

    // 3. Measure downswing meter updates under SwiftShader load
    const meter = await page.evaluate(async () => {
      const needle = document.getElementById('swingNeedle')
      const meterEl = document.getElementById('swingMeter')
      const btn = document.getElementById('swing')
      const samples = []
      let watching = false
      const mo = new MutationObserver(() => {
        if (!watching) return
        samples.push({
          t: performance.now(),
          phase: meterEl.dataset.phase,
          left: parseFloat(needle.style.left),
        })
      })
      mo.observe(needle, { attributes: true, attributeFilter: ['style'] })
      mo.observe(meterEl, { attributes: true, attributeFilter: ['data-phase'] })

      const down = () =>
        btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, button: 0 }))
      const up = () =>
        btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, isPrimary: true, button: 0 }))

      // Hold pointerdown for 250ms then release: holding & releasing MUST NOT set power or strike.
      down()
      await new Promise((r) => setTimeout(r, 250))
      const phaseWhileHeld = meterEl.dataset.phase
      up()
      await new Promise((r) => setTimeout(r, 200))
      const phaseAfterRelease = meterEl.dataset.phase

      // Now press to set power -> enter strike phase
      watching = true
      const strikeStart = performance.now()
      down()
      up()
      // Wait for strike to run through the full 740ms downswing window
      await new Promise((r) => setTimeout(r, 950))
      watching = false
      mo.disconnect()

      const strikeSamples = samples
        .filter((s) => s.phase === 'strike')
        .map((s) => ({ dt: Math.round(s.t - strikeStart), left: Math.round(s.left * 10) / 10 }))
      let maxGapMs = 0
      for (let i = 1; i < strikeSamples.length; i++) {
        maxGapMs = Math.max(maxGapMs, strikeSamples[i].dt - strikeSamples[i - 1].dt)
      }
      const inPerfectWindow = strikeSamples.filter((s) => s.dt >= 501 && s.dt <= 559).length
      const nearGreen = strikeSamples.filter((s) => s.left >= 15 && s.left <= 28).length
      return {
        phaseWhileHeld,
        phaseAfterRelease,
        strikeUpdates: strikeSamples.length,
        maxGapMs,
        inPerfectWindow,
        nearGreen,
      }
    })

    assert.equal(meter.phaseWhileHeld, 'power', 'Holding pointer must stay in power phase')
    assert.equal(meter.phaseAfterRelease, 'power', 'Releasing pointer must never trigger power/strike')
    assert.ok(
      meter.strikeUpdates >= 15,
      `${layout} expected >=15 downswing meter updates, got ${meter.strikeUpdates}`,
    )
    assert.ok(
      meter.maxGapMs <= 75,
      `${layout} downswing max gap ${meter.maxGapMs}ms too large to hit strike window`,
    )
    assert.ok(
      meter.inPerfectWindow >= 2,
      `${layout} expected >=2 updates inside ±29ms perfect strike window, got ${meter.inPerfectWindow}`,
    )

    // 4. Verify Space repeat never strikes, and a timed 3-press produces EXACTLY ONE shot
    const shotCheck = await page.evaluate(async () => {
      const meterEl = document.getElementById('swingMeter')
      const fireSpace = (repeat) =>
        document.dispatchEvent(
          new KeyboardEvent('keydown', { key: ' ', code: 'Space', repeat, bubbles: true, cancelable: true }),
        )
      // Start backswing with Space
      fireSpace(false)
      await new Promise((r) => setTimeout(r, 120))
      // Repeated Space while held must be ignored
      fireSpace(true)
      fireSpace(true)
      const phaseAfterRepeat = meterEl.dataset.phase
      // Set power
      await new Promise((r) => setTimeout(r, 250))
      fireSpace(false)
      // Wait for target strike window (~525ms)
      await new Promise((r) => setTimeout(r, 525))
      // Press strike, plus an accidental rapid double-press 10ms later -> still EXACTLY 1 shot
      fireSpace(false)
      await new Promise((r) => setTimeout(r, 10))
      fireSpace(false)
      // Wait for contact release (~80ms)
      await new Promise((r) => setTimeout(r, 220))
      return {
        phaseAfterRepeat,
        shotStats: document.getElementById('shotStats').textContent,
        ownership: document.getElementById('ownership').textContent,
      }
    })
    assert.equal(shotCheck.phaseAfterRepeat, 'power', 'Held Space repeat must not advance swing phase')
    assert.equal(shotCheck.ownership, 'BALL IN PLAY', 'Timed strike should launch the ball')

    // Wait for ball to settle and verify Stroke 2 (exactly one shot taken)
    await page.waitForFunction(
      () =>
        document.getElementById('ownership').textContent !== 'BALL IN PLAY' &&
        !document.getElementById('modal').open,
      { timeout: 25000 },
    )
    const afterStats = await page.textContent('#shotStats')
    assert.match(afterStats, /^Stroke (2|3) ·/, 'Expected exactly one shot (or penalty drop) after one strike')

    // 5. Measure between-shot aim responsiveness under SwiftShader load
    const aimCheck = await page.evaluate(async () => {
      const before = document.getElementById('angle').value
      const latencies = []
      for (let i = 0; i < 4; i++) {
        const t0 = performance.now()
        document.getElementById('right').click()
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        latencies.push(performance.now() - t0)
      }
      return {
        before,
        after: document.getElementById('angle').value,
        avgMs: Math.round((latencies.reduce((a, b) => a + b, 0) / latencies.length) * 10) / 10,
        maxMs: Math.round(Math.max(...latencies) * 10) / 10,
      }
    })
    assert.notEqual(aimCheck.before, aimCheck.after, 'Aim button must update angle')
    assert.ok(
      aimCheck.avgMs <= 260,
      `${layout} aim latency ${aimCheck.avgMs}ms should stay responsive under load`,
    )

    assert.deepEqual(errors, [])
    return {
      layout,
      renderer: teeSnap.renderer,
      quality: teeSnap.quality,
      triangles: teeSnap.triangles,
      drawCalls: teeSnap.drawCalls,
      strikeUpdates: meter.strikeUpdates,
      maxGapMs: meter.maxGapMs,
      inPerfectWindow: meter.inPerfectWindow,
      aimAvgMs: aimCheck.avgMs,
      aimMaxMs: aimCheck.maxMs,
    }
  } finally {
    await page.close()
  }
}

async function checkRefreshRecovery(context) {
  const page = await context.newPage()
  page.setDefaultTimeout(25000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  try {
    const quickSwing = async () => {
      await page.evaluate(() => {
        for (let i = 0; i < 3; i++) document.querySelector('#swing').click()
      })
      await page.waitForFunction(
        () => document.getElementById('ownership').textContent === 'BALL IN PLAY',
        { timeout: 10000 },
      )
      await page.waitForFunction(
        () => document.getElementById('ownership').textContent !== 'BALL IN PLAY',
        { timeout: 20000 },
      )
    }

    // A. Quick Play refresh recovery
    await page.goto(`${baseUrl}/?perf=1`, { waitUntil: 'networkidle' })
    await page.click('#solo')
    await page.locator('#game').waitFor()
    const soloWind = await page.innerText('#wind')
    await quickSwing()
    const soloStroke = await page.innerText('#shotStats')
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('#resume').waitFor({ state: 'visible' })
    await page.click('#resume')
    await page.locator('#game').waitFor()
    assert.equal(await page.innerText('#wind'), soloWind)
    assert.equal(await page.innerText('#shotStats'), soloStroke)
    await page.click('#exitGame')
    await page.locator('#modalActions button').last().click()
    await page.locator('#lobby').waitFor()

    // B. Ranked round mid-hole refresh recovery + credential-clean diagnostics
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

    // Reload mid-hole and resume from Clubhouse #resumeRanked
    await page.reload({ waitUntil: 'networkidle' })
    await page.locator('#resumeRanked').waitFor({ state: 'visible' })
    assert.match(await page.textContent('#resumeRanked'), /Coastal Nine.*Hole 1/)
    await page.click('#resumeRanked')
    await page.getByText('RANKED ROUND', { exact: true }).waitFor()
    assert.equal(await page.innerText('#wind'), rankedWind)
    assert.equal(await page.innerText('#shotStats'), rankedStroke)

    // Check exit text explains save & resume
    await page.click('#exitGame')
    assert.match(await page.textContent('#modalBody'), /saved on this device/i)
    await page.locator('#modalActions button').last().click()
    await page.locator('#lobby').waitFor()

    // Opening Leaderboard for Coastal Nine offers Resume ranked round AND Start new round (with confirm)
    await page.click('#rankings')
    await page.locator('#boardCourses button[value=stock]').click()
    await page.getByRole('button', { name: 'Resume ranked round' }).waitFor({ state: 'visible' })
    await page.locator('#rankDiscard').waitFor({ state: 'visible' })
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
  const stormbreak = await measureHole(context, 'stormbreak', 400000)
  const home = await measureHole(context, 'home', 500000)
  await checkRefreshRecovery(context)
  await context.close()
  console.log('PASS render-stall check:', JSON.stringify({ stormbreak, home }))
} finally {
  await browser.close()
  await host.close()
  rmSync(dataDir, { recursive: true, force: true })
}
