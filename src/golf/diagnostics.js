// Opt-in performance diagnostics with bounded ring buffers and strict credential redaction.
// Disabled by default; enable via ?perf=1 (or ?diag=1) or the programmatic API.

const DEFAULT_MAX_FRAMES = 120
const DEFAULT_MAX_STALLS = 32
const DEFAULT_MAX_NETWORK = 40
const DEFAULT_STALL_MS = 50

const SAFE_QUERY_KEYS = new Set(['index', 'course', 'practice'])
const SECRET_PATTERN =
  /(?:bearer\s+[a-z0-9._~+/=-]+|\b[0-9a-f]{24,}\b|(?:token|secret|code|ticket|auth|password|invite)=[^&\s]+)/gi

function round1(value) {
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : null
}

// Strip credentials, query secrets, hashes, and hostnames from any URL or path string.
export function sanitizePath(raw) {
  if (typeof raw !== 'string' || !raw) return ''
  try {
    const url = new URL(raw, 'https://local.invalid')
    const kept = []
    for (const [key, value] of url.searchParams.entries()) {
      if (SAFE_QUERY_KEYS.has(key) && /^[a-zA-Z0-9_-]{1,32}$/.test(value)) {
        kept.push(key + '=' + value)
      }
    }
    const cleanPath = url.pathname.replace(SECRET_PATTERN, '[redacted]')
    return kept.length ? cleanPath + '?' + kept.join('&') : cleanPath
  } catch {
    return raw.split(/[?#]/)[0].replace(SECRET_PATTERN, '[redacted]').slice(0, 160)
  }
}

export function redactText(value) {
  if (typeof value !== 'string') return ''
  return value.replace(SECRET_PATTERN, '[redacted]').slice(0, 200)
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

export function createDiagnostics({
  enabled = false,
  maxFrames = DEFAULT_MAX_FRAMES,
  maxStalls = DEFAULT_MAX_STALLS,
  maxNetwork = DEFAULT_MAX_NETWORK,
  stallThresholdMs = DEFAULT_STALL_MS,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
} = {}) {
  let active = Boolean(enabled)
  const frames = createRing(maxFrames)
  const stalls = createRing(maxStalls)
  const completedRequests = createRing(maxNetwork)
  const pendingRequests = new Map()
  let nextReqId = 1
  const listeners = new Set()

  const meta = {
    renderer: '',
    quality: 'high',
    pixelRatio: null,
    drawingBuffer: null,
    shadowsEnabled: null,
    renderGuardArmed: false,
    renderGuardActive: false,
    triangles: 0,
    drawCalls: 0,
    hole: null,
    mode: 'lobby',
    phase: 'idle',
  }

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
    if (!active) clear()
    notify()
    return active
  }

  function clear() {
    frames.clear()
    stalls.clear()
    completedRequests.clear()
    pendingRequests.clear()
  }

  function updateContext(patch) {
    if (!active || !patch) return
    if (typeof patch.renderer === 'string') meta.renderer = redactText(patch.renderer)
    if (typeof patch.quality === 'string') meta.quality = patch.quality
    if (Number.isFinite(patch.pixelRatio)) meta.pixelRatio = round1(patch.pixelRatio)
    if (Array.isArray(patch.drawingBuffer) && patch.drawingBuffer.length === 2) {
      meta.drawingBuffer = [
        Math.round(patch.drawingBuffer[0]),
        Math.round(patch.drawingBuffer[1]),
      ]
    }
    if (typeof patch.shadowsEnabled === 'boolean') meta.shadowsEnabled = patch.shadowsEnabled
    if (typeof patch.renderGuardArmed === 'boolean') meta.renderGuardArmed = patch.renderGuardArmed
    if (typeof patch.renderGuardActive === 'boolean') meta.renderGuardActive = patch.renderGuardActive
    if (Number.isFinite(patch.triangles)) meta.triangles = Math.round(patch.triangles)
    if (Number.isFinite(patch.drawCalls)) meta.drawCalls = Math.round(patch.drawCalls)
    if (patch.hole !== undefined) {
      meta.hole = patch.hole
        ? {
            id: typeof patch.hole.id === 'string' ? patch.hole.id : '',
            name: typeof patch.hole.name === 'string' ? patch.hole.name : '',
            index: Number.isInteger(patch.hole.index) ? patch.hole.index : null,
            layout: typeof patch.hole.layout === 'string' ? patch.hole.layout : '',
          }
        : null
    }
    if (typeof patch.mode === 'string') meta.mode = patch.mode
    if (typeof patch.phase === 'string') meta.phase = patch.phase
  }

  function recordFrame({ dt, renderMs = 0, skipped = false, reason = 'active' }) {
    if (!active) return
    const ts = Math.round(now())
    const entry = {
      t: ts,
      dt: round1(dt),
      renderMs: round1(renderMs),
      skipped: Boolean(skipped),
      reason: String(reason),
    }
    frames.push(entry)
    if (Number.isFinite(dt) && dt >= stallThresholdMs) {
      stalls.push({
        t: ts,
        dt: round1(dt),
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
  // Never accepts or stores headers, tokens, request bodies, or response bodies.
  function beginRequest(method, url) {
    if (!active) return null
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
    if (!active || id == null) return
    const entry = pendingRequests.get(id)
    if (!entry) return
    pendingRequests.delete(id)
    completedRequests.push({
      method: entry.method,
      path: entry.path,
      status: Number.isInteger(status) ? status : null,
      ok: Boolean(ok),
      durationMs: round1(Math.max(0, now() - entry.startedAt)),
      ...(error ? { error: redactText(String(error)) } : {}),
    })
  }

  function snapshot() {
    const frameList = frames.toArray()
    const rendered = frameList.filter((f) => !f.skipped && Number.isFinite(f.dt))
    const dts = rendered.map((f) => f.dt).sort((a, b) => a - b)
    const avgDtMs = dts.length
      ? round1(dts.reduce((a, b) => a + b, 0) / dts.length)
      : null
    const p95DtMs = dts.length
      ? dts[Math.min(dts.length - 1, Math.floor(dts.length * 0.95))]
      : null
    const currentNow = now()
    const pending = Array.from(pendingRequests.values()).map((r) => ({
      method: r.method,
      path: r.path,
      elapsedMs: round1(Math.max(0, currentNow - r.startedAt)),
    }))
    return {
      enabled: active,
      capturedAt: new Date().toISOString(),
      renderer: meta.renderer,
      quality: meta.quality,
      pixelRatio: meta.pixelRatio,
      drawingBuffer: meta.drawingBuffer,
      shadowsEnabled: meta.shadowsEnabled,
      renderGuardArmed: meta.renderGuardArmed,
      renderGuardActive: meta.renderGuardActive,
      triangles: meta.triangles,
      drawCalls: meta.drawCalls,
      hole: meta.hole,
      mode: meta.mode,
      phase: meta.phase,
      summary: {
        bufferedFrames: frameList.length,
        maxFrames: frames.capacity,
        avgDtMs,
        p95DtMs,
        stallCount: stalls.size,
        pendingRequests: pending.length,
      },
      frames: frameList,
      stalls: stalls.toArray(),
      network: {
        pending,
        recent: completedRequests.toArray(),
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

export function mountDiagnosticsOverlay(diagnostics, parent) {
  const panel = document.createElement('aside')
  panel.id = 'perfHud'
  panel.className = 'perf-hud'
  panel.setAttribute('aria-label', 'Performance diagnostics')
  panel.hidden = !diagnostics.enabled

  const line = document.createElement('span')
  line.className = 'perf-summary'
  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.textContent = 'Copy'
  copyBtn.title = 'Copy diagnostics JSON (no credentials)'
  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.textContent = '×'
  closeBtn.setAttribute('aria-label', 'Disable performance diagnostics')
  panel.append(line, copyBtn, closeBtn)
  parent.append(panel)

  let copyFeedbackUntil = 0
  copyBtn.onclick = async () => {
    const json = JSON.stringify(diagnostics.snapshot(), null, 2)
    try {
      await navigator.clipboard.writeText(json)
      copyBtn.textContent = 'Copied'
    } catch {
      copyBtn.textContent = 'Logged'
      console.info('[AstraLinks Perf]', json)
    }
    copyFeedbackUntil = performance.now() + 1500
  }
  closeBtn.onclick = () => diagnostics.disable()

  let lastPaint = 0
  function refresh(now = performance.now()) {
    panel.hidden = !diagnostics.enabled
    if (!diagnostics.enabled) return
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

  diagnostics.subscribe(() => refresh(performance.now() + 300))
  return { panel, refresh }
}
