// The folders of the collection as one list: each says whether music, comics and books are looked for in it. The library and the
// comics keep a list each, as they always did; this joins them for the screen, and says what of them changes. Pure: node --test can check it.

/** @typedef {'music' | 'comics' | 'books'} What */
/** @typedef {{ path: string } & Record<What, boolean>} Place */
/** What is kept: `only`, the folders of the comics that were given to one kind alone. @typedef {{ music: string[], comics: string[], only?: Record<string, 'comic' | 'book'> }} Kept */

const ALL = /** @type {const} */ ({ music: true, comics: true, books: true })
const key = (/** @type {string} */ path) => path.toLowerCase()
const has = (/** @type {string[]} */ paths, /** @type {string} */ path) => paths.some((p) => key(p) === key(path))

/** @param {Kept} kept @returns {Place[]} */
export function placesOf({ music, comics, only = {} }) {
  const given = new Map(Object.entries(only).map(([path, kind]) => [key(path), kind]))
  const volumes = [...comics, ...Object.keys(only).filter((path) => !has(comics, path))]
  return [...music, ...volumes.filter((path) => !has(music, path))].map((path) => {
    const read = has(volumes, path), kind = given.get(key(path))
    return { path, music: has(music, path), comics: read && kind !== 'book', books: read && kind !== 'comic' }
  })
}

/** One more folder, or more to look for in one that is there. @param {Place[]} places @param {string} path @param {Partial<Record<What, boolean>>} [what] @returns {Place[]} */
export function withPlace(places, path, what = ALL) {
  const more = { music: Boolean(what.music), comics: Boolean(what.comics), books: Boolean(what.books) }
  if (!has(places.map((p) => p.path), path)) return [...places, { path, ...more }]
  return places.map((p) => (key(p.path) === key(path) ? { path: p.path, music: p.music || more.music, comics: p.comics || more.comics, books: p.books || more.books } : p))
}

/**
 * What to ask of the library and of the comics for the folders to be these; nothing of the one that stays as it is, so neither is read
 * again for the other. What was kept stays in its order.
 * @param {Kept} was @param {Place[]} places @returns {{ music?: string[], comics?: { folders: string[], only: Record<string, 'comic' | 'book'> } }}
 */
export function changesOf(was, places) {
  const inOrder = (/** @type {string[]} */ before, /** @type {string[]} */ now) => [...before.filter((path) => has(now, path)), ...now.filter((path) => !has(before, path))]
  const same = (/** @type {string[]} */ a, /** @type {string[]} */ b) => a.length === b.length && a.every((path, i) => path === b[i])
  const music = inOrder(was.music, places.filter((p) => p.music).map((p) => p.path))
  const read = places.filter((p) => p.comics || p.books)
  const before = [...was.comics, ...Object.keys(was.only ?? {}).filter((path) => !has(was.comics, path))]
  const folders = inOrder(before, read.map((p) => p.path))
  const only = Object.fromEntries(read.filter((p) => p.comics !== p.books).map((p) => [p.path, /** @type {'comic' | 'book'} */ (p.books ? 'book' : 'comic')]))
  const said = (/** @type {Record<string, string>} */ o) => JSON.stringify(Object.entries(o).map(([path, kind]) => [key(path), kind]).sort())
  return {
    ...(same(music, was.music) ? {} : { music }),
    ...(same(folders, before) && said(only) === said(was.only ?? {}) ? {} : { comics: { folders, only } })
  }
}
