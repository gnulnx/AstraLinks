// Run after npm run build. Compare on the same renderer, viewport and display.
// Timings are observations, never a wall-clock pass threshold on a shared runner.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createGolfHost } from '../server/host.js'
import { timberfallFull } from '../src/golf/course.js'

const dataDir = await mkdtemp(join(tmpdir(), 'astra-ridge-'))
const host = createGolfHost({ hostname: '127.0.0.1', port: 0, dataDir })
const base = await host.listen()
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: [
      '--enable-unsafe-swiftshader',
      ...(process.env.SOFTWARE ? ['--use-gl=angle', '--use-angle=swiftshader'] : []),
    ],
  })
  const page = await browser.newPage({
    viewport: { width: 412, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  for (const layout of ['bellows', 'veil', 'glass', 'stillwater', 'blowdown', 'midstation', 'plunge']) {
    await page.goto(base + '/?practice=' + layout + '&perf=1')
    await page.click('#solo')
    await page.waitForFunction(() => window.__astralinksPerf.snapshot().frames.length >= 45)
    const result = await page.evaluate(async () => {
      const perf = window.__astralinksPerf.snapshot()
      const swing = document.querySelector('#swing')
      const meter = document.querySelector('#swingMeter')
      const needle = document.querySelector('#swingNeedle')
      const next = () => new Promise((resolve) => requestAnimationFrame(resolve))
      const aimMs = []
      for (const direction of ['right', 'left']) {
        const angle = document.querySelector('#angle')
        const before = angle.textContent
        const t = performance.now()
        document.getElementById(direction).click()
        while (performance.now() - t < 5000) {
          await next()
          const frames = window.__astralinksPerf.snapshot().frames
          if (angle.textContent !== before && frames.some((f) => !f.skipped && f.t > t)) break
        }
        if (angle.textContent === before || performance.now() - t >= 5000) throw Error('Aim failed')
        await next()
        aimMs.push(Math.round(performance.now() - t))
      }
      // As in the render-stall test, let queued swaps from aim finish before
      // measuring the downswing. Keep the aim delays in the output above.
      if (/SwiftShader/i.test(perf.renderer)) {
        const started = performance.now()
        while (true) {
          await next()
          const snap = window.__astralinksPerf.snapshot()
          const recent = snap.frames.slice(-3)
          if (snap.renderGuardArmed && recent.every((f) => f.skipped && f.reason !== 'gpu-pending' && f.rafDt <= 50)) break
          if (performance.now() - started > 15000) throw Error('Software renderer did not settle')
        }
      }
      swing.click()
      const power = performance.now()
      while (performance.now() - power < 480) await next()
      swing.click()
      const start = performance.now(),
        updates = []
      let last
      while (performance.now() - start < 625) {
        await next()
        const x = needle.getBoundingClientRect().left
        if (meter.dataset.phase === 'strike' && x !== last) updates.push(performance.now() - start)
        last = x
      }
      return {
        renderer: perf.renderer,
        buffer: perf.drawingBuffer,
        triangles: perf.triangles,
        aimMs,
        p95: perf.summary.p95RenderCycleMs,
        updates: updates.length,
        inWindow: updates.filter((t) => t >= 501 && t <= 559).length,
        maxGap: Math.round(Math.max(0, ...updates.slice(1).map((t, i) => t - updates[i]))),
      }
    })
    console.log(layout, JSON.stringify(result))
    assert.ok(result.updates > 0, layout)
  }
  await page.goto(base + '/?course=timberfull')
  const cd = await page.context().newCDPSession(page)
  const passes = Number(process.env.PASSES ?? 3)
  for (let loop = 1; loop <= passes; loop++) {
    const load = []
    for (const [index, h] of timberfallFull.holes.entries()) {
      await page.click('#practice')
      const id = index < 9 ? 'timberfall' : 'timberback'
      await page.click('#practiceRoutes [value="' + id + '"]')
      const start = performance.now()
      await page
        .locator('#choices button')
        .nth(index % 9)
        .click()
      await page.locator('#game').waitFor()
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
      load.push(Math.round(performance.now() - start))
      assert.equal(await page.textContent('#holeLabel'), h.name)
      await page.click('#exitGame')
      await page.locator('#modalActions button').last().click()
      await page.locator('#lobby').waitFor()
    }
    await cd.send('HeapProfiler.collectGarbage')
    const { usedSize } = await cd.send('Runtime.getHeapUsage')
    console.log(
      'Pass',
      loop,
      'heap MiB',
      (usedSize / 1048576).toFixed(2),
      'median launch ms',
      load.sort((a, b) => a - b)[9],
    )
  }
  for (const reducedMotion of ['no-preference', 'reduce']) {
    await page.emulateMedia({ reducedMotion })
    await page.goto(base + '/?practice=meadow&drill=sand')
    assert.equal(await page.textContent('#soloLabel'), 'Play sand save')
    await page.click('#solo')
    await page.waitForFunction(() => document.querySelector('#shotStats').textContent.endsWith('Bunker'))
    assert.equal(await page.textContent('#shotStats'), 'Stroke 2 · 23 yd · Bunker')
    assert.equal(await page.textContent('#clubName'), 'Wedge')
    assert.ok(await page.isEnabled('#swing'))
  }
  await page.goto(base + '/?practice=meadow')
  await page.click('#solo')
  assert.match(await page.textContent('#shotStats'), /^Stroke 1 .*Tee/)
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await host.close()
  await rm(dataDir, { recursive: true, force: true })
}
