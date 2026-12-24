import test from 'node:test'
import assert from 'node:assert/strict'
import { tideline, timberfallBack } from '../src/golf/course.js'
import { newRound, takeShot } from '../src/golf/round.js'
import { discardSolo, pendingSoloSave, saveSolo, savedSolo, soloSaveChanged } from '../src/golf/progress.js'

const stroke = { aim: 0, club: 5, power: 0.001, timing: 0 }
function fresh(course) {
  const round = newRound(course)
  round.winds = [round.wind]
  return round
}
function localSlot() {
  let value = null
  return {
    getItem: () => value,
    setItem: (_, next) => { value = next },
    removeItem: () => { value = null },
  }
}

test('Quick Play only replaces the displayed save after a recorded stroke', () => {
  const storage = localSlot()
  const original = fresh(tideline)
  takeShot(tideline, original, stroke)
  assert.ok(saveSolo(tideline, original, storage))
  const before = storage.getItem()
  const replacement = fresh(timberfallBack)
  assert.deepEqual(pendingSoloSave(replacement, storage).round, original)
  assert.equal(saveSolo(timberfallBack, replacement, storage), false)
  assert.equal(storage.getItem(), before)
  takeShot(timberfallBack, replacement, stroke)
  assert.equal(saveSolo(timberfallBack, { ...replacement }, storage), false, 'unconfirmed replacement')
  assert.ok(saveSolo(timberfallBack, replacement, storage))
  assert.equal(storage.getItem(), JSON.stringify({ course: timberfallBack, round: replacement }))
  assert.equal(saveSolo(tideline, original, storage), false)
})

test('a second tab filling, changing or discarding the slot invalidates a pending Quick Play', () => {
  const storage = localSlot()
  const pending = fresh(tideline)
  const active = fresh(timberfallBack)
  assert.equal(pendingSoloSave(pending, storage), undefined)
  takeShot(tideline, pending, stroke)
  takeShot(timberfallBack, active, stroke)
  assert.ok(saveSolo(timberfallBack, active, storage))
  assert.ok(soloSaveChanged(pending, storage))
  assert.equal(saveSolo(tideline, pending, storage), false)

  const second = fresh(tideline)
  pendingSoloSave(second, storage)
  takeShot(tideline, second, stroke)
  takeShot(timberfallBack, active, stroke)
  assert.ok(saveSolo(timberfallBack, active, storage))
  assert.equal(saveSolo(tideline, second, storage), false)
  assert.deepEqual(savedSolo(storage).round, active)

  const third = fresh(tideline)
  const displayed = pendingSoloSave(third, storage)
  assert.ok(discardSolo(displayed, storage))
  takeShot(tideline, third, stroke)
  assert.equal(saveSolo(tideline, third, storage), false)
  assert.equal(storage.getItem(), null)
})
