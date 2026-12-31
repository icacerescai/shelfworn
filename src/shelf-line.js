// The things of a shelf one beside the other, in centimetres: each takes what it is thick, and the next one touches it. It goes
// round, as the rows do, and a shelf's next row goes on where the one above ends. Pure: node --test can check it.
import { albumAt } from './layouts.js'

/** Air between two that touch: the dark line that is seen between them. */
const CHINK = 0.12
/** Between the last one and the first, so that it is seen where the collection starts. */
const SEAM = 7

/** What stands there, in centimetres. @typedef {{ thick: number, tall: number }} Thing */

/**
 * @param {Thing[]} things in their order @param {number} [least] how long it is at the least before it goes round: what is missing is left empty, after the last
 */
export function lineUp(things, least = 0) {
  const n = things.length
  /** Where the middle of each one's foot is. */
  const feet = new Float64Array(n)
  let end = 0
  for (let i = 0; i < n; i++) {
    feet[i] = end + (CHINK + things[i].thick) / 2
    end += things[i].thick + CHINK
  }
  const long = Math.max(least, end + SEAM)
  const footOf = (/** @type {number} */ slot) => Math.floor(slot / n) * long + feet[albumAt(slot, n)]
  const at = (/** @type {number} */ slot) => {
    if (!n) return 0
    const i = Math.floor(slot)
    const from = footOf(i)
    return slot === i ? from : from + (footOf(i + 1) - from) * (slot - i)
  }
  return {
    /** How much the things take, without what is left empty. */
    full: end,
    long,
    /** Where a place is, in centimetres: also between two. */
    at,
    /** The place that is so far along. @param {number} x @returns {number} */
    slotAt(x) {
      if (!n) return 0
      const round = Math.floor((x - feet[0]) / long)
      const inside = x - round * long
      let [low, high] = [0, n - 1]
      while (low < high) {
        const middle = Math.ceil((low + high) / 2)
        if (feet[middle] <= inside) low = middle
        else high = middle - 1
      }
      const [from, to] = [feet[low], low === n - 1 ? feet[0] + long : feet[low + 1]]
      return round * n + low + (to > from ? Math.min(1, Math.max(0, (inside - from) / (to - from))) : 0)
    }
  }
}
/** @typedef {ReturnType<typeof lineUp>} Line */
