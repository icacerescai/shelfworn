// The cover of a book whose file has none: cloth or paper of a colour of its own, in one of a few sober designs, with its
// title and who wrote it. They come from its title, so the same book always gets the same one.
import { seeded } from './art.js'

/** A book's usual proportion. */
const [WIDE, TALL] = [640, 960]
const SERIF = 'Georgia, "Noto Serif", "Times New Roman", "Yu Mincho", "Yu Gothic UI", serif'
const [PALE, GILT, INK] = ['rgb(244 236 216)', 'rgb(232 214 170)', 'rgb(38 28 22)']
/** What is under the letters, the letters, and what rules and ornaments are drawn with. */
const COLOURS = [
  ...[[353, 45, 25], [217, 44, 24], [152, 34, 21], [27, 50, 25], [268, 26, 27], [188, 44, 21], [12, 55, 33], [222, 12, 17], [322, 30, 25], [66, 30, 23]].map(([h, s, l]) => [`hsl(${h} ${s}% ${l}%)`, PALE, GILT]),
  ['hsl(40 40% 83%)', INK, 'hsl(8 55% 38%)'], ['hsl(43 64% 54%)', INK, INK], ['hsl(96 17% 66%)', INK, 'hsl(110 30% 22%)'],
  ['hsl(10 42% 70%)', INK, 'hsl(350 40% 28%)'], ['hsl(203 30% 71%)', INK, 'hsl(215 45% 26%)'], ['hsl(18 66% 46%)', PALE, PALE]
]
export const DESIGNS = /** @type {const} */ (['frame', 'label', 'ruled', 'split'])

/** Which design and colours a book gets. @param {string} title @param {string} [author] */
export function lookOf(title, author = '') {
  const random = seeded(`book ${title}\n${author}`)
  return { design: DESIGNS[Math.floor(random() * DESIGNS.length)], colours: COLOURS[Math.floor(random() * COLOURS.length)], random }
}

