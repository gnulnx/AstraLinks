// Adaptive rendering quality, dynamic completion-based frame pacing, idle frame
// throttling, and swing-phase 3D render guard.
// Keeps the swing meter and controls responsive on stalled or software-rendered GPUs
// while preserving full native-cadence 3D animation on healthy devices (30/60/120 Hz).

export const QUALITY_TIERS = {
  high: {
    name: 'high',
    maxPixelRatio: 1.7,
    shadows: true,
    shadowMapSize: 2048,
    idleFps: 30,
    minInteractiveIntervalMs: 0,
  },
  medium: {
    name: 'medium',
    maxPixelRatio: 1.15,
    shadows: true,
    shadowMapSize: 1024,
    idleFps: 15,
    minInteractiveIntervalMs: 65,
  },
  low: {
    name: 'low',
    maxPixelRatio: 0.75,
    shadows: false,
    shadowMapSize: 512,
    idleFps: 8,
    minInteractiveIntervalMs: 140,
  },
}

const TIER_ORDER = ['low', 'medium', 'high']

const DEFAULTS = {
  // Ignore gaps longer than this (e.g. tab switch, debugger pause, OS sleep).
  maxValidGapMs: 2500,
  // Ignore initial rendered frames after hole load so one-time shader compilation
  // or texture upload never falsely downgrades a healthy hardware GPU.
  warmupFrames: 4,
  windowSize: 12,
  minSamples: 6,
  cadenceWindowSize: 24,
  // Thresholds for arming the swing render guard (also scaled by display cadence).
  swingGuardSlowMs: 55,
  swingGuardSlowCount: 3,
  swingGuardStallMs: 110,
  swingGuardStallCount: 2,
  swingGuardMidSwingStallMs: 75,
  swingGuardRecoverMs: 28,
  swingGuardRecoverStreak: 24,
  // Outlier-resistant tier downgrade rules (median + multi-stall count).
  downFromHighMedianMs: 42,
  downFromHighStallMs: 80,
  downFromHighStallCount: 2,
  downFromMediumMedianMs: 75,
  downFromMediumStallMs: 140,
  downFromMediumStallCount: 2,
  // Severe stall recovery: reserve rendering-free rAF callbacks after a stall
  // so DOM controls and input paint promptly without waiting behind another render.
  severeStallMs: 120,
  heavyStallMs: 240,
  maxRecoveryCooldownMs: 180,
  // Hysteresis for stepping back up.
  upgradeMaxMs: 24,
  upgradeStreak: 24,
  upgradeCooldownMs: 5000,
  // Idle detection delay after the last interactive input or camera transition.
  idleDelayMs: 1200,
}

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))
  return sorted[idx]
}

