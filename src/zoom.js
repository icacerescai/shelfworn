// The size the picture is seen at. At 1 it is as each view frames it: above it, part of that picture is seen,
// larger; below it, more than that picture: the projection itself is wider, and what comes into view is drawn.
// The shelf's size is what layouts.js says for the window. What is taken out and shut is brought closer or farther by
// hand, and the views too for whoever asked for it in Settings. Pure: node --test can check it.
import { spotOf } from './layouts.js'

/** The farthest it goes: cases are still told apart, and a finger takes one. */
export const FARTHEST = 0.55
/** A size this near to normal is normal: a hand stops there. */
const NEAR = 0.03

/** How much farther than its own framing a view goes, where that is as far as `FARTHEST` already: on a telephone held upright. */
const FARTHER = 0.75
/**
 * The farthest a view goes, for whoever brings the views closer and farther. One whose rows end goes no farther than where they would
 * show their ends. @param {import('./views/pose.js').View} view @param {number} aspect @param {number} normal the size it is framed at
 */
export function farthestIn(view, aspect, normal) {
  if (view.ends) return normal
  const last = ((view.rows ?? 1) - 1) / 2 // places from the middle of a row to its last case, which takes half a place more
  const wide = last ? ((spotOf(view, aspect, last)[0] - spotOf(view, aspect, -last)[0]) / 2) * (1 + 0.5 / last) : Infinity
  return Math.min(normal, Math.max(Math.min(FARTHEST, normal * FARTHER), 1 / wide))
}

/** The size that is shown for the one a hand asks for. @param {number} asked @param {number} normal */
export const settled = (asked, normal) => (Math.abs(asked - normal) < NEAR ? normal : asked)

/**
 * How far the picture may be from its middle, in half pictures. Closer, as far as there is picture; farther, while
 * nothing is seen that is not seen from the farthest. @param {number} size @param {number} farthest
 */
export const slack = (size, farthest) => (size >= 1 ? size - 1 : Math.max(0, Math.min(1 - size, size / farthest - 1)))

/** How many times more than at normal size is seen, from the middle to an edge. @param {{ z: number, x: number, y: number }} zoom */
export const seenBy = ({ z, x, y }) => (z < 1 ? (1 + Math.max(Math.abs(x), Math.abs(y))) / z : 1)

/**
 * How many times farther than at its framing a hand goes for one disc more, with the picture this many times closer. The disc in front goes
 * farther on the screen too, and stays under the hand: never past it if it did not go past it before. A way that the picture
 * does not go, as across a crate, takes no more than it did.
 * @param {number} closer @param {number} stride how many pixels the one in front goes for one more, as it is framed @param {number} pull how many discs the hand takes with each pixel, as it is framed
 */
export const heavier = (closer, stride, pull) => Math.max(1, Math.min(closer, closer * stride * Math.abs(pull)))

/** How far from the middle the disc in front may be while they go by, in half pictures. */
const NEARLY = 0.25
/** Where the closer picture goes so that the disc in front is near its middle: no farther than it takes. @param {number} at where it is, in that picture at size 1 @param {number} size @param {number} moved where the picture is */
export const bringing = (at, size, moved) => Math.max(-NEARLY - at * size, Math.min(NEARLY - at * size, moved))
