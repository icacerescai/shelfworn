// A pile seen on the diagonal, through a long lens, nearly without perspective. The numbers were solved from the
// reference video: the corners of each case, measured on its frames, against a 14.2 x 12.4 cm box.
import { Vector3 } from 'three'
import { focus, turn } from './pose.js'

const SKEW = turn(21.5, -24.6, -1.2)
const OUT = new Vector3(5, 0, 0).applyQuaternion(SKEW)
/** It goes on as it began, and tightens until it stops at so many centimetres. @param {number} by @param {number} most */
const tightens = (by, most) => most * Math.tanh(by / most)
/**
 * On a phone held upright the pile climbs more than it goes aside: every case is whole from side to side. Its far end
 * closes up under the menu's button.
 * @param {number} o @param {import('./pose.js').Which} [which]
 */
const place = (o, which) => ({
  position: (which?.upright
    ? new Vector3(-0.4 + tightens(1.6 * o, 2.6), -0.32 + (o > 0 ? tightens(4.8 * o, 13) : 4.8 * o), -158.5 - 4.18 * o).addScaledVector(OUT, 0.6 * focus(o))
    : new Vector3(-0.97 + 3.27 * o, -0.32 + 3.84 * o, -158.5 - 4.18 * o).addScaledVector(OUT, focus(o))),
  quaternion: SKEW.clone()
})

/** @type {import('./pose.js').View} */
export const skewed = {
  id: 'skewed',
  fov: 11.2,
  reach: [5, 8],
  pull: [-0.0042, 0.0042],
  place,
  arrive(o, late, _t, which) {
    // The pile slides in from the far end, upright at first.
    const pose = place(o + 11 * late, which)
    pose.position.x -= 14 * late * Math.max(0, 1 - late * 0.4)
    return pose
  }
}
