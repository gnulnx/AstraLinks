// Adaptive rendering quality, idle frame throttling, and swing-phase 3D render guard.
// Keeps the swing meter and controls responsive on stalled or software-rendered GPUs
// while preserving full 60fps 3D animation on healthy hardware-accelerated devices.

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
  // Thresholds for arming the swing render guard.
  swingGuardSlowMs: 55,
  swingGuardSlowCount: 3,
  swingGuardStallMs: 110,
  swingGuardStallCount: 2,
  swingGuardMidSwingStallMs: 70,
  swingGuardRecoverMs: 28,
  swingGuardRecoverStreak: 30,
  // Thresholds for stepping quality down / up with hysteresis.
  // Evaluated over a rolling window so triple-buffered periodic stalls
  // (e.g. [16.7, 16.7, 350ms]) are caught immediately while an isolated
  // GC or shader-compile hitch never degrades a healthy GPU.
  downFromHighAvgMs: 42,
  downFromHighStallMs: 80,
  downFromHighStallCount: 2,
  downFromMediumAvgMs: 75,
  downFromMediumStallMs: 140,
  downFromMediumStallCount: 2,
  upgradeMaxMs: 24,
  upgradeStreak: 24,
  upgradeCooldownMs: 5000,
  // Idle detection delay after the last interactive input or camera transition.
  idleDelayMs: 1200,
}

