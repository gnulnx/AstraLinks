import test from 'node:test'
import assert from 'node:assert/strict'
import { createDiagnostics, sanitizePath, redactText } from '../src/golf/diagnostics.js'

test('diagnostics are disabled by default and record nothing until enabled', () => {
  const diag = createDiagnostics()
  assert.equal(diag.enabled, false)
  diag.updateContext({ renderer: 'SwiftShader', triangles: 500000 })
  diag.recordFrame({ dt: 400, renderMs: 250 })
  const req = diag.beginRequest('POST', '/api/rankings/tideline/start')
  assert.equal(req, null)
  const snap = diag.snapshot()
  assert.equal(snap.enabled, false)
  assert.equal(snap.frames.length, 0)
  assert.equal(snap.stalls.length, 0)
  assert.equal(snap.network.pending.length, 0)
  assert.equal(snap.renderer, '')
})

test('ring buffers stay strictly bounded under heavy frame, stall, and request volume', () => {
  let clock = 1000
  const diag = createDiagnostics({
    enabled: true,
    maxFrames: 20,
    maxStalls: 8,
    maxNetwork: 10,
    stallThresholdMs: 50,
    now: () => clock,
  })
  diag.updateContext({
    renderer: 'ANGLE (SwiftShader)',
    quality: 'low',
    pixelRatio: 0.85,
    drawingBuffer: [350, 665],
    ballNdc: [0, -0.4, 0.99],
    shadowsEnabled: false,
    renderGuardArmed: true,
    renderGuardActive: true,
    triangles: 185000,
    drawCalls: 42,
    hole: { id: 'tideline', name: 'Stormbreak Cove', index: 0, layout: 'stormbreak' },
    mode: 'practice',
    phase: 'swing:strike',
  })
  for (let i = 0; i < 150; i++) {
    clock += 16
    diag.recordFrame({ dt: i % 3 === 0 ? 120 + i : 16.7, renderMs: 4 })
  }
  for (let i = 0; i < 35; i++) {
    const id = diag.beginRequest('GET', '/api/rankings/tideline/hole?index=' + (i % 9))
    clock += 25
    diag.endRequest(id, { status: 200, ok: true })
  }
  const pendingId = diag.beginRequest('POST', '/api/rankings/daily/shot')
  clock += 40

  const snap = diag.snapshot()
  assert.equal(snap.enabled, true)
  assert.equal(snap.frames.length, 20)
  assert.equal(snap.stalls.length, 8)
  assert.equal(snap.network.recent.length, 10)
  assert.equal(snap.network.pending.length, 1)
  assert.equal(snap.network.pending[0].path, '/api/rankings/daily/shot')
  assert.equal(snap.network.pending[0].elapsedMs, 40)
  assert.equal(snap.hole.name, 'Stormbreak Cove')
  assert.deepEqual(snap.ballNdc, [0, -0.4, 0.99])
  assert.equal(snap.renderGuardActive, true)

  diag.endRequest(pendingId, { status: 200, ok: true })
  assert.equal(diag.snapshot().network.pending.length, 0)
})

