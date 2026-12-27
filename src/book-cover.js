// The cover of a book whose file has none: cloth of a colour of its own, a ruled frame, its title and who wrote it.
// The same book always gets the same one.
import { seeded } from './art.js'

/** A book's usual proportion. */
const [WIDE, TALL] = [640, 960]
const SERIF = 'Georgia, "Noto Serif", "Times New Roman", serif'
/** Deep cloth colours that pale letters are read on: hue, saturation, lightness. */
const CLOTH = [[353, 45, 24], [217, 42, 23], [152, 32, 20], [31, 48, 24], [268, 24, 24], [188, 40, 20], [12, 52, 27], [0, 0, 17]]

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

/** @param {{ id: string, title?: string, series: string, author?: string }} volume @returns {Promise<ArrayBuffer>} a PNG */
export async function bookCover({ id, title, series, author }) {
  const canvas = new OffscreenCanvas(WIDE, TALL)
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'))
  const random = seeded(`book ${id}`)
  const [hue, saturation, light] = CLOTH[Math.floor(random() * CLOTH.length)]
  g.fillStyle = `hsl(${hue} ${saturation}% ${light}%)`
  g.fillRect(0, 0, WIDE, TALL)
  // The weave of the cloth.
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = random() < 0.5 ? 'rgb(255 255 255 / 0.035)' : 'rgb(0 0 0 / 0.08)'
    g.fillRect(random() * WIDE, random() * TALL, random() < 0.5 ? 9 : 1.5, random() < 0.5 ? 1.5 : 9)
  }
  // Where the board bends by the spine.
  g.fillStyle = 'rgb(0 0 0 / 0.28)'
  g.fillRect(34, 0, 7, TALL)
  g.fillStyle = 'rgb(255 255 255 / 0.08)'
  g.fillRect(41, 0, 3, TALL)

  const gilt = 'rgb(232 214 170)'
  g.strokeStyle = gilt
  g.lineWidth = 4
  g.strokeRect(82, 54, WIDE - 136, TALL - 108)
  g.lineWidth = 1.5
  g.strokeRect(94, 66, WIDE - 160, TALL - 132)

  const middle = 82 + (WIDE - 136) / 2
  const room = WIDE - 220
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  g.fillStyle = 'rgb(244 236 216)'
  const font = (/** @type {number} */ size) => `700 ${size}px ${SERIF}`
  const { lines, size } = fitTitle(title || series, (size) => {
    g.font = font(size)
    return (line) => g.measureText(line).width
  }, { room, most: 6, size: 68, least: 36 })
  g.font = font(size)
  lines.forEach((line, i) => g.fillText(line, middle, 232 + i * size * 1.2))

  const after = 232 + (lines.length - 1) * size * 1.2 + 56
  g.fillStyle = gilt
  g.fillRect(middle - 54, after, 108, 3)
  if (author) {
    g.font = `400 34px ${SERIF}`
    const by = wrapped(author, (line) => g.measureText(line).width, room).slice(0, 3)
    by.forEach((line, i) => g.fillText(line, middle, TALL - 128 - (by.length - 1 - i) * 42))
  }
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()
}
