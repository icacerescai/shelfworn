// Where each track's line goes on the inside of the lid. In centimetres from the print's top left
// corner, so drawing it and touching it read the same numbers.

/** The printable part of the lid's inner face. */
export const PRINT = { width: 12.46, height: 12.1 }
/**
 * In a tall window the open case lies on its side, the disc above the lid, and the list is printed to
 * be read that way: where a point of the lid falls on the list. The lid is almost square, so both share their middle.
 * @param {{ x: number, y: number }} at
 */
export const onItsSide = ({ x, y }) => ({ x: (PRINT.width - PRINT.height) / 2 + y, y: (PRINT.height + PRINT.width) / 2 - x })
/**
 * @typedef {{ x: number, y: number, width: number, height: number }} Row
 * @typedef {{ rows: Row[], size: number, first: number, more: number, heads: Row[], title: Row, artist: Row, high: number, times?: number[] }} Layout `times`: how wide each song's length is, at the right of its first line; `size` is the height of the letters' box; `first`, `more`: that of a song's first line and of each one after it; `heads`: where each disc's name goes, when there is more than one disc; `title`, `artist`: whose record it is, over the songs; `high`: all of it, which is more than the lid when it slides
 */

/**
 * The letters' size, how high a song's line is when the list slides, and how high it is at least and at most when all of it goes in: with
 * a mouse they may be closer for that, and a finger likes them apart. In centimetres.
 */
const PRINTED = { size: 0.52, line: 0.74, least: 0.63, most: 0.82 }
const TOUCHED = { size: 0.62, line: 0.88, least: 0.88, most: 1.3 }
/** Against the letters' size: the title's own, and the height of its lines and of every other line that is not a song's first. */
export const TITLE = 1.5
const MORE = 1.14
/** Over the title, between it and the artist, and between the artist and the songs. */
const OVER = { title: 0.62, artist: 0.06, songs: 0.42 }

const HEAD = 0.85 // the height of a disc's name over its songs

/** Whether `discs` really divides `count` tracks among several CDs. @param {number} count @param {number[]} discs */
const isSplit = (count, discs) => discs.length > 1 && discs.every((n) => n > 0) && discs.reduce((a, b) => a + b, 0) === count

/** Each track's number on its own CD, from 1: one count for a case with one disc. @param {number} count @param {number[]} [discs] */
export const numbersOn = (count, discs = [count]) => (isSplit(count, discs) ? discs.flatMap((n) => Array.from({ length: n }, (_, i) => i + 1)) : Array.from({ length: count }, (_, i) => i + 1))

/** In centimetres: what is kept free at the left of the list and at its right, and under its last line. */
export const ROLL = { left: 0.68, right: 0.6, end: 0.45 }

/**
 * Where everything goes, on any screen: the title and the artist, and the songs one under the other, in letters of one good size, each
 * with as many lines as its whole title takes, and each disc after the one before, under its name. What does not go in slides, and the
 * title with it.
 * @param {number[]} lines how many lines each song takes @param {number[]} [discs] how many songs each disc has @param {boolean} [touch] for a finger
 * @param {{ title: number, artist: number }} [over] how many lines those two take @returns {Layout}
 */
export function listLayout(lines, discs = [lines.length], touch = false, over = { title: 1, artist: 1 }) {
  const { size, line, least, most } = touch ? TOUCHED : PRINTED
  const more = size * MORE
  const across = { x: ROLL.left, width: PRINT.width - ROLL.left - ROLL.right }
  const title = { ...across, y: OVER.title, height: over.title * more * TITLE }
  const artist = { ...across, y: title.y + title.height + OVER.artist, height: over.artist * more }
  const from = artist.y + artist.height + OVER.songs
  const firsts = isSplit(lines.length, discs) ? discs.map((_, d) => discs.slice(0, d).reduce((a, b) => a + b, 0)) : []
  /** All but the songs' first lines. */
  const rest = from + ROLL.end + lines.reduce((all, n) => all + (n - 1) * more, 0) + (firsts.length ? firsts.length * HEAD + (firsts.length - 1) * HEAD * 0.4 : 0)
  const room = (PRINT.height - rest) / Math.max(1, lines.length)
  const first = room >= least ? Math.min(most, room) : line
  /** @type {Row[]} */
  const heads = []
  let y = from
  const rows = lines.map((n, i) => {
    if (firsts.includes(i)) {
      if (i) y += HEAD * 0.4
      heads.push({ ...across, y, height: HEAD })
      y += HEAD
    }
    const row = { ...across, y, height: first + (n - 1) * more }
    y += row.height
    return row
  })
  return { rows, size, first, more, heads, title, artist, high: room >= least ? PRINT.height : rest + first * lines.length }
}

/**
 * A title in as many lines as it takes: broken between words, and a word that is longer than a line, or a language that writes
 * without spaces, wherever it has to be. The lines come out even, so that no word is left alone under a full one.
 * @param {string} title @param {(text: string) => number} wide @param {number} room @returns {string[]}
 */
