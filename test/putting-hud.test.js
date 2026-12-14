import assert from 'node:assert/strict'
import test from 'node:test'
import { loadPreferences } from '../src/golf/putting-lab.js'

const from = entries => loadPreferences({ getItem: key => entries[key] ?? null }, false)

test('Cup up defaults on and reduced motion starts with stationary arrows', () => {
  const prefs = from({})
  assert.equal(prefs.settings.cupUp, true)
  assert.equal(prefs.settings.motion, true)
  assert.equal(prefs.low, false)
  assert.equal(loadPreferences(null, true).settings.motion, false)
})

test('migrate explicit choices and prefer the shared HUD after the first save', () => {
  const entries = { 'astralinks.putting.cupUp': 'false' }
  assert.equal(from(entries).settings.cupUp, false)
  entries['astralinks.puttingLab.v1'] = JSON.stringify({ cupUp: true, contours: false, index: 4 })
  const old = from(entries)
  assert.equal(old.index, 4)
  assert.equal(old.settings.cupUp, true)
  assert.equal(old.settings.contours, false)
  entries['astralinks.puttingHud.v1'] = JSON.stringify({ cupUp: false, low: true, index: 2 })
  const current = from(entries)
  assert.equal(current.settings.cupUp, false)
  assert.equal(current.settings.contours, true)
  assert.equal(current.low, true)
  assert.equal(current.index, 2)
})

test('invalid or blocked storage leaves the HUD usable', () => {
  const defaults = from({})
  assert.deepEqual(loadPreferences({ getItem() { throw new Error('blocked') } }, false), defaults)
  assert.deepEqual(from({ 'astralinks.puttingHud.v1': '{' }), defaults)
  assert.deepEqual(from({ 'astralinks.puttingHud.v1': '{"index":999,"low":1,"cupUp":"false"}' }), defaults)
})
