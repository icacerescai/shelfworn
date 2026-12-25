// How a sheet of paper bends. Pure: node --test checks it.
//
// A sheet is held by its spine, at 0, and its free edge is at 1. It only bends one way, so each line across it is a curve
// as long as the sheet is wide: paper does not stretch. The curve goes flat up to `from`, turns over evenly along `along`,
// and goes on flat, the other way. A short `along` is a tight roll under a slow thumb; a long one, a page that swings over.

/** @typedef {{ x: number, z: number, angle: number }} Point `x`: how far from the spine, in widths of the sheet, negative once over; `z`: how high; `angle`: which way the paper goes there, from 0 to π */

const { PI, sin, cos, min, max } = Math
const within = (/** @type {number} */ v, /** @type {number} */ low, /** @type {number} */ high) => min(high, max(low, v))

/** Where a point of the sheet is. @param {number} s from 0 at the spine to 1 at the edge @param {number} from @param {number} along @returns {Point} */
export function pointAt(s, from, along) {
  const r = along / PI
  const begins = max(0, from)
  const first = PI * within((begins - from) / along, 0, 1)
  const angle = PI * within((s - from) / along, 0, 1)
  if (s <= begins) return { x: s * cos(first), z: s * sin(first), angle: first }
  const beyond = max(0, s - max(begins, from + along))
  return { x: begins + r * (sin(angle) - sin(first)) - beyond, z: r * (cos(first) - cos(angle)), angle }
}

/** Where the turn begins for the free edge to be at `edge`, from 1 (not turned) to -1 (turned). @param {number} edge @param {number} along */
export function fromFor(edge, along) {
  let [low, high] = [-along, 1]
  if (edge >= 1) return high
  if (edge <= -1) return low
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2
    if (pointAt(1, middle, along).x < edge) low = middle
    else high = middle
  }
  return (low + high) / 2
}

/** How far out the sheet reaches: past there, what is under it is seen. @param {number} from @param {number} along */
export function reach(from, along) {
  const edge = pointAt(1, from, along).x
  const top = from + along / 2 // where it stands upright
  return top > 0 && top < 1 ? pointAt(top, from, along).x : max(0, edge)
}
