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
const GAP = 0.4 // between columns

/**
 * @typedef {{ x: number, y: number, width: number, height: number }} Row
 * @typedef {{ rows: Row[], size: number, heads: Row[] }} Layout `size` is the height of the letters' box; `heads`: where each disc's name goes, when there is more than one disc
 */

const HEAD = 0.85 // the height of a disc's name over its columns

/** Whether `discs` really divides `count` tracks among several CDs. @param {number} count @param {number[]} discs */
const isSplit = (count, discs) => discs.length > 1 && discs.every((n) => n > 0) && discs.reduce((a, b) => a + b, 0) === count

/** Each track's number on its own CD, from 1: one count for a case with one disc. @param {number} count @param {number[]} [discs] */
export const numbersOn = (count, discs = [count]) => (isSplit(count, discs) ? discs.flatMap((n) => Array.from({ length: n }, (_, i) => i + 1)) : Array.from({ length: count }, (_, i) => i + 1))

/**
 * Where the lines of a list go. A case with two discs gives each its own columns under its own name, one line for each track
 * in the disc's order, so a track's place in the list is its place in the album.
 * @param {number} count @param {number[]} [discs] how many tracks each disc has, when there are several
 * @returns {Layout}
 */
export function listLayout(count, discs = [count]) {
  if (isSplit(count, discs)) return layoutOfDiscs(discs)
  const columns = count <= 16 ? 1 : Math.max(2, Math.ceil(count / 24))
  const lines = Math.ceil(count / columns)
  // A single column has the lid to itself, and takes it.
  const [pitchMost, sizeMost] = columns > 1 ? [0.76, 0.42] : [0.88, 0.52]
  const pitch = Math.min(pitchMost, (PRINT.height - 2 * TOP) / lines)
  const width = (PRINT.width - SIDE - RIGHT - GAP * (columns - 1)) / columns
  const top = (PRINT.height - pitch * lines) / 2
  const rows = Array.from({ length: count }, (_, i) => ({
    x: SIDE + Math.floor(i / lines) * (width + GAP),
    y: top + (i % lines) * pitch,
    width,
    height: pitch
  }))
  return { rows, size: Math.min(sizeMost, pitch * 0.8), heads: [] }
}

const MOST_SIDE_COLUMNS = 4
const MOST_FLOW_COLUMNS = 5

/** Packs disc headings and tracks into `columns` columns, keeping each heading with its first track. @param {number[]} discs @param {number} columns */
function packColumns(discs, columns) {
  const total = discs.reduce((sum, n) => sum + n + 1, 0)
  for (let limit = Math.ceil(total / columns); ; limit++) {
    let [col, row] = [0, 0]
    /** @type {{ kind: 'head' | 'track', col: number, row: number }[]} */
    const placed = []
    let ok = true
    for (const n of discs) {
      if (row + 2 > limit) {
        col++
        row = 0
      }
      if (col >= columns) { ok = false; break }
      placed.push({ kind: 'head', col, row: row++ })
      for (let j = 0; j < n; j++) {
        if (row >= limit) {
          col++
          row = 0
        }
        if (col >= columns) { ok = false; break }
        placed.push({ kind: 'track', col, row: row++ })
      }
      if (!ok) break
    }
    if (ok) return { lines: limit, placed }
  }
}

/** @param {number[]} discs @returns {Layout} */
function flowOfDiscs(discs) {
  const total = discs.reduce((sum, n) => sum + n + 1, 0)
  const columns = Math.max(2, Math.min(MOST_FLOW_COLUMNS, Math.ceil(total / 24)))
  const { lines, placed } = packColumns(discs, columns)
  const pitch = Math.min(0.76, (PRINT.height - 2 * TOP) / lines)
  const width = (PRINT.width - SIDE - RIGHT - GAP * (columns - 1)) / columns
  const top = (PRINT.height - pitch * lines) / 2
  /** @type {Row[]} */
  const rows = []
  /** @type {Row[]} */
  const heads = []
  for (const item of placed) {
    const rect = { x: SIDE + item.col * (width + GAP), y: top + item.row * pitch, width, height: pitch }
    ;(item.kind === 'head' ? heads : rows).push(rect)
  }
  return { rows, size: Math.min(0.42, pitch * 0.8), heads }
}

/** @param {number[]} discs @returns {Layout} */
function layoutOfDiscs(discs) {
  const each = discs.map((n) => (n <= 16 ? 1 : Math.max(2, Math.ceil(n / 24))))
  const columns = each.reduce((a, b) => a + b, 0)
  if (columns > MOST_SIDE_COLUMNS) return flowOfDiscs(discs)
  const lines = discs.map((n, d) => Math.ceil(n / each[d]))
  const most = Math.max(...lines)
  const pitch = Math.min(0.76, (PRINT.height - 2 * TOP - HEAD) / most)
  const width = (PRINT.width - SIDE - RIGHT - GAP * (columns - 1)) / columns
  const top = (PRINT.height - HEAD - pitch * most) / 2
  /** @type {Row[]} */
  const rows = []
  /** @type {Row[]} */
  const heads = []
  let column = 0
  discs.forEach((n, d) => {
    const x = (/** @type {number} */ c) => SIDE + c * (width + GAP)
    heads.push({ x: x(column), y: top, width: width * each[d] + GAP * (each[d] - 1), height: HEAD })
    for (let j = 0; j < n; j++) rows.push({ x: x(column + Math.floor(j / lines[d])), y: top + HEAD + (j % lines[d]) * pitch, width, height: pitch })
    column += each[d]
  })
  return { rows, size: Math.min(0.42, pitch * 0.8), heads }
}

/**
 * The line at a point, or -1. Only as far as its words go: the bare plastic is still the lid.
 * @param {Layout} layout @param {number[]} lengths how far each line's words reach @param {{ x: number, y: number } | null} at
 */
export function rowAt({ rows }, lengths, at) {
  if (!at) return -1
  return rows.findIndex((r, i) => at.x > r.x - 0.3 && at.x < r.x + Math.min(r.width, lengths[i]) + 0.3 && at.y >= r.y && at.y < r.y + r.height)
}
