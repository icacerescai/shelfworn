// The size the person sees it at. At 1 the picture is as each view frames it: above it, part of that picture is seen,
// larger; below it, more than that picture: the projection itself is wider, and what comes into view is drawn.
// Normal size is where it starts and where it goes back to: 1, or what layouts.js says for a narrow window.
// Pure: node --test can check it.
import { DEG } from './views/pose.js'

/** The farthest it goes: cases are still told apart, and a finger takes one. */
export const FARTHEST = 0.55
/** A size this near to normal is normal: a hand stops there. */
const NEAR = 0.03

/**
 * The farthest a view goes in a window of some width over height. One whose rows end goes no farther than where they
 * would show their ends. @param {Pick<import('./views/pose.js').View, 'fov' | 'across'>} view @param {number} aspect
 */
export const farthestIn = (view, aspect) =>
  view.across ? Math.min(1, Math.max(FARTHEST, (Math.tan((view.fov * DEG) / 2) * aspect) / view.across)) : FARTHEST

/** The size that is shown for the one a hand asks for. @param {number} asked @param {number} normal */
export const settled = (asked, normal) => (Math.abs(asked - normal) < NEAR ? normal : asked)

/**
 * How far the picture may be from its middle, in half pictures. Closer, as far as there is picture; farther, while
 * nothing is seen that is not seen from the farthest. @param {number} size @param {number} farthest
 */
export const slack = (size, farthest) => (size >= 1 ? size - 1 : Math.max(0, Math.min(1 - size, size / farthest - 1)))

/** How many times more than at normal size is seen, from the middle to an edge. @param {{ z: number, x: number, y: number }} zoom */
export const seenBy = ({ z, x, y }) => (z < 1 ? (1 + Math.max(Math.abs(x), Math.abs(y))) / z : 1)

/** The person's size, as it was written down: 1 or farther. Null if they have none. @param {string | null} text */
export const remembered = (text) => {
  const size = Number(text)
  return size >= FARTHEST && size <= 1 ? size : null
}
