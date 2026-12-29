// SAMPLE, to be thrown away once one is chosen: three ways of reading a long list on a phone. `?list=1` pages, `2` a roll, `3` a
// sheet over the whole open case. `?from=` is the page or how far the roll has gone, in lines.
import { PRINT } from './tracklist.js'

/** The sheet of the third, in centimetres. */
export const SHEET = { width: 12.1, height: 26.5 }

/** @param {OffscreenCanvasRenderingContext2D} g @param {string} text @param {number} room */
function wrapped(g, text, room) {
  /** @type {string[]} */
  const lines = ['']
  for (const word of text.split(' ')) {
    const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${word}` : word
    if (g.measureText(next).width <= room || !lines[lines.length - 1]) lines[lines.length - 1] = next
    else lines.push(word)
  }
  return lines
}

/** @param {string[]} titles @param {string} face @param {number} sample @param {number} from @param {number} w */
export function sampleList(titles, face, sample, from, w) {
  const paper = sample === 3 ? SHEET : PRINT
  const cm = w / paper.width
  const c = new OffscreenCanvas(w, Math.round(paper.height * cm))
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }))
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  g.textBaseline = 'middle'
  const at = (/** @type {number} */ size) => (g.font = face.replace('{s}', (size * cm).toFixed(1)))
  const [left, right, foot] = [0.6, sample === 2 ? 0.75 : 0.5, sample === 1 ? 1.05 : 0]
  /** Every song's lines with letters of a size. @param {number} size */
  const set = (size) => {
    at(size)
    const margin = g.measureText('00').width / cm + size * 0.55
    const songs = titles.map((t) => wrapped(g, t, (paper.width - left - right - margin) * cm))
    const [first, more] = [size * (sample === 3 ? 1.12 : 1.42), size * (sample === 3 ? 0.98 : 1.08)]
    return { size, margin, first, more, songs, high: songs.map((s) => first + (s.length - 1) * more) }
  }
  let it = set(0.62)
  const sum = (/** @type {number[]} */ of) => of.reduce((a, b) => a + b, 0)
  // All of them at once: as large as they go in.
  if (sample === 3) for (it = set(0.62); sum(it.high) > paper.height - 0.7; it = set(it.size - 0.005));
  /** @type {{ x: number, y: number, width: number, height: number }[]} */
  const rows = titles.map(() => ({ x: 0, y: -9, width: 0, height: 0 }))
  const draw = (/** @type {number} */ i, /** @type {number} */ y) => {
    const { size, margin, first, more, songs, high } = it
    rows[i] = { x: left, y, width: paper.width - left - right, height: high[i] }
    songs[i].forEach((line, n) => {
      const middle = (y + first / 2 + n * more) * cm
      if (!n) {
        at(size * 0.8)
        g.fillStyle = '#f0f'
        g.textAlign = 'right'
        g.fillText(String(i + 1), (left + margin - size * 0.55) * cm, middle)
      }
      at(size)
      g.fillStyle = '#f00'
      g.textAlign = 'left'
      g.fillText(line, (left + margin) * cm, middle)
    })
  }
  if (sample === 1) {
    /** @type {number[][]} */
    const pages = [[]]
    let y = 0
    it.high.forEach((h, i) => {
      if (y + h > paper.height - foot - 0.35) [y] = [0, pages.push([])]
      pages[pages.length - 1].push(i)
      y += h
    })
    const page = Math.max(0, Math.min(pages.length - 1, from))
    y = 0.35
    for (const i of pages[page]) {
      draw(i, y)
      y += it.high[i]
    }
    // Which page it is: a dot for each, the one that is open full.
    const [dot, gap, mid] = [0.13, 0.62, (paper.height - 0.55) * cm]
    pages.forEach((_, n) => {
      g.beginPath()
      g.arc((paper.width / 2 + (n - (pages.length - 1) / 2) * gap) * cm, mid, dot * cm * (n === page ? 1.25 : 1), 0, 7)
      g.fillStyle = n === page ? '#f00' : '#500'
      g.fill()
    })
  } else {
    let y = 0.35
    if (sample === 2) y -= from * it.first
    const all = sum(it.high)
    it.songs.forEach((_, i) => {
      if (y + it.high[i] > 0 && y < paper.height) draw(i, y)
      y += it.high[i]
    })
    if (sample === 2) {
      // It goes on past both ends: there it fades. And where in the whole of it one is.
      for (const [a, b] of [...(from ? [[0, 1.1]] : []), [paper.height, paper.height - 1.5]]) {
        const fade = g.createLinearGradient(0, a * cm, 0, b * cm)
        fade.addColorStop(0, '#000')
        fade.addColorStop(1, 'rgba(0,0,0,0)')
        g.fillStyle = fade
        g.fillRect(0, Math.min(a, b) * cm, w, Math.abs(a - b) * cm)
      }
      const [top, high] = [0.6, paper.height - 1.2]
      g.fillStyle = '#300'
      g.fillRect((paper.width - 0.36) * cm, top * cm, 0.07 * cm, high * cm)
      g.fillStyle = '#c00'
      g.fillRect((paper.width - 0.38) * cm, (top + (high * from * it.first) / all) * cm, 0.11 * cm, ((high * paper.height) / all) * cm)
    }
  }
  const img = g.getImageData(0, 0, c.width, c.height)
  for (let i = 0; i < img.data.length; i += 4) img.data[i + 1] = img.data[i] * 0.92
  g.putImageData(img, 0, 0)
  return { list: c, rows, size: it.size, shown: rows.filter((r) => r.height && r.y > -0.01 && r.y + r.height <= paper.height - foot).length, more: it.songs.filter((s) => s.length > 1).length }
}
