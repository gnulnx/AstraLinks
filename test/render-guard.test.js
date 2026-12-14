import test from 'node:test'
import assert from 'node:assert/strict'
import { createRenderGuard, QUALITY_TIERS } from '../src/golf/render-guard.js'

test('healthy 60Hz frames stay on high tier and keep 3D swing animation active', () => {
  const guard = createRenderGuard()
  let t = 1000
  guard.markInteractive(t)
  for (let i = 0; i < 40; i++) {
    const check = guard.beginFrame(t, { swingActive: i >= 20 && i < 35 })
    assert.equal(check.quality.name, 'high')
    assert.equal(check.swingGuardArmed, false)
    const decision = guard.shouldRender3D(t, { swingActive: i >= 20 && i < 35 })
    assert.equal(decision.render, true)
    guard.markRendered(t)
    t += 16.7
  }
  const st = guard.state()
  assert.equal(st.tier, 'high')
  assert.equal(st.swingGuardArmed, false)
  assert.equal(st.skippedFrames, 0)
})

test('sustained slow frames arm the swing guard and suspend 3D during swing phases only', () => {
  const guard = createRenderGuard({ warmupFrames: 0 })
  let t = 1000
  guard.markInteractive(t)
  // Simulate 4 slow 75ms GPU frames
  for (let i = 0; i < 4; i++) {
    guard.beginFrame(t)
    guard.markRendered(t)
    t += 75
  }
  const armed = guard.beginFrame(t)
  assert.equal(armed.swingGuardArmed, true)

  // During active power/strike swing, 3D rendering is suspended so meter stays 60Hz.
  const swingDecision = guard.shouldRender3D(t, { swingActive: true })
  assert.equal(swingDecision.render, false)
  assert.equal(swingDecision.reason, 'swing-guard')

  // Immediately after swing ends (ball flight), 3D rendering resumes.
  const flightDecision = guard.shouldRender3D(t + 16.7, { swingActive: false, animating: true })
  assert.equal(flightDecision.render, true)
  assert.equal(flightDecision.reason, 'active')
})

test('single sharp stall mid-swing arms the swing guard immediately', () => {
  const guard = createRenderGuard()
  let t = 1000
  guard.beginFrame(t)
  guard.markRendered(t)
  t += 90
  const check = guard.beginFrame(t, { swingActive: true })
  assert.equal(check.swingGuardArmed, true)
  const decision = guard.shouldRender3D(t, { swingActive: true })
  assert.equal(decision.render, false)
  assert.equal(decision.reason, 'swing-guard')
})

test('quality tiers step down under sustained load and upgrade only after hysteresis cooldown', () => {
  const guard = createRenderGuard({ warmupFrames: 0 })
  let t = 1000
  guard.markInteractive(t)

  // 4 severe slow frames (100ms) -> downgrade high -> medium
  for (let i = 0; i < 4; i++) {
    guard.beginFrame(t)
    guard.markRendered(t)
    t += 100
  }
  assert.equal(guard.tier().name, 'medium')
  assert.equal(guard.tier().maxPixelRatio, QUALITY_TIERS.medium.maxPixelRatio)

  // 4 severe slow frames (160ms) -> downgrade medium -> low
  for (let i = 0; i < 4; i++) {
    guard.beginFrame(t)
    guard.markRendered(t)
    t += 160
  }
  assert.equal(guard.tier().name, 'low')
  assert.equal(guard.tier().shadows, false)
  assert.equal(guard.state().swingGuardArmed, true)

  // Brief healthy burst before cooldown (5000ms) must NOT oscillate back up.
  for (let i = 0; i < 30; i++) {
    guard.beginFrame(t)
    guard.markRendered(t)
    t += 16.7
  }
  assert.equal(guard.tier().name, 'low')

  // Wait past cooldown and feed sustained healthy frames -> upgrades cleanly one step at a time.
  t += 5500
  for (let i = 0; i < 26; i++) {
    guard.beginFrame(t)
    guard.markRendered(t)
    t += 16.7
  }
  assert.equal(guard.tier().name, 'medium')

  for (let i = 0; i < 26; i++) {
    guard.beginFrame(t)
    guard.markRendered(t)
    t += 16.7
  }
  assert.equal(guard.tier().name, 'high')
})

test('idle frame throttling pauses unnecessary renders and wakes immediately on interaction', () => {
  const guard = createRenderGuard({ idleDelayMs: 500 })
  let t = 1000
  guard.markInteractive(t)
  assert.equal(guard.shouldRender3D(t).render, true)
  guard.markRendered(t)

  // After idleDelayMs, renders are throttled to idleFps (30fps = ~33.3ms on high tier).
  t = 1600
  assert.equal(guard.shouldRender3D(t).render, true)
  guard.markRendered(t)
  const throttled = guard.shouldRender3D(t + 16)
  assert.equal(throttled.render, false)
  assert.equal(throttled.reason, 'idle-throttle')

  // User taps aim -> wakes immediately!
  guard.markInteractive(t + 18)
  const awake = guard.shouldRender3D(t + 18)
  assert.equal(awake.render, true)
  assert.equal(awake.reason, 'interactive')
})

test('triple-buffered periodic GPU stalls downgrade quality and arm swing guard', () => {
  const guard = createRenderGuard({ warmupFrames: 0 })
  let t = 1000
  guard.markInteractive(t)
  // Pattern seen on Chromium SwiftShader / mobile GPUs: 2 queued 16.7ms frames then 1 backpressure stall
  const pattern = [16.7, 16.7, 240, 16.7, 16.7, 290, 16.7, 16.7, 310, 16.7, 16.7, 320]
  for (const dt of pattern) {
    guard.beginFrame(t)
    guard.markRendered(t)
    t += dt
  }
  guard.beginFrame(t)
  assert.equal(guard.tier().name, 'low')
  assert.equal(guard.state().swingGuardArmed, true)
})

test('first-frame shader compile spike on hole load never degrades a healthy 60Hz GPU', () => {
  const guard = createRenderGuard()
  let t = 1000
  guard.markInteractive(t)
  // Simulate 600ms first-frame shader compile spike followed by healthy 16.7ms frames
  guard.beginFrame(t)
  guard.markRendered(t)
  t += 600
  for (let i = 0; i < 30; i++) {
    const check = guard.beginFrame(t)
    assert.equal(check.quality.name, 'high')
    assert.equal(check.swingGuardArmed, false)
    guard.markRendered(t)
    t += 16.7
  }
})

test('tab backgrounding ignores elapsed gap and never falsely downgrades or arms guard', () => {
  const guard = createRenderGuard()
  let t = 1000
  guard.beginFrame(t)
  guard.markRendered(t)
  guard.setHidden(true)
  assert.equal(guard.shouldRender3D(t + 500).render, false)
  guard.setHidden(false)
  const check = guard.beginFrame(t + 10000)
  assert.equal(check.measuredCycleMs, null)
  assert.equal(check.quality.name, 'high')
  assert.equal(check.swingGuardArmed, false)
})
