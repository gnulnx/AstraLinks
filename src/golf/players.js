import { Quaternion, Vector3 } from 'three'
import { isGolfer } from './roster.js'
import { clubsAtAddress } from './pose.js'

const up = new Vector3(0, 1, 0)
const sides = ['L', 'R']

// Blender's rest rig uses world-space pivots, +Y along the limb. Only the
// visual mesh is fitted to the solved joints. The club and ball never read it.
export function positionPlayer(model) {
  const bone = {}
  model.traverse((o) => {
    if (o.isBone) bone[o.name] = o
    if (o.isSkinnedMesh) {
      o.castShadow = true
      o.frustumCulled = false
    }
  })
  const delta = new Vector3()
  const hold = new Quaternion()
  const place = (joint, point, rotation) => {
    joint.position.copy(point)
    joint.quaternion.copy(rotation)
  }
  const span = (joint, a, b, length) => {
    delta.subVectors(b, a)
    joint.position.copy(a)
    joint.scale.y = delta.length() / length
    joint.quaternion.setFromUnitVectors(up, delta.normalize())
  }
  return (p, club) => {
    place(bone.hips, p.pelvis, p.hips)
    place(bone.shirt, p.shoulder, p.chest)
    bone.head.position.set(0.049, 0.144, 0).applyQuaternion(p.chest).add(p.shoulder)
    bone.head.quaternion.copy(p.head)
    const shaft = delta.copy(clubsAtAddress[club].shaft).normalize().applyQuaternion(p.clubRotation)
    hold.setFromUnitVectors(up, shaft)
    for (const [i, suffix] of sides.entries()) {
      const { hip, knee, ankle, toe, q } = p.legs[i]
      const { socket, elbow, hand } = p.arms[i]
      span(bone['thigh' + suffix], knee, hip, 0.464)
      span(bone['shin' + suffix], ankle, knee, 0.439)
      place(bone['shoe' + suffix], toe, q)
      span(bone['sleeve' + suffix], elbow, socket, 0.336)
      span(bone['forearm' + suffix], hand, elbow, 0.368)
      const palm = bone['hand' + suffix]
      place(palm, hand, hold)
      if (i === 1 && p.handRotation) palm.quaternion.copy(p.handRotation)
      if (i === 1 && p.release) palm.quaternion.slerp(bone.forearmR.quaternion, p.release)
    }
  }
}

// Keep the last download so going straight from the picker to the tee doesn't
// need a second transfer. Each renderer owns and disposes its own skeleton.
let recent
export async function loadPlayer(id) {
  if (!isGolfer(id)) throw new Error('Unknown golfer.')
  if (recent?.id !== id) {
    const bytes = fetch('/golf/players/' + id + '.glb', { signal: AbortSignal.timeout(15000) }).then(
      (response) => {
        if (!response.ok) throw new Error('Golfer unavailable.')
        return response.arrayBuffer()
      },
    )
    recent = { id, bytes }
  }
  const download = recent
  try {
    const [{ GLTFLoader }, bytes] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      download.bytes,
    ])
    const { scene } = await new GLTFLoader().parseAsync(bytes, '')
    const mesh = scene.getObjectByName('Athlete')
    if (!mesh?.isSkinnedMesh || !mesh.skeleton.getBoneByName('head')) throw new Error('Invalid golfer.')
    mesh.material.roughness = 0.76
    mesh.material.metalness = 0
    return {
      id,
      scene,
      pose: positionPlayer(scene),
      dispose() {
        scene.removeFromParent()
        mesh.skeleton.dispose()
        mesh.geometry.dispose()
        mesh.material.dispose()
      },
    }
  } catch (err) {
    if (recent === download) recent = null
    throw err
  }
}
