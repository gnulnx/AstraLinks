import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3 } from 'three'
import { clubsAtAddress, golfPose } from '../src/golf/pose.js'
import { positionPlayer } from '../src/golf/players.js'
import { portraitPose } from '../src/golf/player-preview.js'
import { isGolfer, roster } from '../src/golf/roster.js'

const asset = (id, extension) => new URL('../public/golf/players/' + id + '.' + extension, import.meta.url)

for (const id of roster) {
  test(id + ' fits the unchanged swing solver, slopes and celebrations for every club', async () => {
    const bytes = await readFile(asset(id, 'glb'))
    const portrait = await readFile(asset(id, 'webp'))
    assert.equal(portrait.toString('ascii', 8, 12), 'WEBP')
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '')
    const model = scene.getObjectByName('Athlete')
    assert.ok(model.isSkinnedMesh)
    assert.equal(model.skeleton.bones.length, 15)
    assert.ok(model.geometry.index.count / 3 < 45000)
    const fit = positionPlayer(scene)
    function verify(pose, club) {
      const original = JSON.stringify(pose)
      fit(pose, club)
      assert.equal(JSON.stringify(pose), original)
      scene.updateMatrixWorld(true)
      model.skeleton.update()
      assert.ok(model.skeleton.boneMatrices.every(Number.isFinite))
      for (const [i, side] of ['L', 'R'].entries()) {
        const point = (joint) => model.skeleton.getBoneByName(joint + side).getWorldPosition(new Vector3())
        assert.ok(point('hand').distanceTo(pose.arms[i].hand) < 1e-6)
        assert.ok(point('shoe').distanceTo(pose.legs[i].toe) < 1e-6)
        assert.ok(point('forearm').distanceTo(pose.arms[i].hand) < 1e-6)
      }
    }
    verify(portraitPose(2, id), 0)
    for (const club of clubsAtAddress.keys()) {
      for (const phase of [-1, -0.4, 0, 0.5, 1]) {
        verify(golfPose(club, phase, { ground: (x, z) => x * 0.06 - z * 0.1 }), club)
      }
      const shot = { reaction: { kind: 'eagle', sunk: true, at: 100 } }
      verify(golfPose(club, 1, { shot, elapsed: 830 }), club)
    }
    model.skeleton.dispose()
    model.geometry.dispose()
    model.material.dispose()
  })
}

test('file paths and non-string values cannot select a model', () => {
  for (const input of ['../maya', '', 'grant.glb', ['kai'], false, null, {}, undefined])
    assert.equal(isGolfer(input), false)
})
