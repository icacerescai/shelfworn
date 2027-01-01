// The size the picture is seen at. At 1 it is as each view frames it: above it, part of that picture is seen,
// larger; below it, more than that picture: the projection itself is wider, and what comes into view is drawn.
// The shelf's size is what layouts.js says for the window. Only what is taken out and shut is brought closer or
// farther by hand. Pure: node --test can check it.

/** The farthest it goes: cases are still told apart, and a finger takes one. */
export const FARTHEST = 0.55
/** A size this near to normal is normal: a hand stops there. */
const NEAR = 0.03

/** The size that is shown for the one a hand asks for. @param {number} asked @param {number} normal */
export const settled = (asked, normal) => (Math.abs(asked - normal) < NEAR ? normal : asked)

/**
 * How far the picture may be from its middle, in half pictures. Closer, as far as there is picture; farther, while
 * nothing is seen that is not seen from the farthest. @param {number} size @param {number} farthest
 */
export const slack = (size, farthest) => (size >= 1 ? size - 1 : Math.max(0, Math.min(1 - size, size / farthest - 1)))

/** How many times more than at normal size is seen, from the middle to an edge. @param {{ z: number, x: number, y: number }} zoom */
export const seenBy = ({ z, x, y }) => (z < 1 ? (1 + Math.max(Math.abs(x), Math.abs(y))) / z : 1)
