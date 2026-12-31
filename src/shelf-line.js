// The things of a shelf one beside the other, in centimetres: each takes what it is thick, and the next one touches it. It goes
// round, as the rows do, and a shelf's next row goes on where the one above ends. Pure: node --test can check it.
import { albumAt } from './layouts.js'

/** Air between two that touch: the dark line that is seen between them. */
const CHINK = 0.12
/** Between the last one and the first, so that it is seen where the collection starts. */
const SEAM = 7
/** From how high up the one before has to come for one to lean on it, as a part of its own height. */
const HELD_BY = 0.85

/** What stands there. `lean`: how far it would lean on the one before it, in radians, if that one can hold it. @typedef {{ thick: number, tall: number, lean?: number }} Thing */

/**
 * @param {Thing[]} things in their order @param {number} [least] how long it is at the least before it goes round: what is missing is left empty, after the last
 */
export function lineUp(things, least = 0) {
  const n = things.length
  /** Where the middle of each one's foot is, and how far it leans. */
  const [feet, leans] = [new Float64Array(n), new Float64Array(n)]
  let end = 0
  for (let i = 0; i < n; i++) {
    const { thick, tall, lean = 0 } = things[i]
    const before = things[i - 1]
    const leans1 = lean > 0 && before !== undefined && !leans[i - 1] && before.tall >= tall * HELD_BY ? lean : 0
    leans[i] = leans1
    // Its head touches the one before, so its foot is as far from there as it leans.
    const foot = end + CHINK / 2 + tall * Math.sin(leans1)
    feet[i] = foot + (thick / 2) * Math.cos(leans1)
    end = foot + thick * Math.cos(leans1) + CHINK / 2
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
    },
    /** @param {number} slot */
    lean: (slot) => (n ? leans[albumAt(slot, n)] : 0)
  }
}
/** @typedef {ReturnType<typeof lineUp>} Line */
