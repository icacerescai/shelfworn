// What the shelf can show: the discs, the comics, the books, or everything together. A medium with nothing in it is not
// offered, and everything together only when there are two or more to put together. Pure: node --test can check it.

/** @typedef {'music' | 'comics' | 'books' | 'all'} Medium */
/** @typedef {{ kind?: string, book?: boolean }} Kinded a volume, as the server says it */

/** The shelf a volume is on. @param {Kinded} volume @returns {'comics' | 'books'} */
export const shelfOf = (volume) => (volume.kind === 'book' || (!volume.kind && volume.book) ? 'books' : 'comics')

/** Those to choose from, in their order: everything first, when there is more than one thing. @param {number} discs how many there are @param {Kinded[]} volumes @returns {Medium[]} */
export function media(discs, volumes) {
  /** @type {Medium[]} */
  const there = []
  if (discs) there.push('music')
  for (const shelf of /** @type {const} */ (['comics', 'books'])) if (volumes.some((v) => shelfOf(v) === shelf)) there.push(shelf)
  if (there.length > 1) there.unshift('all')
  return there
}

/** The one asked for, or the first there is when that one has nothing. @param {string | null | undefined} wanted @param {Medium[]} there @returns {Medium} */
export const mediumFor = (wanted, there) => there.find((m) => m === wanted) ?? there.find((m) => m !== 'all') ?? 'music'

/**
 * What stands on the shelf of a medium.
 * @template D @template {{ volume: Kinded }} V @param {Medium} medium @param {D[]} discs @param {V[]} volumes @returns {(D | V)[]}
 */
export const inMedium = (medium, discs, volumes) =>
  medium === 'music' ? discs : medium === 'all' ? [...discs, ...volumes] : volumes.filter((v) => shelfOf(v.volume) === medium)
