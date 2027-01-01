// Sleeves in a record shop's crate: one behind another, facing the viewer, seen from a little above.
// The ones already flipped past lean over towards the viewer and lie there, showing their backs.
import { Vector3 } from 'three'
import { DEG, reachOf, spot, turn } from './pose.js'

const REACH = /** @type {[number, number]} */ ([7, 10])
const SHORT = /** @type {[number, number]} */ ([7, 6]) // the farthest are a line each
const ABOVE = 21 // degrees the viewer looks down
const TALL = 6.2 // half a case's height: they tip over on their lower edge
const APART = 4.1 // enough for the head of each print to show over the one before
const LOOK = turn(ABOVE, 0, 0)
const smooth = (/** @type {number} */ t) => {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

/** @param {number} o @param {import('./pose.js').Which} which */
const place = (o, { chance, light, wider = 1, tall }) => {
  const past = Math.max(0, -o)
  const behind = Math.max(0, o)
  const fallen = smooth(past)
  // Nobody puts them back quite straight; the one in front is squared up.
  const loose = smooth(Math.abs(o))
  // Upright they lean back a little on the next one; flipped, each lies on top of the one before it.
  const under = Math.max(0, past - 1)
  const lean = -8 + 71 * fallen
  // Past the last one drawn there is nothing to see: they come down from over the picture, taller where the light drawing is seen: a telephone. Seen farther off, that is higher up, and they are farther back too.
  const high = (light ? 32 : 24) * wider ** 2 * Math.min(4, Math.max(0, behind - reachOf(crate, light, wider)[1]))
  // In a window much taller than wide they drop further, or their backs would be much of it.
  const foot = new Vector3((chance[0] - 0.5) * 0.9 * loose, high - TALL - (tall ? 2.6 : 0.7) * fallen - 0.95 * under, 1.3 * fallen + 0.5 * under - APART * behind)
  const position = foot.add(new Vector3(0, TALL * Math.cos(lean * DEG), TALL * Math.sin(lean * DEG)))
  position.applyQuaternion(LOOK).add(new Vector3(0, -0.1, -32.5))
  return { position, quaternion: turn(lean, (chance[1] - 0.5) * 3 * loose, (chance[2] - 0.5) * 1.6 * loose).premultiply(LOOK) }
}

/** @type {import('./pose.js').View} */
export const crate = {
  id: 'crate',
  whole: true,
  alone: true,
  fov: 42.7,
  reach: REACH,
  short: SHORT,
  deep: 5,
  pull: [-0.003, 0.0052],
  out: [0, 2.4, 0],
  dim: 0.8,
  // The ones flipped past lie down, head to the viewer: there it stands up by the top wall.
  guide: [spot(-7.5, 5.3, { left: 1 }), spot(-8.3, 5.3, { left: 1 }), { at: [-7.5, 6.25, 0.45], right: [1, 0, 0], up: [0, 0, -1], left: 1 }],
  place,
  arrive(o, late, _t, which) {
    // They are lowered into the crate, the nearest first.
    const pose = place(o + 2.5 * late, which)
    pose.position.y += late * (7 + 2.2 * Math.abs(o))
    pose.position.z -= late * 10
    return pose
  }
}