export function broken(title, wide, room) {
  const lines = filled(title, wide, room)
  if (lines.length < 2) return lines
  // The narrowest they can be without one more of them.
  let [lo, hi, even] = [room / lines.length / 2, room, lines]
  for (let n = 0; n < 8; n++) {
    const mid = (lo + hi) / 2
    const tried = filled(title, wide, mid)
    if (tried.length > lines.length || cuts(tried, title) > cuts(lines, title)) lo = mid
    else [hi, even] = [mid, tried]
  }
  return even
}
/** How many times a word goes on in the next line. @param {string[]} lines @param {string} title */
const cuts = (lines, title) => lines.join(' ').split(/\s+/).length - title.trim().split(/\s+/).length
/** Each line as full as it goes. @param {string} title @param {(text: string) => number} wide @param {number} room */
function filled(title, wide, room) {
  const fits = (/** @type {string} */ text) => wide(text) <= room
  const lines = ['']
  const last = () => lines[lines.length - 1]
  for (const word of title.trim().split(/\s+/)) {
    const whole = last() ? `${last()} ${word}` : word
    if (fits(whole)) {
      lines[lines.length - 1] = whole
      continue
    }
    if (fits(word)) {
      lines.push(word)
      continue
    }
    if (last()) lines[lines.length - 1] += ' '
    for (const letter of word) {
      if (last().trim() && !fits(last() + letter)) lines.push('')
      lines[lines.length - 1] += letter
    }
  }
  return lines.map((line) => line.trimEnd()).filter((line, i) => line || !i)
}

/**
 * How a list is painted: in strips one beside the other, for one that slides is longer than a picture may be. `n`: how many;
 * `tall`: how much of the list each has, and `pad`: how much more of it over and under, in centimetres; `width`, `height`: a strip's pixels.
 * @typedef {{ n: number, tall: number, pad: number, width: number, height: number }} Folds
 */
/** The longest side a picture may have on any card: a longer one is not drawn at all. */
export const LONGEST = 4096
/** The most pixels of a list: on a telephone they are its memory. */
const MOST = { touch: 6e6, other: 12e6 }
/** @param {number} high the list's height @param {number} wide pixels across the lid, if they go in @param {boolean} touch @returns {Folds} */
export function foldsOf(high, wide, touch) {
  if (high <= PRINT.height) return { n: 1, tall: PRINT.height, pad: 0, width: wide, height: Math.round((PRINT.height * wide) / PRINT.width) }
  const pad = 0.25
  for (let width = Math.min(wide, Math.floor(Math.sqrt((MOST[touch ? 'touch' : 'other'] * PRINT.width) / high))); ; width = Math.floor(width * 0.95)) {
    const cm = width / PRINT.width
    const n = Math.ceil(high / (LONGEST / cm - 2 * pad))
    if (n * width > LONGEST) continue
    const height = Math.min(LONGEST, Math.ceil((high / n + 2 * pad) * cm))
    return { n, tall: height / cm - 2 * pad, pad, width, height }
  }
}

/**
 * The line at a point, or -1. Only where its words are, or how long it is: the bare plastic is still the lid.
 * @param {Layout} layout @param {number[]} lengths how far each line's words reach @param {{ x: number, y: number } | null} at
 */
export function rowAt({ rows, times = [] }, lengths, at) {
  if (!at) return -1
  const isOn = (/** @type {number} */ from, /** @type {number} */ to) => at.x > from - 0.3 && at.x < to + 0.3
  return rows.findIndex((r, i) => (isOn(r.x, r.x + Math.min(r.width, lengths[i])) || (times[i] > 0 && isOn(r.x + r.width - times[i], r.x + r.width))) && at.y >= r.y && at.y < r.y + r.height)
}

/**
 * Touch hit-test for the track list: accepts the full column width (not just where short text ends)
 * and snaps slight vertical misses inside the column to the nearest row within 0.65 row heights.
 * @param {Layout} layout @param {{ x: number, y: number } | null} at
 */
export function rowAtTouch({ rows, artist }, at) {
  if (!at || !rows.length || at.y < artist.y + artist.height) return -1
  const padX = 0.4
  const exact = rows.findIndex((r) => at.x >= r.x - padX && at.x <= r.x + r.width + padX && at.y >= r.y && at.y < r.y + r.height)
  if (exact >= 0) return exact
  let best = -1
  let bestDist = Infinity
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (at.x < r.x - padX || at.x > r.x + r.width + padX) continue
    const dy = at.y < r.y ? r.y - at.y : at.y >= r.y + r.height ? at.y - (r.y + r.height) : 0
    if (dy <= r.height * 0.65 && dy < bestDist) {
      bestDist = dy
      best = i
    }
  }
  return best
}

/** Where the page of each CD begins, in centimetres of the list: the first with the title, the others with their name where the title would be. @param {Layout} layout */
export const pagesOf = ({ heads }) => heads.map((head, i) => (i ? head.y - OVER.title : 0))
/** How long the list is with room for the last CD to begin at the top, however few songs it has. @param {Layout} layout */
export const longOf = (layout) => Math.max(layout.high, (pagesOf(layout).at(-1) ?? 0) + PRINT.height)
/** Over the name of a CD whose page begins the list has nothing for so much, in centimetres: the last song of the one before reaches in there. */
export const CLEAR = 0.5
/** Whether a point of what the lid shows is in that empty part. @param {Layout} layout @param {number} page which CD it is open at @param {number} at how far down the list that begins @param {number} y from the top of the lid */
export const isClear = (layout, page, at, y) => page > 0 && y < CLEAR && Math.abs(at - pagesOf(layout)[page]) < 0.4
