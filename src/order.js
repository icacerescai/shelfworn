// The orders the collection can be in, and the groups each one makes. Pure: node --test can check it.

/** A volume says its author and its year in `volume`. @typedef {{ id: string, title: string, artist: string, year: number | null, volume?: { author?: string, year?: number | null } }} Named */

// Any language puts Latin letters the same. The Japanese one puts the kanji by how they are most often read, and not by how they are drawn.
const { compare } = new Intl.Collator('ja', { sensitivity: 'base', numeric: true, ignorePunctuation: true })
const ARTICLE = /^(?:(?:the|an?|el|l[ao]s?|un[ao]?s?|les?)\s+|l['’])(?=\S)/i
const LIGATURES = /** @type {Record<string, string>} */ ({
  ø: 'o', Ø: 'O', æ: 'ae', Æ: 'Ae', œ: 'oe', Œ: 'Oe',
  ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ß: 'ss', ẞ: 'SS', þ: 'th', Þ: 'Th', ı: 'i'
})

/** A name as it is looked for: without accents, ligatures, what comes before its first letter, nor the article. @param {string} name */
export function sought(name) {
  const plain = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[øØæÆœŒłŁđĐßẞþÞı]/g, (c) => LIGATURES[c]).trim()
  const start = plain.replace(/^[^\p{L}\p{N}]+/u, '') || plain
  return start.replace(ARTICLE, '')
}

const PART = /\b(part[es]?|partie|teil|vol(?:ume|umen)?|tom[eo]|book|libro|livre|chapter|capitulo|act[eo]?|season|temporada|episod[eio]+)([\s.:#-]+)(?=[ivx])(x{0,3})(ix|iv|v?i{0,3})(?![\p{L}\p{N}])/giu
const ROMAN = /** @type {Record<string, number>} */ ({ i: 1, v: 5, x: 10 })
/** First, middle and last, of a work in two or three volumes. */
const THIRDS = /(?<=[\s（(])([上中下])巻?[)）]?$|([前中後])[編篇][)）]?$/
/** A name as it is put in order: `Part IX` is the ninth, and 上, 中, 下 the first three. Only after such a word, and there, are those letters a number. @param {string} name */
const inOrder = (name) => sought(name).replace(THIRDS, (_, one, half) => String(one ? '上中下'.indexOf(one) : '前中後'.indexOf(half))).replace(PART, (_, word, gap, tens, ones) =>
  `${word}${gap}${[...`${tens}${ones}`.toLowerCase()].reduce((sum, c, i, all) => sum + (ROMAN[c] < (ROMAN[all[i + 1]] ?? 0) ? -1 : 1) * ROMAN[c], 0)}`)

const byArtist = (/** @type {Named} */ a, /** @type {Named} */ b) => compare(inOrder(a.artist), inOrder(b.artist))
const byTitle = (/** @type {Named} */ a, /** @type {Named} */ b) => compare(inOrder(a.title), inOrder(b.title))
const yearOf = (/** @type {Named} */ a) => (a.volume ? a.volume.year ?? null : a.year)
const byYear = (/** @type {Named} */ a, /** @type {Named} */ b) => (yearOf(a) ?? Infinity) === (yearOf(b) ?? Infinity) ? 0 : (yearOf(a) ?? Infinity) - (yearOf(b) ?? Infinity)
// An artist's discs go by year. A series goes by its numbers, whatever years its volumes say.
const byRelease = (/** @type {Named} */ a, /** @type {Named} */ b) => (a.volume && b.volume ? 0 : byYear(a, b))
const authorOf = (/** @type {Named} */ a) => a.volume?.author ?? ''
// Those that say no author go after all who do.
const byAuthor = (/** @type {Named} */ a, /** @type {Named} */ b) => Number(!authorOf(a)) - Number(!authorOf(b)) || compare(sought(authorOf(a)), sought(authorOf(b)))
// Two discs alike in everything keep always the same order.
const byId = (/** @type {Named} */ a, /** @type {Named} */ b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// A volume's series stands where a disc's artist does. `recent`, `most`: what was never used follows, in the first order.
const RULES = {
  artist: [byArtist, byRelease, byTitle, byId],
  album: [byTitle, byArtist, byYear, byId],
  year: [byYear, byArtist, byTitle, byId],
  author: [byAuthor, byArtist, byRelease, byTitle, byId],
  recent: [byArtist, byRelease, byTitle, byId],
  most: [byArtist, byRelease, byTitle, byId]
}
/** @typedef {keyof typeof RULES} Order */
/** Those that go by what the person uses: they change with it, and have no groups. @param {Order} by */
export const byUse = (by) => by === 'recent' || by === 'most'
/** The orders of the music, and of everything together; and those of the comics. @type {readonly Order[]} */
export const ORDERS = ['artist', 'album', 'year', 'recent', 'most']
/** @type {readonly Order[]} */
export const COMIC_ORDERS = ['artist', 'author', 'year', 'recent', 'most']
/** @type {readonly Order[]} */
export const BOOK_ORDERS = ['author', 'album', 'year', 'recent', 'most']
/** @typedef {import('./media.js').Medium} Medium */
/** @param {Medium} medium */
export const ordersFor = (medium) => (medium === 'comics' ? COMIC_ORDERS : medium === 'books' ? BOOK_ORDERS : ORDERS)
/** @param {string | null} name @param {readonly Order[]} [orders] @returns {Order} */
export const orderFor = (name, orders = ORDERS) => orders.find((o) => o === name) ?? orders[0]

/** What each medium calls an order, as a key of words.js. @type {Record<Medium, Partial<Record<Order, string>>>} */
const SAYS = {
  music: { artist: 'artist', album: 'album', year: 'year', recent: 'order_played', most: 'order_most_played' },
  comics: { artist: 'order_series', author: 'order_author', year: 'year', recent: 'order_read', most: 'order_most_read' },
  books: { author: 'order_author', album: 'order_title', year: 'year', recent: 'order_read', most: 'order_most_read' },
  all: { artist: 'order_author', album: 'order_title', year: 'year', recent: 'order_used', most: 'order_most_used' }
}
/** @param {Order} by @param {Medium} medium */
export const orderSays = (by, medium) => SAYS[medium][by] ?? by

/**
 * @template {Named} T @param {T[]} albums @param {Order} by @param {(id: string, by: Order) => number} [used] what each is worth in an order by use, 0 for never used
 * @returns {T[]}
 */
export const ordered = (albums, by, used = () => 0) =>
  [...albums].sort((a, b) => {
    const use = byUse(by) ? used(b.id, by) - used(a.id, by) : 0
    if (use) return use
    for (const rule of RULES[by]) {
      const d = rule(a, b)
      if (d) return d
    }
    return 0
  })

/** Where each row of the kana begins, and what it is called. */
const [FROM, ROWS] = ['ぁかさたなはまゃらゎ', 'あかさたなはまやらわ']
const letter = (/** @type {string} */ name) => {
  const first = sought(name.normalize('NFKC')).charAt(0).toUpperCase()
  if (/[A-Z]/.test(first)) return first
  if (/\p{Script=Han}/u.test(first)) return '漢'
  const kana = first.replace(/[ァ-ヶ]/, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
  if (!/[ぁ-ん]/.test(kana)) return '#'
  return ROWS[[...FROM].findLastIndex((from) => from <= kana)]
}

/**
 * What the first disc of each group says, by its place in the row; null for the others. A letter, or
 * a year, or its decade when there are many years. By use there are none.
 * @param {Named[]} row in that order @param {Order} by
 * @returns {({ letter: string } | { year: number | null, decade: boolean } | null)[]}
 */
export function groups(row, by) {
  if (byUse(by)) return row.map(() => null)
  const decade = new Set(row.map(yearOf)).size > 12
  const says = row.map((a) => {
    if (by !== 'year') return { letter: letter(by === 'artist' ? a.artist : by === 'author' ? authorOf(a) : a.title) }
    const year = yearOf(a)
    return { year: year && decade ? Math.floor(year / 10) * 10 : year, decade }
  })
  const keys = says.map((s) => JSON.stringify(s))
  // The row goes round: before the first one comes the last.
  return says.map((s, i) => (keys[i] !== keys.at(i - 1) || (i === 0 && new Set(keys).size === 1) ? s : null))
}

/**
 * Picks at most one visible slot per group-start disc when a tiny or single-album collection wraps on screen.
 * @template {{ slot: number }} T
 * @param {T[]} nearest slots ordered closest-to-focus first
 * @param {readonly unknown[]} groupAt output of `groups()`
 * @param {(item: T, index: number) => boolean} place returns whether the guide fit on screen
 */
export function placeOncePerGroup(nearest, groupAt, place) {
  /** @type {Set<number>} */
  const shown = new Set()
  const length = groupAt.length
  if (!length) return
  for (const item of nearest) {
    const index = ((item.slot % length) + length) % length
    if (!groupAt[index] || shown.has(index)) continue
    if (place(item, index)) shown.add(index)
  }
}
