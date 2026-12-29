// What is seen together when a book is open, and what is printed on each side of a sheet. Pure: node --test checks it.

/** The volume, as the three parts of the app pass it on. @typedef {{ id: string, series: string, number: number | string | null, title: string, pages: number, rtl: boolean, at: number, kind?: import('../volume/metrics.js').Kind, hard?: boolean }} Volume */
/** From so many single pages on, a volume is big. */
const BIG = 400
/** Which set of sounds is a volume's (takes.js): a big one's pages are soft, and any other comic or manga, or one of unknown size, is small and crisp. A book of text is big. @param {{ pages?: number | null, text?: boolean }} volume @returns {keyof typeof import('./takes.js').TAKES} */
export const soundOf = ({ pages, text }) => (text || Number(pages) >= BIG ? 'soft' : 'crisp')

/**
 * The pages seen at once, from 0. `before` is on the side already read and is read first; `after`, on the side still to
 * read. The same page in both is a drawing over the two. One page at a time is always `after`.
 * @typedef {{ before: number | null, after: number | null }} Opening
 */

/**
 * @param {number} pages
 * @param {{ two?: boolean, wide?: ReadonlySet<number>, from?: number }} [how]
 *   `wide`: the pages known to be drawings over two; `from`: a page that has to begin an opening, so that finding out
 *   about a wide one farther back does not move what is being read
 * @returns {Opening[]}
 */
export function openingsOf(pages, { two = false, wide = new Set(), from = 0 } = {}) {
  if (!two) return Array.from({ length: pages }, (_, n) => ({ before: null, after: n }))
  /** @type {Opening[]} */
  const all = []
  for (let n = 0; n < pages;) {
    if (wide.has(n)) all.push({ before: n, after: n++ })
    else if (n === 0) all.push({ before: null, after: n++ }) // the cover, alone
    else if (n + 1 < pages && !wide.has(n + 1) && n + 1 !== from) all.push({ before: n++, after: n++ })
    else all.push({ before: n++, after: null })
  }
  return all
}

export const firstOf = (/** @type {Opening} */ o) => /** @type {number} */ (o.before ?? o.after)
export const lastOf = (/** @type {Opening} */ o) => /** @type {number} */ (o.after ?? o.before)

/** Which opening has a page. @param {Opening[]} all @param {number} page */
export function openingWith(all, page) {
  const i = all.findIndex((o) => lastOf(o) >= page)
  return i < 0 ? all.length - 1 : i
}

/** The page to be kept as the place: the first one seen, or the last of all once it has been seen. @param {Opening[]} all @param {number} i @param {number} pages */
export const placeOf = (all, i, pages) => (lastOf(all[i]) === pages - 1 ? pages - 1 : firstOf(all[i]))

/** Where a volume opens: where it was left, and one that was finished, at its first page. @param {Pick<Volume, 'at' | 'pages'>} volume */
export const startOf = ({ at, pages }) => (Number.isInteger(at) && at > 0 && at < pages - 1 ? at : 0)

/** The two sides of the sheet between an opening and the next one. @param {Opening[]} all @param {number} i from -1, the one under the first opening @returns {{ front: number | null, back: number | null }} */
export const sidesOf = (all, i) => ({ front: all[i]?.after ?? null, back: all[i + 1]?.before ?? null })

/** The pages to have ready, the most wanted first: those seen, the next ones, and the one before. @param {Opening[]} all @param {number} i @param {number} way 1 or -1, where the reader is going */
export function wanted(all, i, way) {
  const order = way >= 0 ? [0, 1, 2, -1] : [0, -1, -2, 1]
  return [...new Set(order.flatMap((d) => (all[i + d] ? [all[i + d].before, all[i + d].after] : [])).filter((n) => n !== null))]
}
