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
const SIDE = 0.75
const RIGHT = 0.5
const TOP = 0.55
const GAP = 0.4 // between the columns of two discs

/**
 * @typedef {{ x: number, y: number, width: number, height: number }} Row
 * @typedef {{ rows: Row[], size: number, heads: Row[], high: number }} Layout `size` is the height of the letters' box; `heads`: where each disc's name goes, when there is more than one disc; `high`: all of it, which is more than the lid when it slides
 */

/**
 * How the lines are spread. For a mouse they are close, as printed. For a finger, on a telephone where a centimetre of the
 * lid is some 20 pixels, they take the height there is, up to 32 pixels each. What does not go in like that slides: `rollLayout`.
 * @typedef {{ top: number, one: number, more: number, most: number, roll: number }} Spread `one`, `more`: the height of a line at most, alone or in columns; `most`: the songs that go in at once; `roll`: the letters of those that do not
 */
const PRINTED = { top: TOP, one: 0.88, more: 0.76, most: 16, roll: 0.52 }
const TOUCHED = { top: 0.3, one: 1.6, more: 1.6, most: 11, roll: 0.62 }

const HEAD = 0.85 // the height of a disc's name over its columns

/** Whether `discs` really divides `count` tracks among several CDs. @param {number} count @param {number[]} discs */
const isSplit = (count, discs) => discs.length > 1 && discs.every((n) => n > 0) && discs.reduce((a, b) => a + b, 0) === count

/** Each track's number on its own CD, from 1: one count for a case with one disc. @param {number} count @param {number[]} [discs] */
export const numbersOn = (count, discs = [count]) => (isSplit(count, discs) ? discs.flatMap((n) => Array.from({ length: n }, (_, i) => i + 1)) : Array.from({ length: count }, (_, i) => i + 1))

/** The discs that go side by side, each with its own column. */
const MOST_COLUMNS = 4
/** Whether there are too many songs for the lid: the list slides. @param {number} count @param {number[]} [discs] @param {boolean} [touch] for a finger */
export const isLong = (count, discs = [count], touch = false) => count > (touch ? TOUCHED : PRINTED).most || (isSplit(count, discs) && discs.length > MOST_COLUMNS)

/**
 * Where the lines of a list that all go in at once go. A case with two discs gives each its own columns under its own name, one line for each track
 * in the disc's order, so a track's place in the list is its place in the album.
 * @param {number} count @param {number[]} [discs] how many tracks each disc has, when there are several @param {boolean} [touch] for a finger
 * @returns {Layout}
 */
export function listLayout(count, discs = [count], touch = false) {
  const spread = touch ? TOUCHED : PRINTED
  if (isSplit(count, discs)) return layoutOfDiscs(discs, spread)
  const pitch = Math.min(spread.one, (PRINT.height - 2 * spread.top) / count)
  const top = (PRINT.height - pitch * count) / 2
  const rows = Array.from({ length: count }, (_, i) => ({ x: SIDE, y: top + i * pitch, width: PRINT.width - SIDE - RIGHT, height: pitch }))
  return { rows, size: Math.min(0.52, pitch * 0.8), heads: [], high: PRINT.height }
}

/** @param {number[]} discs @param {Spread} spread @returns {Layout} */
function layoutOfDiscs(discs, spread) {
  const most = Math.max(...discs)
  const pitch = Math.min(spread.more, (PRINT.height - 2 * spread.top - HEAD) / most)
  const width = (PRINT.width - SIDE - RIGHT - GAP * (discs.length - 1)) / discs.length
  const top = (PRINT.height - HEAD - pitch * most) / 2
  /** @type {Row[]} */
  const rows = []
  /** @type {Row[]} */
  const heads = []
  discs.forEach((n, d) => {
    const x = SIDE + d * (width + GAP)
    heads.push({ x, y: top, width, height: HEAD })
    for (let j = 0; j < n; j++) rows.push({ x, y: top + HEAD + j * pitch, width, height: pitch })
  })
  return { rows, size: Math.min(0.42, pitch * 0.8), heads, high: PRINT.height }
}

/** Of a list that slides, in centimetres: its left, what is kept at its right for the mark of where one is, and over its first line and under its last. */
export const ROLL = { left: 0.6, right: 0.75, end: 0.35 }
/** The height of a song's first line and of each one after it, for letters of a size. @param {number} size */
export const rollLines = (size) => ({ first: size * 1.42, more: size * 1.08 })
/** The size of the letters of a list that slides. @param {boolean} touch */
export const rollSize = (touch) => (touch ? TOUCHED : PRINTED).roll

/**
 * Where the songs of a list that slides go: one under the other, each with as many lines as its whole title takes, and each disc
 * after the one before, under its name.
 * @param {number[]} lines how many lines each title takes @param {number[]} discs @param {boolean} touch @returns {Layout}
 */
export function rollLayout(lines, discs, touch) {
  const size = rollSize(touch)
  const { first, more } = rollLines(size)
  const across = { x: ROLL.left, width: PRINT.width - ROLL.left - ROLL.right }
  const firsts = isSplit(lines.length, discs) ? discs.map((_, d) => discs.slice(0, d).reduce((a, b) => a + b, 0)) : []
  /** @type {Row[]} */
  const heads = []
  let y = ROLL.end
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
  const high = Math.max(PRINT.height, y + ROLL.end)
  // One that goes in after all is in the middle, as the short ones are.
  const spare = (high - y - ROLL.end) / 2
  for (const row of [...rows, ...heads]) row.y += spare
  return { rows, size, heads, high }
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
