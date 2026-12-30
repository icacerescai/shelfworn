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
