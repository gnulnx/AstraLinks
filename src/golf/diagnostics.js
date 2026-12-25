import { isGolfer } from './roster.js'

// Opt-in performance diagnostics with lazy allocation, strictly bounded buffers,
// separate animation/render latency accounting, and credential redaction.
// Disabled by default; enable via ?perf=1 (or ?diag=1) or the programmatic API.

const DEFAULT_MAX_FRAMES = 120
const DEFAULT_MAX_STALLS = 32
const DEFAULT_MAX_NETWORK = 40
const DEFAULT_STALL_MS = 50

// M7: Match Bearer headers, embedded 24+ hex secrets (even after underscores/delimiters),
// and sensitive key=value pairs without relying on word boundaries that treat `_` as a word char.
const SECRET_PATTERN =
  /(?:bearer\s+[a-z0-9._~+/=-]+|(?<![0-9a-f])[0-9a-f]{24,}(?![0-9a-f])|(?:token|secret|code|ticket|auth|password|invite)=[^&\s]+)/gi

function round1(value) {
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : null
}

export function redactText(value, maxLen = 160) {
  if (typeof value !== 'string') return ''
  return value.replace(SECRET_PATTERN, '[redacted]').slice(0, maxLen)
}

const KNOWN_COURSES = new Set(['tideline', 'back', 'full', 'stock', 'daily', 'timberfall', 'timberback', 'timberfull'])
const KNOWN_PRACTICE = new Set([
  'stormbreak',
  'narrows',
  'quarry',
  'bog',
  'kettle',
  'hayfield',
  'breakwater',
  'keeper',
  'home',
  'landing',
  'ebb',
  'cathedral',
  'whale',
  'bellows',
  'blowdown',
  'staircase',
  'glass',
  'lastlight',
  'firstcar', 'moraine', 'meadow', 'trestle', 'logjam', 'fork', 'spillway', 'boathouse', 'veil',
  'midstation', 'needle', 'snowmelt', 'plunge', 'cloudbreak', 'spine', 'switchback', 'stillwater', 'homeward',
])

// Endpoint-specific query parameter validation: rejects hex tokens/codes and unknown IDs,
// deduplicates keys, and caps output length (M7).
function validQueryParam(pathname, key, value) {
  if (!value || SECRET_PATTERN.test(value)) {
    SECRET_PATTERN.lastIndex = 0
    return false
  }
  SECRET_PATTERN.lastIndex = 0
  if (key === 'index') return /^\/api\/rankings\/[a-z]+\/hole$/.test(pathname) && /^\d{1,3}$/.test(value)
  if (key === 'course') return pathname === '/' && KNOWN_COURSES.has(value)
  if (key === 'practice') return pathname === '/' && KNOWN_PRACTICE.has(value)
  return false
}

