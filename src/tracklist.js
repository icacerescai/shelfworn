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
 * @typedef {{ rows: Row[], size: number, first: number, more: number, heads: Row[], high: number }} Layout `size` is the height of the letters' box; `first`, `more`: that of a song's first line and of each one after it; `heads`: where each disc's name goes, when there is more than one disc; `high`: all of it, which is more than the lid when it slides
 */

/** The letters' size, and how high a song's line is at most when there is room: on a telephone as much as a finger likes. In centimetres. */
const PRINTED = { size: 0.52, one: 0.88 }
const TOUCHED = { size: 0.62, one: 1.6 }

const HEAD = 0.85 // the height of a disc's name over its songs

/** Whether `discs` really divides `count` tracks among several CDs. @param {number} count @param {number[]} discs */
const isSplit = (count, discs) => discs.length > 1 && discs.every((n) => n > 0) && discs.reduce((a, b) => a + b, 0) === count

/** Each track's number on its own CD, from 1: one count for a case with one disc. @param {number} count @param {number[]} [discs] */
export const numbersOn = (count, discs = [count]) => (isSplit(count, discs) ? discs.flatMap((n) => Array.from({ length: n }, (_, i) => i + 1)) : Array.from({ length: count }, (_, i) => i + 1))

/** In centimetres: the left of the list, what is kept at its right for the mark of where one is, and over its first line and under its last. */
export const ROLL = { left: 0.6, right: 0.75, end: 0.35 }
/** And over and under one that goes in whole. */
const EDGE = 0.14
/** The height of a song's first line and of each one after it, for letters of a size. @param {number} size */
const linesOf = (size) => ({ first: size * 1.42, more: size * 1.08 })

/**
 * Where the songs go, on any screen: one under the other, in letters of one good size, each with as many lines as its whole title
 * takes, and each disc after the one before, under its name. What goes in is spread over the lid; what does not, slides.
 * @param {number[]} lines how many lines each title takes @param {number[]} [discs] how many songs each disc has @param {boolean} [touch] for a finger
 * @returns {Layout}
 */
export function listLayout(lines, discs = [lines.length], touch = false) {
  const { size, one } = touch ? TOUCHED : PRINTED
  const { first, more } = linesOf(size)
  const across = { x: ROLL.left, width: PRINT.width - ROLL.left - ROLL.right }
  const firsts = isSplit(lines.length, discs) ? discs.map((_, d) => discs.slice(0, d).reduce((a, b) => a + b, 0)) : []
  const tall = lines.reduce((all, n) => all + first + (n - 1) * more, 0) + (firsts.length ? firsts.length * HEAD + (firsts.length - 1) * HEAD * 0.4 : 0)
  const goesIn = tall <= PRINT.height - 2 * EDGE
  const airy = goesIn ? Math.min(one - first, (PRINT.height - 2 * EDGE - tall) / Math.max(1, lines.length)) : 0
  const high = goesIn ? PRINT.height : tall + 2 * ROLL.end
  /** @type {Row[]} */
  const heads = []
  let y = goesIn ? (high - tall - airy * lines.length) / 2 : ROLL.end
  const rows = lines.map((n, i) => {
    if (firsts.includes(i)) {
      if (i) y += HEAD * 0.4
      heads.push({ ...across, y, height: HEAD })
      y += HEAD
    }
    const row = { ...across, y, height: first + airy + (n - 1) * more }
    y += row.height
    return row
  })
  return { rows, size, first: first + airy, more, heads, high }
}

/**
 * A title in as many lines as it takes: broken between words, and a word that is longer than a line, or a language that writes
 * without spaces, wherever it has to be. @param {string} title @param {(text: string) => boolean} fits @returns {string[]}
 */
export function broken(title, fits) {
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
/** The longest side a picture may have on any card, and the most pixels of a list: on a telephone they are its memory. */
const LONGEST = 4096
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
 * The line at a point, or -1. Only as far as its words go: the bare plastic is still the lid.
 * @param {Layout} layout @param {number[]} lengths how far each line's words reach @param {{ x: number, y: number } | null} at
 */
export function rowAt({ rows }, lengths, at) {
  if (!at) return -1
  return rows.findIndex((r, i) => at.x > r.x - 0.3 && at.x < r.x + Math.min(r.width, lengths[i]) + 0.3 && at.y >= r.y && at.y < r.y + r.height)
}

/**
 * Touch hit-test for the track list: accepts the full column width (not just where short text ends)
 * and snaps slight vertical misses inside the column to the nearest row within 0.65 row heights.
 * @param {Layout} layout @param {{ x: number, y: number } | null} at
 */
export function rowAtTouch({ rows }, at) {
  if (!at || !rows.length) return -1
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
