// A local index of names. It contains only the fields supplied by the collection.

/** @typedef {'music' | 'comics' | 'books'} SearchMedium */
/** @typedef {{ id: string, medium: SearchMedium, names: string[] }} SearchEntry */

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
 * @template {SearchEntry} T
 * @param {ReturnType<typeof searchIndex<T>>} index
 * @param {string} query
 * @param {SearchMedium | 'all'} medium
 * @returns {T[]}
 */
export function search(index, query, medium = 'all') {
  const needle = searchText(query.trim())
  return index.filter(({ entry, names }) => (medium === 'all' || entry.medium === medium) && (!needle || names.some((name) => name.includes(needle)))).map(({ entry }) => entry)
}