// Strip credentials, query secrets, hashes, and hostnames from any URL or path string.
export function sanitizePath(raw) {
  if (typeof raw !== 'string' || !raw) return ''
  try {
    const url = new URL(raw, 'https://local.invalid')
    const cleanPath = url.pathname.replace(SECRET_PATTERN, '[redacted]').slice(0, 120)
    const kept = []
    const seenKeys = new Set()
    for (const [key, value] of url.searchParams.entries()) {
      if (seenKeys.has(key) || kept.length >= 2) continue
      if (validQueryParam(cleanPath, key, value)) {
        seenKeys.add(key)
        kept.push(key + '=' + value)
      }
    }
    const full = kept.length ? cleanPath + '?' + kept.join('&') : cleanPath
    return full.slice(0, 160)
  } catch {
    return raw.split(/[?#]/)[0].replace(SECRET_PATTERN, '[redacted]').slice(0, 140)
  }
}

function createRing(limit) {
  const items = new Array(limit)
  let head = 0
  let count = 0
  return {
    push(item) {
      items[head] = item
      head = (head + 1) % limit
      if (count < limit) count++
    },
    toArray() {
      if (!count) return []
      const out = new Array(count)
      const start = count < limit ? 0 : head
      for (let i = 0; i < count; i++) out[i] = items[(start + i) % limit]
      return out
    },
    clear() {
      head = 0
      count = 0
      items.fill(undefined)
    },
    get size() {
      return count
    },
    get capacity() {
      return limit
    },
  }
}

function defaultMeta() {
  return {
    renderer: '',
    quality: 'high',
    pixelRatio: null,
    drawingBuffer: null,
    ballNdc: null,
    shadowsEnabled: null,
    renderGuardArmed: false,
    renderGuardActive: false,
    golfer: null,
    triangles: 0,
    drawCalls: 0,
    hole: null,
    mode: 'lobby',
    phase: 'idle',
  }
}

export function createDiagnostics({
  enabled = false,
  maxFrames = DEFAULT_MAX_FRAMES,
  maxStalls = DEFAULT_MAX_STALLS,
  maxNetwork = DEFAULT_MAX_NETWORK,
  maxPending = maxNetwork,
  stallThresholdMs = DEFAULT_STALL_MS,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
} = {}) {
  let active = Boolean(enabled)
  // Lazily allocated only while enabled (M5: zero buffer allocation when disabled).
  let frames = null
  let stalls = null
  let completedRequests = null
  let pendingRequests = null
  let droppedPending = 0
  let nextReqId = 1
  const listeners = new Set()
  // M5: Keep metadata unallocated until diagnostics is actually enabled.
  let meta = null

  function initStorage() {
    frames ??= createRing(maxFrames)
    stalls ??= createRing(maxStalls)
    completedRequests ??= createRing(maxNetwork)
    pendingRequests ??= new Map()
    meta ??= defaultMeta()
  }

  function releaseStorage() {
    frames = null
    stalls = null
    completedRequests = null
    pendingRequests = null
    droppedPending = 0
    meta = null
  }

  if (active) initStorage()

  function notify() {
    for (const fn of listeners) {
      try {
        fn(active)
      } catch {}
    }
  }

  function setEnabled(flag) {
    const next = Boolean(flag)
    if (next === active) return active
    active = next
    if (active) initStorage()
    else releaseStorage()
    notify()
    return active
  }

  function clear() {
    frames?.clear()
    stalls?.clear()
    completedRequests?.clear()
    pendingRequests?.clear()
    droppedPending = 0
  }

  function updateContext(patch) {
    if (!active || !patch) return
    if (typeof patch.renderer === 'string') meta.renderer = redactText(patch.renderer, 140)
    if (typeof patch.quality === 'string') meta.quality = redactText(patch.quality, 24)
    if (Number.isFinite(patch.pixelRatio)) meta.pixelRatio = round1(patch.pixelRatio)
    if (Array.isArray(patch.drawingBuffer) && patch.drawingBuffer.length === 2) {
      meta.drawingBuffer = [
        Math.round(patch.drawingBuffer[0]),
        Math.round(patch.drawingBuffer[1]),
      ]
    }
    if (patch.ballNdc !== undefined) {
      const point = patch.ballNdc
      meta.ballNdc = Array.isArray(point) && point.length === 3 && point.every(Number.isFinite) ? [...point] : null
    }
    if (typeof patch.shadowsEnabled === 'boolean') meta.shadowsEnabled = patch.shadowsEnabled
    if (typeof patch.renderGuardArmed === 'boolean') meta.renderGuardArmed = patch.renderGuardArmed
    if (typeof patch.renderGuardActive === 'boolean') meta.renderGuardActive = patch.renderGuardActive
    if ('golfer' in patch) meta.golfer = isGolfer(patch.golfer) ? patch.golfer : null
    if (Number.isFinite(patch.triangles)) meta.triangles = Math.round(patch.triangles)
    if (Number.isFinite(patch.drawCalls)) meta.drawCalls = Math.round(patch.drawCalls)
    if (patch.hole !== undefined) {
      meta.hole = patch.hole
        ? {
            id: typeof patch.hole.id === 'string' ? redactText(patch.hole.id, 48) : '',
            name: typeof patch.hole.name === 'string' ? redactText(patch.hole.name, 64) : '',
            index: Number.isInteger(patch.hole.index) ? patch.hole.index : null,
            layout: typeof patch.hole.layout === 'string' ? redactText(patch.hole.layout, 32) : '',
          }
        : null
    }
    if (typeof patch.mode === 'string') meta.mode = redactText(patch.mode, 32)
    if (typeof patch.phase === 'string') meta.phase = redactText(patch.phase, 32)
  }

  // Record animation cadence (`rafDt`) separately from submitted WebGL render latency (`renderCycleMs`).
  function recordFrame({
    rafDt = null,
    dt = null,
    renderCycleMs = null,
    renderMs = 0,
    skipped = false,
    reason = 'active',
  }) {
    if (!active) return
    const ts = Math.round(now())
    const cadenceMs = Number.isFinite(rafDt) ? rafDt : dt
    const entry = {
      t: ts,
      rafDt: round1(cadenceMs),
      renderCycleMs: round1(renderCycleMs),
      dt: round1(Number.isFinite(renderCycleMs) ? renderCycleMs : cadenceMs),
      renderMs: round1(renderMs),
      skipped: Boolean(skipped),
      reason: redactText(String(reason), 32),
    }
    frames.push(entry)
    const stallMetric = Number.isFinite(renderCycleMs)
      ? Math.max(renderCycleMs, Number.isFinite(cadenceMs) ? cadenceMs : 0)
      : cadenceMs
    if (Number.isFinite(stallMetric) && stallMetric >= stallThresholdMs) {
      stalls.push({
        t: ts,
        dt: round1(stallMetric),
        rafDt: round1(cadenceMs),
        renderCycleMs: round1(renderCycleMs),
        phase: meta.phase,
        mode: meta.mode,
        hole: meta.hole?.name || '',
        quality: meta.quality,
        renderGuardArmed: meta.renderGuardArmed,
        renderGuardActive: meta.renderGuardActive,
      })
    }
  }

  // Track pending and recent network requests by method/path/duration/status only.
  // Enforces strict capacity on pendingRequests with explicit overflow accounting (M5).
  function beginRequest(method, url) {
    if (!active) return null
    if (pendingRequests.size >= maxPending) {
      droppedPending++
      return null
    }
    const id = nextReqId++
    const entry = {
      id,
      method: String(method || 'GET').toUpperCase().slice(0, 12),
      path: sanitizePath(String(url || '')),
      startedAt: now(),
    }
    pendingRequests.set(id, entry)
    return id
  }

  function endRequest(id, { status = null, ok = false, error = null } = {}) {
    if (!active || id == null || !pendingRequests) return
    const entry = pendingRequests.get(id)
    if (!entry) return
    pendingRequests.delete(id)
    completedRequests.push({
      method: entry.method,
      path: entry.path,
      status: Number.isInteger(status) ? status : null,
      ok: Boolean(ok),
      durationMs: round1(Math.max(0, now() - entry.startedAt)),
      ...(error ? { error: redactText(String(error), 64) } : {}),
    })
  }

  function statsFor(values) {
    if (!values.length) return { avg: null, p95: null }
    const sorted = values.slice().sort((a, b) => a - b)
    return {
      avg: round1(sorted.reduce((a, b) => a + b, 0) / sorted.length),
      p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
    }
  }

  function snapshot() {
    const m = meta || defaultMeta()
    const frameList = frames ? frames.toArray() : []
    const rafDts = frameList.map((f) => f.rafDt).filter(Number.isFinite)
    const renderCycles = frameList.map((f) => f.renderCycleMs).filter(Number.isFinite)
    const rafStats = statsFor(rafDts)
    const renderStats = statsFor(renderCycles)
    const currentNow = now()
    const pending = pendingRequests
      ? Array.from(pendingRequests.values()).map((r) => ({
          method: r.method,
          path: r.path,
          elapsedMs: round1(Math.max(0, currentNow - r.startedAt)),
        }))
      : []
    return {
      enabled: active,
      capturedAt: new Date().toISOString(),
      renderer: m.renderer,
      quality: m.quality,
      pixelRatio: m.pixelRatio,
      drawingBuffer: m.drawingBuffer,
      ballNdc: m.ballNdc,
      shadowsEnabled: m.shadowsEnabled,
      renderGuardArmed: m.renderGuardArmed,
      renderGuardActive: m.renderGuardActive,
      golfer: m.golfer,
      triangles: m.triangles,
      drawCalls: m.drawCalls,
      hole: m.hole,
      mode: m.mode,
      phase: m.phase,
      summary: {
        bufferedFrames: frameList.length,
        maxFrames,
        // M6: Explicitly document that renderCycleMs is a next-rAF presentation-cycle proxy.
        renderCycleMetric: 'next-raf-proxy',
        avgDtMs: renderStats.avg ?? rafStats.avg,
        p95DtMs: renderStats.p95 ?? rafStats.p95,
        avgRafDtMs: rafStats.avg,
        p95RafDtMs: rafStats.p95,
        avgRenderCycleMs: renderStats.avg,
        p95RenderCycleMs: renderStats.p95,
        stallCount: stalls ? stalls.size : 0,
        pendingRequests: pending.length,
        droppedPending,
      },
      frames: frameList,
      stalls: stalls ? stalls.toArray() : [],
      network: {
        pending,
        recent: completedRequests ? completedRequests.toArray() : [],
        droppedPending,
      },
    }
  }

  return {
    get enabled() {
      return active
    },
    enable: () => setEnabled(true),
    disable: () => setEnabled(false),
    toggle: () => setEnabled(!active),
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    clear,
    updateContext,
    recordFrame,
    beginRequest,
    endRequest,
    snapshot,
  }
}

// Lazily mounts the diagnostics HUD only while enabled (M5: zero DOM nodes when disabled).
export function mountDiagnosticsOverlay(diagnostics, parent) {
  let panel = null
  let line = null
  let copyBtn = null
  let copyFeedbackUntil = 0
  let lastPaint = 0

  function ensureMounted() {
    if (panel) return
    panel = document.createElement('aside')
    panel.id = 'perfHud'
    panel.className = 'perf-hud'
    panel.setAttribute('aria-label', 'Performance diagnostics')

    line = document.createElement('span')
    line.className = 'perf-summary'
    copyBtn = document.createElement('button')
    copyBtn.type = 'button'
    copyBtn.textContent = 'Copy'
    copyBtn.title = 'Copy diagnostics JSON (no credentials)'
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.textContent = '×'
    closeBtn.setAttribute('aria-label', 'Disable performance diagnostics')
    panel.append(line, copyBtn, closeBtn)
    parent.append(panel)

    const btn = copyBtn
    btn.onclick = async () => {
      const json = JSON.stringify(diagnostics.snapshot(), null, 2)
      try {
        if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
        await navigator.clipboard.writeText(json)
        // M5: Guard against overlay unmount while clipboard write was pending.
        if (!btn.isConnected || btn !== copyBtn) return
        btn.textContent = 'Copied'
      } catch {
        if (!btn.isConnected || btn !== copyBtn) return
        // M7: Do not auto-dump full diagnostic snapshots into the browser console.
        btn.textContent = 'Use API'
      }
      copyFeedbackUntil = performance.now() + 1500
    }
    closeBtn.onclick = () => diagnostics.disable()
  }

  function unmount() {
    if (!panel) return
    panel.remove()
    panel = null
    line = null
    copyBtn = null
    copyFeedbackUntil = 0
    lastPaint = 0
  }

  function refresh(now = performance.now()) {
    if (!diagnostics.enabled) {
      unmount()
      return
    }
    ensureMounted()
    if (now - lastPaint < 250) return
    lastPaint = now
    if (copyFeedbackUntil && now >= copyFeedbackUntil) {
      copyBtn.textContent = 'Copy'
      copyFeedbackUntil = 0
    }
    const snap = diagnostics.snapshot()
    const dt = snap.summary.avgDtMs != null ? snap.summary.avgDtMs + 'ms' : '–'
    const tris = snap.triangles ? Math.round(snap.triangles / 1000) + 'k' : '0'
    const guard = snap.renderGuardActive
      ? ' · GUARD'
      : snap.renderGuardArmed
        ? ' · armed'
        : ''
    const net = snap.network.pending.length ? ' · net:' + snap.network.pending.length : ''
    line.textContent =
      snap.quality +
      ' · ' +
      dt +
      ' · ' +
      tris +
      'Δ/' +
      snap.drawCalls +
      guard +
      net
  }

  if (diagnostics.enabled) refresh(performance.now() + 300)
  diagnostics.subscribe(() => refresh(performance.now() + 300))
  return { refresh }
}
