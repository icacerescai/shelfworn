// Cases large and loose along an arc. The numbers were solved from the
// reference video: the corners of each case, measured on its frames, against a 14.2 x 12.4 cm box.
import { Vector3 } from 'three'
import { along, easeOut, ENTER, turn } from './pose.js'

const ARC = {
  x: [-53, -34.6, -17.5, -0.25, 16.2, 31],
  y: [-15, -9.4, -4.9, 0.4, 5.2, 11],
  z: [-64, -57, -47.8, -33, -32.5, -38],
  rx: [-20, -24, -28, -37, -29, -24],
  ry: [22, 9, -7, -30, -53, -72],
  rz: [2, 2, 1, -3, 0, 2]
}
const place = (/** @type {number} */ o) => ({
  position: new Vector3(along(ARC.x, -3, o), along(ARC.y, -3, o), along(ARC.z, -3, o)),
  quaternion: turn(along(ARC.rx, -3, o), along(ARC.ry, -3, o), along(ARC.rz, -3, o))
})

/** @type {import('./pose.js').View} */
export const arc = {
  id: 'arc',
  whole: true,
  fov: 42.7,
  reach: [4, 3],
  deep: 5,
  pull: [-0.0028, 0],
  place,
  arrive(o, late, t) {
    const pose = place(o)
    const wait = 1 - easeOut((t - 0.07 * Math.abs(o)) / ENTER)
    pose.position.y -= 30 * wait
    pose.position.x -= 3 * wait * o
    pose.quaternion.premultiply(turn(0, -42 * wait, 0))
    return pose
  }
}