/** What no line begins with in Japanese, and what none ends in. */
const NEVER_FIRST = /[、。，．・：；？！?!,.:;ー～〜…」』）】〉》)\]ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ々]/
const NEVER_LAST = /[「『（【〈《([]/

/**
 * Words in lines no wider than the room. A word that is wider by itself is cut.
 * @param {string} text @param {(line: string) => number} width @param {number} room
 */
export function wrapped(text, width, room) {
  /** @type {string[]} */
  const lines = []
  let line = ''
  for (let word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word
    if (width(longer) <= room) {
      line = longer
      continue
    }
    if (line) lines.push(line)
    // A language with no spaces, or one very long word.
    while (width(word) > room && word.length > 1) {
      let n = word.length - 1
      while (n > 1 && width(word.slice(0, n)) > room) n--
      for (let to = n; to > 1; to--) if (!NEVER_FIRST.test(word[to]) && !NEVER_LAST.test(word[to - 1])) { n = to; break }
      lines.push(word.slice(0, n))
      word = word.slice(n)
    }
    line = word
  }
  if (line) lines.push(line)
  return lines
}

/**
 * The title as large as it fits in its room, and no more than `most` lines of it.
 * @param {string} title @param {(size: number) => (line: string) => number} measure @param {{ room: number, most: number, size: number, least: number }} fit
 */
export function fitTitle(title, measure, { room, most, size, least }) {
  let lines = wrapped(title, measure(size), room)
  while (lines.length > most && size > least) {
    size = Math.max(least, Math.floor(size * 0.9))
    lines = wrapped(title, measure(size), room)
  }
  if (lines.length > most) lines = [...lines.slice(0, most - 1), `${lines[most - 1]}…`]
  return { lines, size }
}

/** @typedef {{ g: OffscreenCanvasRenderingContext2D, title: string, author: string, ink: string, ornament: string }} Page */

/** The title from a height down, as large as it fits. @param {Page} page @param {{ x: number, y: number, room: number, most: number, size: number, ink?: string }} at @returns {number} the baseline of its last line */
function writeTitle({ g, title, ink }, { x, y, room, most, size, ink: other = ink }) {
  const font = (/** @type {number} */ px) => `700 ${px}px ${SERIF}`
  const fit = fitTitle(title, (px) => {
    g.font = font(px)
    return (line) => g.measureText(line).width
  }, { room, most, size, least: 34 })
  g.font = font(fit.size)
  g.fillStyle = other
  fit.lines.forEach((line, i) => g.fillText(line, x, y + i * fit.size * 1.2))
  return y + (fit.lines.length - 1) * fit.size * 1.2
}

/** Who wrote it, the last of its lines on a height. @param {Page} page @param {{ x: number, y: number, room: number, italic?: boolean }} at */
function writeAuthor({ g, author, ink }, { x, y, room, italic = false }) {
  if (!author) return
  g.font = `${italic ? 'italic ' : ''}400 34px ${SERIF}`
  g.fillStyle = ink
  const lines = wrapped(author, (line) => g.measureText(line).width, room).slice(0, 3)
  lines.forEach((line, i) => g.fillText(line, x, y - (lines.length - 1 - i) * 42))
}

/** @type {Record<typeof DESIGNS[number], (page: Page) => void>} */
const DRAWN = {
  // Two rules around all of it.
  frame(page) {
    const { g, ornament } = page
    g.strokeStyle = ornament
    g.lineWidth = 4
    g.strokeRect(82, 54, WIDE - 136, TALL - 108)
    g.lineWidth = 1.5
    g.strokeRect(94, 66, WIDE - 160, TALL - 132)
    const x = 82 + (WIDE - 136) / 2
    g.textAlign = 'center'
    const end = writeTitle(page, { x, y: 232, room: WIDE - 220, most: 6, size: 68 })
    g.fillStyle = ornament
    g.fillRect(x - 54, end + 56, 108, 3)
    writeAuthor(page, { x, y: TALL - 128, room: WIDE - 220 })
  },
  // A paper label stuck on the cloth, as on an old school book.
  label(page) {
    const { g, ornament } = page
    const x = WIDE / 2 + 22
    g.fillStyle = 'rgb(241 232 209)'
    g.fillRect(104, 150, WIDE - 164, 430)
    g.strokeStyle = INK
    g.lineWidth = 2
    g.strokeRect(118, 164, WIDE - 192, 402)
    g.textAlign = 'center'
    writeTitle(page, { x, y: 268, room: WIDE - 232, most: 4, size: 62, ink: INK })
    g.fillStyle = ornament
    g.fillRect(104, TALL - 118, WIDE - 164, 4)
    writeAuthor(page, { x, y: TALL - 150, room: WIDE - 200 })
  },
  // Ranged left under a heavy rule, as on a modern paperback.
  ruled(page) {
    const { g, ornament } = page
    g.fillStyle = ornament
    g.fillRect(90, 96, 190, 14)
    g.textAlign = 'left'
    writeTitle(page, { x: 90, y: 214, room: WIDE - 150, most: 7, size: 76 })
    g.fillStyle = ornament
    g.fillRect(90, TALL - 176, WIDE - 150, 2)
    writeAuthor(page, { x: 90, y: TALL - 96, room: WIDE - 150, italic: true })
  },
  // Two fields, with a lozenge where they meet.
  split(page) {
    const { g, ornament } = page
    const x = WIDE / 2 + 22
    const seam = TALL * 0.68
    g.fillStyle = 'rgb(0 0 0 / 0.16)'
    g.fillRect(44, seam, WIDE - 44, TALL - seam)
    g.fillStyle = ornament
    g.fillRect(44, seam - 2, WIDE - 44, 4)
    g.beginPath()
    for (const [dx, dy] of [[0, -26], [26, 0], [0, 26], [-26, 0]]) g.lineTo(x + dx, seam + dy)
    g.fill()
    g.textAlign = 'center'
    writeTitle(page, { x, y: 200, room: WIDE - 170, most: 5, size: 70 })
    writeAuthor(page, { x, y: seam + 150, room: WIDE - 170 })
  }
}

/** @param {{ title?: string, series: string, author?: string }} volume @returns {Promise<ArrayBuffer>} a PNG */
export async function bookCover({ title, series, author = '' }) {
  const canvas = new OffscreenCanvas(WIDE, TALL)
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'))
  const { design, colours: [ground, ink, ornament], random } = lookOf(title || series, author)
  g.fillStyle = ground
  g.fillRect(0, 0, WIDE, TALL)
  // The weave of the cloth.
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = random() < 0.5 ? 'rgb(255 255 255 / 0.035)' : 'rgb(0 0 0 / 0.07)'
    g.fillRect(random() * WIDE, random() * TALL, random() < 0.5 ? 9 : 1.5, random() < 0.5 ? 1.5 : 9)
  }
  // Where the board bends by the spine.
  g.fillStyle = 'rgb(0 0 0 / 0.24)'
  g.fillRect(34, 0, 7, TALL)
  g.fillStyle = 'rgb(255 255 255 / 0.08)'
  g.fillRect(41, 0, 3, TALL)
  g.textBaseline = 'alphabetic'
  DRAWN[design]({ g, title: title || series, author, ink, ornament })
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()
}
