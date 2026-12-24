import test from 'node:test'
import assert from 'node:assert/strict'
import { createRenderGuard, QUALITY_TIERS } from '../src/golf/render-guard.js'

function delayedRenderer() {
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    TIMEOUT_EXPIRED: 0x911b,
    result: 0x911b,
    submitted: 0, polls: 0, released: [],
    fenceSync(condition, flags) {
      assert.equal(condition, gl.SYNC_GPU_COMMANDS_COMPLETE)
      assert.equal(flags, 0)
      return { id: ++gl.submitted }
    },
    clientWaitSync(sync, flags, timeout) {
      assert.equal(sync.id, gl.submitted)
      assert.equal(flags, 0)
      assert.equal(timeout, 0)
      gl.polls++
      return gl.result
    },
    deleteSync(sync) { gl.released.push(sync.id) },
  }
  return gl
}

test('software rendering holds one draw through fast callbacks and measures completion', () => {
  const gl = delayedRenderer()
  const guard = createRenderGuard()
  guard.trackRenderer(gl, 'ANGLE (Google, Vulkan, SwiftShader Device (Subzero))')
  guard.resetWarmup()
  assert.equal(guard.tier().name, 'low')
  guard.markRendered(1000)
  for (let i = 1; i <= 24; i++) {
    const now = 1000 + i * 16
    assert.equal(guard.beginFrame(now, { rafDelta: 16 }).measuredCycleMs, null)
    assert.deepEqual(guard.shouldRender3D(now, { animating: true, force: true }), {
      render: false, reason: 'gpu-pending',
    })
  }
  assert.equal(gl.submitted, 1)
  assert.equal(gl.polls, 24)
  gl.result = 0x911c // CONDITION_SATISFIED
  assert.equal(guard.beginFrame(1400, { rafDelta: 16 }).measuredCycleMs, 400)
  assert.deepEqual(gl.released, [1])
  assert.equal(guard.shouldRender3D(1400).reason, 'stall-recovery')
})

test('guarded swings leave graphics alone and do not charge meter time to the next shot', () => {
  const gl = delayedRenderer()
  const guard = createRenderGuard()
  guard.trackRenderer(gl, 'llvmpipe (LLVM)')
  guard.markRendered(1000)
  for (let i = 1; i < 60; i++) {
    guard.beginFrame(1000 + i * 16, { swingActive: true, rafDelta: 16 })
    assert.equal(guard.shouldRender3D(1000 + i * 16, { swingActive: true }).reason, 'swing-guard')
  }
  assert.equal(gl.polls, 0)
  gl.result = 0x911a // ALREADY_SIGNALED
  assert.equal(guard.beginFrame(2000).measuredCycleMs, null)
  assert.equal(guard.shouldRender3D(2000, { animating: true }).render, true)
  guard.markRendered(2000)
  guard.clearFence(true)
  guard.beginFrame(2016)
  assert.equal(gl.polls, 1)
  assert.deepEqual(gl.released, [1], 'a restored context must never receive its predecessor’s sync object')
  guard.markRendered(2200)
  guard.clearFence()
  guard.clearFence()
  assert.deepEqual(gl.released, [1, 3])
})

test('hardware and unidentified renderers keep the normal high-quality path', () => {
  for (const name of ['Apple GPU', 'Adreno (TM) 740', 'ANGLE (NVIDIA)', 'WebKit WebGL', '']) {
    const guard = createRenderGuard()
    const gl = delayedRenderer()
    guard.trackRenderer(gl, name)
    guard.markRendered(0)
    assert.equal(guard.beginFrame(16).quality.name, 'high')
    assert.equal(guard.shouldRender3D(16, { swingActive: true }).render, true)
    assert.equal(gl.submitted, 0)
  }
})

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

function runLoop(guard, { steps, startAt = 1000, renderCost, rafMs = 16.7, force = false, interactive = true }) {
  let t = startAt
  let lastDt = rafMs
  const submitTimes = []
  let skipped = 0
  if (interactive) guard.markInteractive(t)
  for (let i = 0; i < steps; i++) {
    guard.beginFrame(t, { swingActive: false, rafDelta: lastDt })
    const dec = guard.shouldRender3D(t, { swingActive: false, animating: false, force })
    if (dec.render) {
      submitTimes.push(t)
      guard.markRendered(t)
      const cost = typeof renderCost === 'function' ? renderCost(submitTimes.length - 1) : renderCost
      lastDt = cost
      t += cost
    } else {
      skipped++
      lastDt = rafMs
      t += rafMs
    }
    if (interactive) guard.markInteractive(t)
  }
  return { t, submitTimes, skipped }
}