export function createRenderGuard(options = {}) {
  const cfg = { ...DEFAULTS, ...options }
  let tierIndex = 2 // 'high'
  let swingGuardArmed = false
  let recentCycles = []
  let cadenceSamples = []
  let baselineFrameMs = 16.7
  let warmupRemaining = cfg.warmupFrames
  let guardHealthyStreak = 0
  let upgradeHealthyStreak = 0
  let lastDowngradeAt = -Infinity
  let lastInteractiveAt = 0
  let lastRenderSubmittedAt = -Infinity
  let lastRenderCompletedAt = -Infinity
  let nextAllowedRenderAt = 0
  let cooldownSkipFrames = 0
  let pendingRenderMeasure = false
  let pendingRenderStartedAt = 0
  // Track up to 2 post-submit rAF callbacks so delayed Chromium double/triple-buffered
  // swap-chain GPU stalls (e.g. submit -> 16.7ms spare buffer -> 500ms GPU backpressure)
  // are caught and paced rather than blindly submitting another heavy 3D frame.
  let swapChainWatchFrames = 0
  let ewmaRenderCycleMs = 16.7
  let lastRenderCycleMs = 0
  let renderedFrames = 0
  let skippedFrames = 0
  let hidden = false
  let softwareGL = null
  let fence = null

  // Software rasterizers can accept dozens of expensive draws while rAF
  // still reports 60 Hz. Start conservatively and let the normal upgrade
  // rules raise quality when completed draws actually keep up.
  function trackRenderer(gl, name) {
    if (!/SwiftShader|llvmpipe|softpipe|Software Rasterizer|Microsoft Basic Render Driver/i.test(name)) return
    softwareGL = gl
    tierIndex = 0
    swingGuardArmed = true
    cfg.warmupFrames = 0
    warmupRemaining = 0
  }

  function clearFence(contextRestored = false) {
    if (fence && !contextRestored) softwareGL.deleteSync(fence)
    fence = null
  }

  function tier() {
    return QUALITY_TIERS[TIER_ORDER[tierIndex]]
  }

  function effectiveCadenceMs() {
    return Math.max(16.7, Math.min(36, baselineFrameMs))
  }

  function updateCadence(rafDelta) {
    if (!Number.isFinite(rafDelta) || rafDelta < 4 || rafDelta > 80) return
    cadenceSamples.push(rafDelta)
    if (cadenceSamples.length > cfg.cadenceWindowSize) cadenceSamples.shift()
    if (cadenceSamples.length >= 6) {
      const sorted = cadenceSamples.slice().sort((a, b) => a - b)
      // Use the 20th percentile of observed rAF deltas as the display's natural refresh cadence.
      const p20 = percentile(sorted, 0.2)
      baselineFrameMs = Math.max(8, Math.min(36, p20))
    }
  }

  function resetWindow() {
    recentCycles = []
    upgradeHealthyStreak = 0
  }

  function resetWarmup() {
    warmupRemaining = cfg.warmupFrames
    recentCycles = []
    guardHealthyStreak = 0
    upgradeHealthyStreak = 0
    cooldownSkipFrames = 0
    nextAllowedRenderAt = 0
    pendingRenderMeasure = false
    swapChainWatchFrames = 0
  }

  function downgrade(now) {
    if (tierIndex <= 0) return false
    tierIndex--
    lastDowngradeAt = now
    resetWindow()
    if (tierIndex < 2) swingGuardArmed = true
    return true
  }

  function upgrade() {
    if (tierIndex >= TIER_ORDER.length - 1) return false
    tierIndex++
    resetWindow()
    return true
  }

  // Call at the start of every rAF tick before deciding whether to submit a 3D frame.
  // Measures the real GPU-pacing cycle time since the previous submitted 3D render.
  function beginFrame(now, { swingActive = false, rafDelta = null } = {}) {
    let measuredCycleMs = null
    let tierChanged = false

    if (!hidden && rafDelta !== null) updateCadence(rafDelta)

    // A zero-timeout poll leaves the DOM and shot clock running. Don't
    // even query GL during a guarded swing. Measure the whole draw cycle
    // once its fence signals, including any intervening fast callbacks.
    if (fence) {
      // We cannot time completion across an interval where polling is
      // suspended. Charging the whole backswing would delay ball flight.
      const suspended = hidden || (swingActive && swingGuardArmed)
      if (suspended) clearPendingRender()
      if (suspended || softwareGL.clientWaitSync(fence, 0, 0) === softwareGL.TIMEOUT_EXPIRED)
        return { measuredCycleMs, tierChanged, quality: tier(), swingGuardArmed }
      clearFence()
    }

    let cycle = null
    if (pendingRenderMeasure) {
      pendingRenderMeasure = false
      const directCycle = now - pendingRenderStartedAt
      if (!hidden && directCycle > 0 && directCycle <= cfg.maxValidGapMs) {
        cycle = directCycle
        if (directCycle >= cfg.severeStallMs) swapChainWatchFrames = 0
      } else {
        swapChainWatchFrames = 0
      }
    } else if (swapChainWatchFrames > 0) {
      swapChainWatchFrames--
      if (!hidden && rafDelta !== null && rafDelta >= cfg.severeStallMs && rafDelta <= cfg.maxValidGapMs) {
        cycle = rafDelta
        swapChainWatchFrames = 0
      }
    }

    if (cycle !== null) {
      measuredCycleMs = cycle
      lastRenderCycleMs = cycle
      lastRenderCompletedAt = now
      if (rafDelta === null) updateCadence(cycle)

      const cadence = effectiveCadenceMs()
      const downHighMedian = Math.max(cfg.downFromHighMedianMs, cadence * 1.65)
      const downHighStall = Math.max(cfg.downFromHighStallMs, cadence * 2.4)
      const downMedMedian = Math.max(cfg.downFromMediumMedianMs, cadence * 2.2)
      const downMedStall = Math.max(cfg.downFromMediumStallMs, cadence * 3.5)
      const guardSlow = Math.max(cfg.swingGuardSlowMs, cadence * 1.8)
      const guardStall = Math.max(cfg.swingGuardStallMs, cadence * 3.0)
      const guardMidStall = Math.max(cfg.swingGuardMidSwingStallMs, cadence * 2.2)
      const upgradeLimit = Math.max(cfg.upgradeMaxMs, cadence * 1.25)
      const guardRecoverLimit = Math.max(cfg.swingGuardRecoverMs, cadence * 1.35)

      // H3: Apply severe-stall cooldown even during warmup so consecutive 300-500ms
      // frames cannot pile up before warmup ends, without prematurely downgrading a healthy GPU.
      if (cycle >= cfg.severeStallMs) {
        const skip = cycle >= cfg.heavyStallMs ? 2 : 1
        cooldownSkipFrames = Math.max(cooldownSkipFrames, skip)
        const cooldownMs = Math.min(cfg.maxRecoveryCooldownMs, Math.round(cycle * 0.4))
        nextAllowedRenderAt = Math.max(nextAllowedRenderAt, now + cooldownMs)
      }

      if (warmupRemaining > 0 && !swingActive) {
        warmupRemaining--
      } else {
        ewmaRenderCycleMs =
          recentCycles.length === 0 ? cycle : ewmaRenderCycleMs * 0.75 + cycle * 0.25
        recentCycles.push(cycle)
        if (recentCycles.length > cfg.windowSize) recentCycles.shift()

        if (cycle < cfg.severeStallMs && tierIndex < 2) {
          const activeTier = tier()
          const paceAfterComplete = Math.max(
            activeTier.minInteractiveIntervalMs * 0.5,
            Math.min(cfg.maxRecoveryCooldownMs, Math.round(ewmaRenderCycleMs * 0.35)),
          )
          nextAllowedRenderAt = Math.max(nextAllowedRenderAt, now + paceAfterComplete)
        }

        const sorted = recentCycles.slice().sort((a, b) => a - b)
        const medianCycle = percentile(sorted, 0.5)
        const slowGuardCount = recentCycles.filter((v) => v >= guardSlow).length
        const sharpGuardCount = recentCycles.filter((v) => v >= guardStall).length

        // Swing guard arming / disarming
        if (
          sharpGuardCount >= cfg.swingGuardStallCount ||
          (swingActive && cycle >= guardMidStall) ||
          slowGuardCount >= cfg.swingGuardSlowCount
        ) {
          swingGuardArmed = true
          guardHealthyStreak = 0
        } else if (cycle <= guardRecoverLimit && tierIndex === 2) {
          guardHealthyStreak++
          if (guardHealthyStreak >= cfg.swingGuardRecoverStreak) {
            swingGuardArmed = false
            guardHealthyStreak = 0
          }
        } else if (cycle > guardRecoverLimit) {
          guardHealthyStreak = 0
        }

        // Outlier-resistant quality tier downgrade / upgrade with hysteresis
        if (tierIndex === 2) {
          const stalls = recentCycles.filter((v) => v >= downHighStall).length
          if (
            stalls >= cfg.downFromHighStallCount ||
            (recentCycles.length >= cfg.minSamples && medianCycle >= downHighMedian)
          ) {
            tierChanged = downgrade(now)
          }
        } else if (tierIndex === 1) {
          const stalls = recentCycles.filter((v) => v >= downMedStall).length
          if (
            stalls >= cfg.downFromMediumStallCount ||
            (recentCycles.length >= cfg.minSamples && medianCycle >= downMedMedian)
          ) {
            tierChanged = downgrade(now)
          } else if (
            cycle <= upgradeLimit &&
            now - lastDowngradeAt >= cfg.upgradeCooldownMs
          ) {
            upgradeHealthyStreak++
            if (upgradeHealthyStreak >= cfg.upgradeStreak) tierChanged = upgrade()
          } else if (cycle > upgradeLimit) {
            upgradeHealthyStreak = 0
          }
        } else {
          // tierIndex === 0 ('low')
          if (
            cycle <= upgradeLimit &&
            now - lastDowngradeAt >= cfg.upgradeCooldownMs
          ) {
            upgradeHealthyStreak++
            if (upgradeHealthyStreak >= cfg.upgradeStreak) tierChanged = upgrade()
          } else if (cycle > upgradeLimit) {
            upgradeHealthyStreak = 0
          }
        }
      }
    }

    return {
      measuredCycleMs,
      tierChanged,
      quality: tier(),
      swingGuardArmed,
    }
  }

  // Decide whether to submit a WebGL 3D render on this rAF tick.
  function shouldRender3D(now, { swingActive = false, animating = false, force = false } = {}) {
    if (hidden) {
      skippedFrames++
      return { render: false, reason: 'hidden' }
    }
    // Always honor swing render guard during active power/strike/contact timing
    // once sustained slow frames have been detected.
    if (swingActive && swingGuardArmed) {
      skippedFrames++
      return { render: false, reason: 'swing-guard' }
    }
    if (fence) {
      skippedFrames++
      return { render: false, reason: 'gpu-pending' }
    }
    // H3: Reserve rendering-free rAF callbacks after a severe stall so DOM updates
    // and user input are guaranteed paint slots even when a redraw is requested.
    if (cooldownSkipFrames > 0) {
      cooldownSkipFrames--
      skippedFrames++
      return { render: false, reason: 'stall-recovery' }
    }
    const activeTier = tier()
    // H3: Honor severe-stall recovery deadlines on EVERY tier (including high-tier warmup),
    // while keeping healthy frames unaffected (nextAllowedRenderAt only advances on stalls/degraded tiers).
    if (now < nextAllowedRenderAt) {
      skippedFrames++
      return { render: false, reason: 'paced' }
    }
    if (force || animating || swingActive) {
      return { render: true, reason: 'active' }
    }
    const sinceInteractive = now - lastInteractiveAt
    if (sinceInteractive < cfg.idleDelayMs) {
      return { render: true, reason: 'interactive' }
    }
    const idleIntervalMs = 1000 / activeTier.idleFps
    if (now - lastRenderSubmittedAt >= idleIntervalMs - 1.5) {
      return { render: true, reason: 'idle-tick' }
    }
    skippedFrames++
    return { render: false, reason: 'idle-throttle' }
  }

  // Call immediately after submitting renderer.render().
  function markRendered(now) {
    if (softwareGL) fence = softwareGL.fenceSync(softwareGL.SYNC_GPU_COMMANDS_COMPLETE, 0)
    renderedFrames++
    lastRenderSubmittedAt = now
    pendingRenderMeasure = true
    pendingRenderStartedAt = now
    swapChainWatchFrames = 2
  }

  // Call on any user action (aim, club, spin, flyover, hole switch, resize, modal close)
  // so the next 3D frame updates promptly without waiting for an idle tick.
  function markInteractive(now) {
    lastInteractiveAt = now
  }

  // M6: Clear any in-flight next-rAF render-cycle measurement across mode/replay/visibility boundaries.
  function clearPendingRender() {
    pendingRenderMeasure = false
    swapChainWatchFrames = 0
  }

  function setHidden(isHidden) {
    hidden = Boolean(isHidden)
    if (hidden) {
      pendingRenderMeasure = false
      swapChainWatchFrames = 0
      cooldownSkipFrames = 0
    }
  }

  function state() {
    return {
      quality: tier(),
      tier: tier().name,
      swingGuardArmed,
      baselineFrameMs: Math.round(baselineFrameMs * 10) / 10,
      ewmaRenderCycleMs: Math.round(ewmaRenderCycleMs * 10) / 10,
      lastRenderCycleMs: Math.round(lastRenderCycleMs * 10) / 10,
      renderedFrames,
      skippedFrames,
    }
  }

  return {
    trackRenderer,
    clearFence,
    beginFrame,
    shouldRender3D,
    markRendered,
    markInteractive,
    clearPendingRender,
    resetWarmup,
    setHidden,
    state,
    tier,
  }
}
