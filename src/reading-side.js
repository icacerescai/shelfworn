// Which way what is read goes: what was chosen for its series, what the person wants for new ones, and what its file says.

export const SIDES = /** @type {const} */ (['auto', 'ltr', 'rtl'])
/** @typedef {typeof SIDES[number]} Side */
/** @param {unknown} kept @returns {Side} */
export const sideFrom = (kept) => SIDES.find((side) => side === kept) ?? 'auto'

/**
 * Right to left or not; null when nobody knows, and it is asked.
 * @param {{ series: string, rtl?: boolean | null }} volume @param {Map<string, boolean>} said what was chosen, by series @param {Side} side for those not chosen
 * @returns {boolean | null}
 */
export const wayOf = (volume, said, side) => said.get(volume.series) ?? (side === 'auto' ? volume.rtl ?? null : side === 'rtl')

/** The fewest fronts to compare with, how many are enough, and how much more like them one half has to be: one picture alone can be like anything. */
export const FRONTS = { least: 6, enough: 12, sure: 0.06 }
/** @param {ArrayLike<number>} a @param {ArrayLike<number>} b @returns {number} how alike two pictures are, from -1 to 1, whatever their light and their contrast */
function alike(a, b) {
  const n = a.length
  let [ma, mb] = [0, 0]
  for (let i = 0; i < n; i++) [ma, mb] = [ma + a[i] / n, mb + b[i] / n]
  let [ab, aa, bb] = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const [x, y] = [a[i] - ma, b[i] - mb]
    ab += x * y
    aa += x * x
    bb += y * y
  }
  return ab / (Math.sqrt(aa * bb) || 1)
}
/**
 * Which half of the whole jackets of a series is their front: the one that looks like the fronts its other volumes show alone.
 * @param {{ left: ArrayLike<number>, right: ArrayLike<number> }[]} jackets @param {ArrayLike<number>[]} fronts all of the same few pixels
 * @returns {boolean | null} whether it is the left one; null when it cannot be told
 */
export function frontIsLeft(jackets, fronts) {
  if (!jackets.length || fronts.length < FRONTS.least) return null
  let more = 0
  for (const { left, right } of jackets) for (const front of fronts) more += (alike(left, front) - alike(right, front)) / jackets.length / fronts.length
  return Math.abs(more) < FRONTS.sure ? null : more > 0
}

/**
 * The series that were begun and never chosen, with the way they were read while `side` was wanted: they are to stay so.
 * @param {{ id: string, series: string, rtl?: boolean | null }[]} volumes @param {{ has: (id: string) => boolean }} begun those with a place kept
 * @param {Map<string, boolean>} said @param {Side} side
 * @returns {[string, boolean][]}
 */
export function begunWays(volumes, begun, said, side) {
  /** @type {Map<string, boolean>} */
  const ways = new Map()
  for (const volume of volumes) {
    const way = begun.has(volume.id) && !said.has(volume.series) ? wayOf(volume, said, side) : null
    if (way !== null && !ways.has(volume.series)) ways.set(volume.series, way)
  }
  return [...ways]
}