test('quality tiers step down under sustained load and upgrade only after hysteresis cooldown', () => {
  const guard = createRenderGuard({ warmupFrames: 0 })
  // Drive full shouldRender3D() loop under sustained 60ms renders -> downgrade high -> medium (stays medium)
  let res = runLoop(guard, { steps: 18, startAt: 1000, renderCost: 60 })
  assert.equal(guard.tier().name, 'medium')
  assert.equal(guard.tier().maxPixelRatio, QUALITY_TIERS.medium.maxPixelRatio)

  // Sustained 160ms renders -> downgrade medium -> low
  res = runLoop(guard, { steps: 40, startAt: res.t, renderCost: 160 })
  assert.equal(guard.tier().name, 'low')
  assert.equal(guard.tier().shadows, false)
  assert.equal(guard.state().swingGuardArmed, true)

  // Brief healthy burst before cooldown (5000ms) must NOT oscillate back up.
  res = runLoop(guard, { steps: 40, startAt: res.t, renderCost: 16.7 })
  assert.equal(guard.tier().name, 'low')

  // Wait past cooldown and feed sustained healthy frames through real loop -> upgrades cleanly one step at a time.
  res = runLoop(guard, { steps: 140, startAt: res.t + 5500, renderCost: 16.7 })
  assert.equal(guard.tier().name, 'medium')

  res = runLoop(guard, { steps: 140, startAt: res.t, renderCost: 16.7 })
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
  const pattern = [16.7, 16.7, 240, 16.7, 16.7, 290, 16.7, 16.7, 310, 16.7, 16.7, 320]
  runLoop(guard, {
    steps: 80,
    startAt: 1000,
    renderCost: (idx) => pattern[idx % pattern.length],
  })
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

test('severe 350ms stalls reserve rendering-free rAF callbacks for DOM and input', () => {
  const guard = createRenderGuard({ warmupFrames: 0 })
  let t = 1000
  guard.markInteractive(t)
  let rendered = 0
  let skippedRecovery = 0
  let lastDt = 16.7
  for (let i = 0; i < 30; i++) {
    guard.beginFrame(t, { swingActive: false, rafDelta: lastDt })
    const decision = guard.shouldRender3D(t, { swingActive: false, animating: false })
    if (decision.render) {
      rendered++
      guard.markRendered(t)
      // Simulate heavy 350ms blocked render completion
      lastDt = 350
      t += 350
    } else {
      if (decision.reason === 'stall-recovery' || decision.reason === 'paced') {
        skippedRecovery++
      }
      // Unblocked rAF tick finishes at 16.7ms so DOM/input paints smoothly
      lastDt = 16.7
      t += 16.7
    }
    guard.markInteractive(t)
  }
  assert.ok(skippedRecovery >= 10, 'expected stall-recovery/paced skipped rAF ticks, got ' + skippedRecovery)
  assert.ok(rendered < 12, 'expected throttled WebGL submissions under 350ms stalls, got ' + rendered)
  assert.equal(guard.state().swingGuardArmed, true)
})

test('warmup enforces both stall-recovery skips and 180ms cooldown deadline on high tier (H3, M6)', () => {
  const guard = createRenderGuard({ warmupFrames: 4 })
  const { submitTimes, skipped } = runLoop(guard, {
    steps: 40,
    startAt: 1000,
    renderCost: 500,
    force: true,
  })
  // Even on high tier during warmup, a 500ms render at t=1000 completes at 1500 and must
  // honor the full 180ms recovery deadline (next submission >= 1680ms, NOT 1533ms)!
  assert.ok(submitTimes.length >= 3)
  assert.ok(
    submitTimes[1] - submitTimes[0] >= 500 + 180 - 1,
    `expected >=680ms between warmup 500ms submissions, got ${submitTimes[1] - submitTimes[0]}ms`,
  )
  assert.ok(
    submitTimes[2] - submitTimes[1] >= 500 + 180 - 1,
    `expected >=680ms between second warmup 500ms submissions, got ${submitTimes[2] - submitTimes[1]}ms`,
  )
  assert.ok(skipped >= 20, 'expected substantial skipped recovery frames during 500ms stalls, got ' + skipped)

  // M6: clearPendingRender prevents mode/replay boundary gap from polluting cycle measurement
  const boundaryGuard = createRenderGuard({ warmupFrames: 0 })
  boundaryGuard.markRendered(1000)
  boundaryGuard.clearPendingRender()
  const afterBoundary = boundaryGuard.beginFrame(1900, { rafDelta: 16.7 })
  assert.equal(afterBoundary.measuredCycleMs, null)
})

test('healthy 30Hz display stays on high tier and recovers cleanly if transiently degraded', () => {
  const guard = createRenderGuard({ warmupFrames: 0 })
  let t = 1000
  guard.markInteractive(t)
  // Establish steady 30Hz (33.3ms) display cadence
  for (let i = 0; i < 40; i++) {
    const check = guard.beginFrame(t, { swingActive: i >= 20 && i < 30, rafDelta: 33.3 })
    assert.equal(check.quality.name, 'high')
    assert.equal(check.swingGuardArmed, false)
    const dec = guard.shouldRender3D(t, { swingActive: i >= 20 && i < 30 })
    assert.equal(dec.render, true)
    guard.markRendered(t)
    t += 33.3
  }
  // Force a real slowdown burst -> downgrades from high to medium
  for (let i = 0; i < 4; i++) {
    guard.beginFrame(t, { rafDelta: 120 })
    guard.markRendered(t)
    t += 120
  }
  assert.equal(guard.tier().name, 'medium')
  // Wait past cooldown, then resume healthy 30Hz -> upgrades back to high and disarms guard
  t += 5500
  for (let i = 0; i < 60; i++) {
    guard.beginFrame(t, { rafDelta: 33.3 })
    guard.markRendered(t)
    t += 33.3
  }
  assert.equal(guard.tier().name, 'high')
  assert.equal(guard.state().swingGuardArmed, false)
})

test('isolated 350ms GC hitch on a healthy 60Hz device does not degrade quality or arm guard', () => {
  const guard = createRenderGuard({ warmupFrames: 0 })
  let t = 1000
  guard.markInteractive(t)
  for (let i = 0; i < 12; i++) {
    guard.beginFrame(t, { rafDelta: 16.7 })
    guard.markRendered(t)
    t += 16.7
  }
  // Single isolated 350ms GC pause while not swinging
  t += 350
  const spike = guard.beginFrame(t, { swingActive: false, rafDelta: 350 })
  assert.equal(spike.quality.name, 'high')
  assert.equal(spike.swingGuardArmed, false)
  // Followed by healthy 60Hz frames
  for (let i = 0; i < 15; i++) {
    const check = guard.beginFrame(t, { rafDelta: 16.7 })
    assert.equal(check.quality.name, 'high')
    assert.equal(check.swingGuardArmed, false)
    guard.markRendered(t)
    t += 16.7
  }
})

test('resetWarmup clears stale per-hole measurement window without erasing learned cadence', () => {
  const guard = createRenderGuard({ warmupFrames: 2 })
  let t = 1000
  // Warm up and record one slow sample on hole 1
  for (let i = 0; i < 4; i++) {
    guard.beginFrame(t, { rafDelta: 16.7 })
    guard.markRendered(t)
    t += i === 3 ? 95 : 16.7
  }
  guard.beginFrame(t, { rafDelta: 95 })
  // Transition to hole 2: warmup resets so next hole's shader compile spike doesn't compound
  guard.resetWarmup()
  guard.markRendered(t)
  t += 400
  const postHoleLoad = guard.beginFrame(t, { rafDelta: 400 })
  assert.equal(postHoleLoad.quality.name, 'high')
  assert.equal(postHoleLoad.swingGuardArmed, false)
})

test('catches delayed Chromium double-buffered swap-chain GPU stall arriving on tick N+2 after a 16.7ms paced tick', () => {
  const guard = createRenderGuard({ warmupFrames: 0 })
  let t = 1000
  guard.markInteractive(t)
  // Submit frame N
  guard.beginFrame(t, { rafDelta: 16.7 })
  assert.equal(guard.shouldRender3D(t, { animating: true }).render, true)
  guard.markRendered(t)

  // Tick N+1 arrives 16.7ms later (spare swap-chain buffer!) -> fast direct cycle
  t += 16.7
  const fastCheck = guard.beginFrame(t, { rafDelta: 16.7 })
  assert.ok(Math.abs(fastCheck.measuredCycleMs - 16.7) < 0.01)
  // Suppose tick N+1 is skipped (e.g., paced), so NO new render was submitted on N+1.

  // Tick N+2 arrives 520ms later when the GPU finishes frame N's draw!
  t += 520
  const delayed = guard.beginFrame(t, { rafDelta: 520 })
  assert.equal(delayed.measuredCycleMs, 520, 'must detect delayed swap-chain stall on tick N+2')
  // And MUST enforce stall-recovery skip instead of immediately submitting another 520ms frame!
  const dec = guard.shouldRender3D(t, { animating: true })
  assert.equal(dec.render, false)
  assert.equal(dec.reason, 'stall-recovery')
})