export function createRenderGuard(options = {}) {
  const cfg = { ...DEFAULTS, ...options }
  let tierIndex = 2 // 'high'
  let swingGuardArmed = false
  let recentCycles = []
  let warmupRemaining = cfg.warmupFrames
  let guardHealthyStreak = 0
  let upgradeHealthyStreak = 0
  let lastDowngradeAt = -Infinity
  let lastInteractiveAt = 0
  let lastRenderSubmittedAt = -Infinity
  let pendingRenderMeasure = false
  let pendingRenderStartedAt = 0
  let ewmaRenderCycleMs = 16.7
  let lastRenderCycleMs = 0
  let renderedFrames = 0
  let skippedFrames = 0
  let hidden = false

  function tier() {
    return QUALITY_TIERS[TIER_ORDER[tierIndex]]
  }

  function resetWindow() {
    recentCycles = []
    upgradeHealthyStreak = 0
  }

  function resetWarmup() {
    warmupRemaining = cfg.warmupFrames
    pendingRenderMeasure = false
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
  function beginFrame(now, { swingActive = false } = {}) {
    let measuredCycleMs = null
    let tierChanged = false

    if (pendingRenderMeasure) {
      pendingRenderMeasure = false
      const cycle = now - pendingRenderStartedAt
      if (!hidden && cycle > 0 && cycle <= cfg.maxValidGapMs) {
        measuredCycleMs = cycle
        lastRenderCycleMs = cycle
        if (warmupRemaining > 0 && !swingActive) {
          warmupRemaining--
        } else {
          ewmaRenderCycleMs =
            recentCycles.length === 0 ? cycle : ewmaRenderCycleMs * 0.75 + cycle * 0.25
          recentCycles.push(cycle)
          if (recentCycles.length > cfg.windowSize) recentCycles.shift()

          const avgCycle =
            recentCycles.reduce((sum, v) => sum + v, 0) / recentCycles.length
          const slowGuardCount = recentCycles.filter((v) => v >= cfg.swingGuardSlowMs).length
          const sharpGuardCount = recentCycles.filter((v) => v >= cfg.swingGuardStallMs).length

          // Swing guard arming / disarming
          if (
            sharpGuardCount >= cfg.swingGuardStallCount ||
            (swingActive && cycle >= cfg.swingGuardMidSwingStallMs) ||
            slowGuardCount >= cfg.swingGuardSlowCount
          ) {
            swingGuardArmed = true
            guardHealthyStreak = 0
          } else if (cycle <= cfg.swingGuardRecoverMs && tierIndex === 2) {
            guardHealthyStreak++
            if (guardHealthyStreak >= cfg.swingGuardRecoverStreak) {
              swingGuardArmed = false
              guardHealthyStreak = 0
            }
          } else {
            guardHealthyStreak = 0
          }

          // Quality tier downgrade / upgrade with hysteresis
          if (tierIndex === 2) {
            const stalls = recentCycles.filter((v) => v >= cfg.downFromHighStallMs).length
            if (
              stalls >= cfg.downFromHighStallCount ||
              (recentCycles.length >= cfg.minSamples && avgCycle >= cfg.downFromHighAvgMs)
            ) {
              tierChanged = downgrade(now)
            }
          } else if (tierIndex === 1) {
            const stalls = recentCycles.filter((v) => v >= cfg.downFromMediumStallMs).length
            if (
              stalls >= cfg.downFromMediumStallCount ||
              (recentCycles.length >= cfg.minSamples && avgCycle >= cfg.downFromMediumAvgMs)
            ) {
              tierChanged = downgrade(now)
            } else if (
              cycle <= cfg.upgradeMaxMs &&
              now - lastDowngradeAt >= cfg.upgradeCooldownMs
            ) {
              upgradeHealthyStreak++
              if (upgradeHealthyStreak >= cfg.upgradeStreak) tierChanged = upgrade()
            } else if (cycle > cfg.upgradeMaxMs) {
              upgradeHealthyStreak = 0
            }
          } else {
            // tierIndex === 0 ('low')
            if (
              cycle <= cfg.upgradeMaxMs &&
              now - lastDowngradeAt >= cfg.upgradeCooldownMs
            ) {
              upgradeHealthyStreak++
              if (upgradeHealthyStreak >= cfg.upgradeStreak) tierChanged = upgrade()
            } else if (cycle > cfg.upgradeMaxMs) {
              upgradeHealthyStreak = 0
            }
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
    if (force) {
      return { render: true, reason: 'active' }
    }
    const activeTier = tier()
    // Dynamic frame pacing on degraded tiers: never submit 3D frames faster than
    // the GPU can complete them, keeping the swap-chain queue depth <= 1 so DOM
    // controls and aim updates paint promptly between 3D frames.
    const paceMs =
      activeTier.minInteractiveIntervalMs > 0
        ? Math.max(activeTier.minInteractiveIntervalMs, Math.min(260, ewmaRenderCycleMs))
        : 0
    if (animating || swingActive) {
      if (paceMs > 0 && now - lastRenderSubmittedAt < paceMs) {
        skippedFrames++
        return { render: false, reason: 'paced' }
      }
      return { render: true, reason: 'active' }
    }
    const sinceInteractive = now - lastInteractiveAt
    if (sinceInteractive < cfg.idleDelayMs) {
      if (paceMs > 0 && now - lastRenderSubmittedAt < paceMs) {
        skippedFrames++
        return { render: false, reason: 'paced' }
      }
      return { render: true, reason: 'interactive' }
    }
    const idleIntervalMs = Math.max(1000 / activeTier.idleFps, paceMs)
    if (now - lastRenderSubmittedAt >= idleIntervalMs) {
      return { render: true, reason: 'idle-tick' }
    }
    skippedFrames++
    return { render: false, reason: 'idle-throttle' }
  }

  // Call immediately after submitting renderer.render().
  function markRendered(now) {
    renderedFrames++
    lastRenderSubmittedAt = now
    pendingRenderMeasure = true
    pendingRenderStartedAt = now
  }

  // Call on any user action (aim, club, spin, flyover, hole switch, resize, modal close)
  // so the next 3D frame updates immediately without waiting for an idle tick.
  function markInteractive(now) {
    lastInteractiveAt = now
  }

  function setHidden(isHidden) {
    hidden = Boolean(isHidden)
    if (hidden) pendingRenderMeasure = false
  }

  function state() {
    return {
      quality: tier(),
      tier: tier().name,
      swingGuardArmed,
      ewmaRenderCycleMs: Math.round(ewmaRenderCycleMs * 10) / 10,
      lastRenderCycleMs: Math.round(lastRenderCycleMs * 10) / 10,
      renderedFrames,
      skippedFrames,
    }
  }

  return {
    beginFrame,
    shouldRender3D,
    markRendered,
    markInteractive,
    resetWarmup,
    setHidden,
    state,
    tier,
  }
}
