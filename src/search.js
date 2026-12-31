// A local index of names. It contains only the fields supplied by the collection.

/** @typedef {'music' | 'comics' | 'books'} SearchMedium */
/** `song`: it is one of a disc's, and comes after all the discs and volumes. @typedef {{ id: string, medium: SearchMedium, names: string[], song?: boolean }} SearchEntry */

/** A substring can start anywhere, including before an article. @param {string} text */
export const searchText = (text) => text.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/ς/g, 'σ').replace(/ß/g, 'ss')

/**
 * Normalize once when the collection changes, rather than for every key pressed.
 * @template {SearchEntry} T
 * @param {readonly T[]} entries
 */
export function searchIndex(entries) {
  return entries.map((entry) => ({ entry, names: entry.names.map(searchText) }))
}

/**
 * Those that hold what was typed, in the order to be read: every disc and volume before the first song, so that none is
 * buried under its own, and of each what begins with it before what only holds it. Within that, as the index has them.
 * @template {SearchEntry} T
 * @param {ReturnType<typeof searchIndex<T>>} index
 * @param {string} query
 * @param {SearchMedium | 'all'} medium
 * @returns {T[]}
 */
export function search(index, query, medium = 'all') {
  const needle = searchText(query.trim())
  /** @type {T[][]} */
  const [begin, hold, songsBegin, songsHold] = [[], [], [], []]
  for (const { entry, names } of index) {
    if (medium !== 'all' && entry.medium !== medium) continue
    if (names.some((name) => name.startsWith(needle))) (entry.song ? songsBegin : begin).push(entry)
    else if (names.some((name) => name.includes(needle))) (entry.song ? songsHold : hold).push(entry)
  }
  return [...begin, ...hold, ...songsBegin, ...songsHold]
}
