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
})
