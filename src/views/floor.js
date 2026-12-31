// Cases left lying about, seen from above. An endless surface with nothing under it: each row holds
// seven, and the row below goes on where the one above ends. What is uneven belongs to each album,
// so it always lies the same way.
import { Quaternion, Vector3 } from 'three'
import { focus, spot, turn } from './pose.js'

/** How far over the highest of the others the one in front lies: a little, to be felt more than seen. */
const HELD = 7.5
const ROW = 7
const ACROSS = 15.3
const DOWN = 13.6
const LEVEL = 1.3 // a case's thickness: neighbours lie at different heights, so where they overlap none goes through another
const LEVELS = 5
const FLAT = new Quaternion()

/** @param {number} o @param {import('./pose.js').Which} which */
const place = (o, { chance, slot, side, row = Math.round(o / ROW) }) => {
  const x = o - ROW * row
  const y = row - side
  const held = focus(Math.hypot(x, y))
  const loose = 1 - 0.65 * held
  const level = LEVEL * (((slot % LEVELS) + LEVELS) % LEVELS)
  return {
    position: new Vector3(
      ACROSS * x + (chance[0] - 0.5) * 2.6 * loose,
      -DOWN * y + (chance[1] - 0.5) * 2.2 * loose,
      -47 + level + (LEVEL * LEVELS + HELD - level) * held
    ),
    quaternion: FLAT.clone().slerp(turn((chance[1] - 0.5) * 5, (chance[0] - 0.5) * 5, (chance[2] - 0.5) * 24), loose)
  }
}

/** @type {import('./pose.js').View} */
export const floor = {
  id: 'floor',
  whole: true,
  fov: 42.7,
  reach: [17, 17],
  dim: 0.5,
  across: 1.15, // seven of them side by side, at the depth they lie
  guide: [-6.9, -4.5, -2, 0.5, 3, 4.9].map((x) => spot(x, 6.5)),
  rows: ROW,
  place,
  arrive(o, late, _t, which) {
    // Dropped from the viewer's side, the middle ones first.
    const pose = place(o, which)
    const far = Math.hypot(pose.position.x, pose.position.y)
    pose.position.z += late * Math.min(30, 12 + 0.6 * far)
    pose.position.y += late * 9
    pose.quaternion.multiply(turn(-24 * late, 0, (which.chance[2] - 0.5) * 50 * late))
    return pose
  }
}
