// A local index of names. It contains only the fields supplied by the collection.

/** @typedef {'music' | 'comics' | 'books'} SearchMedium */
/** `song`: it is one of a disc's, and comes after all the discs and volumes; its first name is its own title. @typedef {{ id: string, medium: SearchMedium, names: string[], song?: boolean }} SearchEntry */

/**
 * A substring can start anywhere, including before an article. Either width and either kana are the same, but the marks of a
 * kana stay: カラス is a crow and ガラス is glass.
 * @param {string} text
 */
export const searchText = (text) => text.normalize('NFKD').toLowerCase().replace(/[^\P{M}\u3099\u309a]/gu, '').replace(/ς/g, 'σ').replace(/ß/g, 'ss')
  .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))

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
 * buried under its own, and of each what begins with it, then what holds it as typed, then what has each of its words in one
 * name or another, in any order. A song needs one of the words in its own title: its artist or its record alone would bring
 * every song of theirs. Within that, as the index has them.
 * @template {SearchEntry} T
 * @param {ReturnType<typeof searchIndex<T>>} index
 * @param {string} query
 * @param {SearchMedium | 'all'} medium
 * @returns {T[]}
 */
export function search(index, query, medium = 'all') {
  const needle = searchText(query.trim())
  const words = needle.split(/\s+/)
  /** Of the discs and volumes, and then of the songs: what begins with it, what holds it, what has its words. @type {T[][]} */
  const found = [[], [], [], [], [], []]
  for (const { entry, names } of index) {
    if (medium !== 'all' && entry.medium !== medium) continue
    // Of a song, what begins or holds is asked of its title alone.
    const own = entry.song ? names.slice(0, 1) : names
    const how = own.some((name) => name.startsWith(needle)) ? 0
      : own.some((name) => name.includes(needle)) ? 1
        : words.every((word) => names.some((name) => name.includes(word))) && (!entry.song || words.some((word) => names[0].includes(word))) ? 2
          : -1
    if (how >= 0) found[how + (entry.song ? 3 : 0)].push(entry)
  }
  return found.flat()
}