test('sanitizePath and redactText strip credentials, tokens, recovery codes, and invite hashes', () => {
  const token = 'a'.repeat(64)
  const recovery = '0123456789abcdef0123456789abcdef'
  const inviteUrl = 'https://astralinks.example/?practice=stormbreak&token=' + token + '#invite=' + token

  assert.equal(sanitizePath(inviteUrl), '/?practice=stormbreak')
  assert.equal(
    sanitizePath('/api/rankings/tideline/hole?index=3&code=' + recovery + '&ticket=' + token),
    '/api/rankings/tideline/hole?index=3',
  )
  assert.equal(sanitizePath('/api/rankings/recover/' + recovery), '/api/rankings/recover/[redacted]')

  const leaked = 'Authorization: Bearer ' + token + ' code=' + recovery
  const cleaned = redactText(leaked)
  assert.doesNotMatch(cleaned, new RegExp(token))
  assert.doesNotMatch(cleaned, new RegExp(recovery))

  const diag = createDiagnostics({ enabled: true })
  const reqId = diag.beginRequest('POST', '/api/rankings/recover?code=' + recovery + '&token=' + token)
  diag.endRequest(reqId, { status: 401, ok: false, error: 'Bearer ' + token })
  const serialized = JSON.stringify(diag.snapshot())
  assert.doesNotMatch(serialized, new RegExp(token))
  assert.doesNotMatch(serialized, new RegExp(recovery))

  // M7: Reject secret/hex tokens, unknown course/practice IDs, embedded hex after underscores, & cap repeated keys
  assert.equal(sanitizePath('/api/rankings/tideline/hole?index=' + recovery), '/api/rankings/tideline/hole')
  assert.equal(sanitizePath('/?course=' + recovery + '&practice=stormbreak'), '/?practice=stormbreak')
  assert.equal(sanitizePath('/?course=arbitrarysecret&practice=notahole'), '/')
  assert.equal(sanitizePath('/?course=tideline&practice=glass'), '/?course=tideline&practice=glass')
  assert.equal(sanitizePath('/other?index=3&course=tideline'), '/other')
  assert.equal(
    sanitizePath('/api/rankings/tideline/hole?index=1&index=2&index=3&index=4'),
    '/api/rankings/tideline/hole?index=1',
  )
  assert.doesNotMatch(redactText('prefix_' + recovery + '_suffix'), new RegExp(recovery))
  diag.updateContext({
    renderer: 'Renderer Bearer ' + token + ' ' + 'x'.repeat(200),
    hole: { id: 'tideline_' + recovery, name: 'Secret_' + recovery, index: 0, layout: 'stormbreak' },
  })
  const metaSnap = diag.snapshot()
  assert.ok(metaSnap.renderer.length <= 140)
  assert.doesNotMatch(metaSnap.renderer, new RegExp(token))
  assert.doesNotMatch(metaSnap.hole.name, new RegExp(recovery))
  assert.doesNotMatch(metaSnap.hole.id, new RegExp(recovery))
  assert.equal(metaSnap.summary.renderCycleMetric, 'next-raf-proxy')
})

test('pending requests stay strictly bounded with overflow accounting and separate cadence vs render latency', () => {
  let clock = 500
  const diag = createDiagnostics({
    enabled: true,
    maxFrames: 16,
    maxStalls: 8,
    maxNetwork: 6,
    maxPending: 3,
    stallThresholdMs: 50,
    now: () => clock,
  })
  const ids = []
  for (let i = 0; i < 6; i++) {
    ids.push(diag.beginRequest('GET', '/api/rankings/tideline/hole?index=' + i))
  }
  assert.equal(ids.filter((id) => id !== null).length, 3)
  assert.equal(ids.filter((id) => id === null).length, 3)
  let snap = diag.snapshot()
  assert.equal(snap.network.pending.length, 3)
  assert.equal(snap.network.droppedPending, 3)

  // M6: Record smooth 16.7ms rAF ticks alongside a 280ms submitted render cycle
  diag.recordFrame({ rafDt: 16.7, renderCycleMs: 280, renderMs: 22, skipped: false, reason: 'active' })
  diag.recordFrame({ rafDt: 16.7, renderCycleMs: null, renderMs: 0, skipped: true, reason: 'swing-guard' })
  diag.recordFrame({ rafDt: 16.7, renderCycleMs: null, renderMs: 0, skipped: true, reason: 'swing-guard' })
  snap = diag.snapshot()
  assert.equal(snap.summary.avgRafDtMs, 16.7)
  assert.equal(snap.summary.avgRenderCycleMs, 280)
  assert.equal(snap.stalls.length, 1)
  assert.equal(snap.stalls[0].renderCycleMs, 280)

  // Disabling releases buffers and resets state cleanly (M5)
  diag.disable()
  const off = diag.snapshot()
  assert.equal(off.enabled, false)
  assert.equal(off.frames.length, 0)
  assert.equal(off.network.pending.length, 0)
  assert.equal(off.network.droppedPending, 0)
})
