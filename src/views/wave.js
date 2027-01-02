// The pile turns about the discs' own axis while the axis itself barely moves. The numbers were solved from the
// reference video: the corners of each case, measured on its frames, against a 14.2 x 12.4 cm box.
import { Vector3 } from 'three'
import { along, focus, spot, turn } from './pose.js'

/** How far out of the pile the one in front goes, along its own width, in centimetres: a little, to be felt more than seen. */
const ASIDE = 3.5

const WAVE = {
  x: [-20.5, -11.4, -6.6, -2.5, 1.6, 3.9, 7.4, 10.4, 13.2],
  y: [20.5, 13.6, 8.7, 5.2, 1.9, -4.4, -6.9, -10.2, -13.6],
  z: [-41, -42, -42.2, -42.9, -45.3, -49, -54, -58, -62],
  pitch: [-40, -39, -38, -36, -39, -44, -42, -40, -40],
  yaw: [-36, -36, -36, -36, -40, -42, -40, -38, -38],
  spin: [-44, -28, -11, 5, 26, 46, 62, 76, 90]
}
const place = (/** @type {number} */ o, /** @type {import('./pose.js').Which} */ { wider = 1 }) => {
  const quaternion = turn(along(WAVE.pitch, -4, o), along(WAVE.yaw, -4, o), along(WAVE.spin, -4, o), 'YXZ')
  return {
    // Past the last one drawn the tail leaves the picture.
    position: new Vector3(along(WAVE.x, -4, o), along(WAVE.y, -4, o) - 8 * Math.max(0, o - Math.ceil(9 * wider)), along(WAVE.z, -4, o)).addScaledVector(new Vector3(ASIDE, 0, 0).applyQuaternion(quaternion), focus(o)),
    quaternion
  }
}

/** @type {import('./pose.js').View} */
export const wave = {
  id: 'wave',
  fov: 42.7,
  reach: [6, 9],
  deep: 4, // its tail goes down and out at the side: seen farther off, more of it is there to leave
  pull: [-0.003, -0.004],
  // Each lies under the one before: only its left side is in sight, which the turn takes to the bottom.
  guide: [spot(-6.9, 6.5), spot(-7.5, -6, { left: 1 }), spot(-7.5, 5.1, { left: 1 }), spot(-8.3, 6, { right: [0, -1, 0], up: [1, 0, 0] })],
  place,
  arrive(o, late, _t, which) {
    // It climbs from the near end and the head unrolls last.
    const pose = place(o + 9 * late, which)
    const curl = late * Math.max(0, 2 - o) * 0.16
    pose.quaternion.multiply(turn(0, 0, 60 * curl))
    pose.position.x += 6 * curl
    pose.position.y -= 7 * curl
    return pose
  }
}
