/**
 * Turning the Earth freely, and bringing it back to north-up.
 *
 * The globe group may be mirrored (scale.x < 0, the inside view). A place on the unit globe is a local point
 * `p`; in the world it lies in the direction q · (S · p) from the globe's center, where q is the group's
 * rotation and S the mirror. These helpers work with that, so callers never handle the mirror themselves.
 */
import * as THREE from 'three'

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3()
const _ms = new THREE.Matrix4(), _mt = new THREE.Matrix4(), _qi = new THREE.Quaternion()
const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0)

function basis(fwd, up, out) {
  _u.copy(up).addScaledVector(fwd, -up.dot(fwd))
  if (_u.lengthSq() < 1e-8) _u.copy(X).addScaledVector(fwd, -X.dot(fwd))     // looking straight along `up`
  _u.normalize()
  _r.crossVectors(_u, fwd)
  return out.makeBasis(_r, _u, fwd)
}

/** The place (a local unit point) that lies in world direction `dir` from the globe's center. */
export function placeAt(globe, dir, out) {
  out.copy(dir).applyQuaternion(_qi.copy(globe.quaternion).invert())
  if (globe.scale.x < 0) out.x = -out.x
  return out.normalize()
}

/**
 * The rotation that puts local point `p` in world direction `dir` with the Earth's north as near to `up` as it
 * can be (so a map there reads north-up). `mirrored` is the inside view.
 */
export function uprightTurn(p, dir, mirrored, out, up = Y) {
  _a.copy(p); if (mirrored) _a.x = -_a.x
  _a.normalize(); _b.copy(dir).normalize()
  basis(_a, Y, _ms)                 // where the place and north are on the unturned globe
  basis(_b, up, _mt)                // where they should be
  return out.setFromRotationMatrix(_mt.multiply(_ms.transpose()))
}
