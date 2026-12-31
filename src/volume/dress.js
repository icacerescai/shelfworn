// What a real volume wears: its own cover, and for what no file has, such as a spine, plain paper in the cover's colours
// with its series and its number. Nothing is made up: no text that the person's volume does not have.
import { volumeFamilies } from '../lettering.js'
import { seeded, spineColours } from '../art.js'
import { effectivePages, hasSpineName, wearOf } from './metrics.js'

/** @typedef {import('./metrics.js').Volume} Volume */
/** @typedef {HTMLCanvasElement | OffscreenCanvas} Canvas */
/** @typedef {{ data: Uint8Array<ArrayBuffer>, width: number, height: number, risen?: boolean }} Pixels `risen`: its last row comes first, as the card takes it */
/** @typedef {Canvas | Pixels} Picture */
/** `flap` and `page`: when they are not as the back and the inside. @typedef {{ spine: Picture, back: Picture, inside: Picture, block: Picture, flap?: Picture, page?: Picture }} Dress */

const css = (/** @type {number[]} */ c) => `rgb(${c.map(Math.round).join(',')})`
/** @param {number} width @param {number} height */
function sheet(width, height) {
  const [w, h] = [Math.max(1, Math.round(width)), Math.max(1, Math.round(height))]
  // A worker has no document; what is drawn is the same.
  const c = /** @type {HTMLCanvasElement} */ (typeof document === 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }))
  return { c, g: /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true })) }
}
/** @param {number[]} colour */
function plain(colour) {
  const { c, g } = sheet(4, 4)
  g.fillStyle = css(colour)
  g.fillRect(0, 0, 4, 4)
  return c
}

/** Whether a first page is the whole jacket, front and back in one picture. @param {{ width: number, height: number }} picture */
export const isJacket = (picture) => picture.width > picture.height
/** How much taller than wide the front is that a first page shows. @param {{ width: number, height: number }} picture */
export const shapeOf = (picture) => picture.height / (isJacket(picture) ? picture.width / 2 : picture.width)

/** One half of a picture, or all of it, so that it fills a sheet: what does not fit is lost evenly at both sides, and nothing is stretched. @param {CanvasImageSource & { width: number, height: number }} picture @param {{ x: number, w: number }} from @param {number} width @param {number} tall */
function filling(picture, from, width, tall) {
  const { c, g } = sheet(width, width * tall)
  const k = Math.max(c.width / from.w, c.height / picture.height)
  const [w, h] = [c.width / k, c.height / k]
  g.imageSmoothingQuality = 'high'
  g.drawImage(picture, from.x + (from.w - w) / 2, (picture.height - h) / 2, w, h, 0, 0, c.width, c.height)
  return c
}
/**
 * The part of a first page that is the front of the volume, as large as asked.
 * @param {CanvasImageSource & { width: number, height: number }} picture @param {number} width @param {number} tall its height by its width @param {boolean} left which half it is, of a whole jacket
 */
export function frontOf(picture, width, tall, left) {
  const half = picture.width / 2
  return filling(picture, isJacket(picture) ? { x: left ? 0 : half, w: half } : { x: 0, w: picture.width }, width, tall)
}

/**
 * How a spine is laid out from the top down, in parts of its height; without a number the name has its room.
 * @param {number | null} number @param {boolean} [stapled] its staples are seen: the name goes between them
 */
export const spineLayout = (number, stapled = false) => ({ number: number === null ? null : 0.085, name: stapled ? [0.29, 0.71] : [number === null ? 0.08 : 0.17, 0.92] })

/**
 * A small front for one that is seen from the side: as many pixels across and down as are said, whatever its shape is.
 * @param {CanvasImageSource & { width: number, height: number }} picture @param {number} tall @param {boolean} left as for `frontOf` @param {number} across @param {number} high @returns {Pixels}
 */
export function slimFront(picture, tall, left, across, high) {
  const { c, g } = sheet(across, high)
  g.imageSmoothingQuality = 'high'
  g.drawImage(frontOf(picture, high / tall, tall, left), 0, 0, across, high)
  return risen(c)
}

/** The colours of a volume's plain paper and its ink, from its cover. @param {HTMLCanvasElement} front */
function coloursOf(front) {
  const { g } = sheet(48, 48)
  g.drawImage(front, 0, 0, 48, 48)
  return spineColours(g.getImageData(0, 0, 48, 48).data, true)
}
/** A text as large as it may be to fit, or cut short. @param {CanvasRenderingContext2D} g @param {string} says @param {{ weight: number, size: number, room: number, least: number }} how */
function fitted(g, says, { weight, size, room, least }) {
  const fits = (/** @type {string} */ text) => {
    g.font = `${weight} ${size}px ${volumeFamilies()}`
    return g.measureText(text).width <= room
  }
  while (size > least && !fits(says)) size--
  let text = says
  while (text.length > 4 && !fits(text)) text = `${text.replace(/…$/, '').slice(0, -2).trimEnd()}…`
  return text
}

/** The fewest pixels a named spine is drawn across: with fewer its letters are not read. */
const ACROSS = 34
/** @param {Volume} volume @param {ReturnType<typeof coloursOf>} colours @param {{ height: number, thickness: number, binding?: import('./metrics.js').Binding, spineName?: boolean }} size centimetres @param {number} pixels of its height @param {boolean} [stapled] */
function spineOf(volume, { paper, ink, second }, size, pixels, stapled = false) {
  const { height, thickness } = size
  const named = size.spineName ?? (!stapled && hasSpineName({ binding: size.binding ?? (stapled ? 'stapled' : 'glued'), thickness }))
  const wide = Math.max(4, (pixels * thickness) / height)
  if (!named) {
    const { c, g } = sheet(Math.max(8, Math.round(wide)), pixels)
    g.fillStyle = css(paper)
    g.fillRect(0, 0, c.width, c.height)
    return c
  }
  const more = Math.max(1, ACROSS / wide)
  const { c, g } = sheet(wide * more, pixels)
  g.fillStyle = css(paper)
  g.fillRect(0, 0, c.width, c.height)
  // From here on, in the pixels it has down: they are more across when it is thin.
  g.scale(more, 1)
  const { number, name } = spineLayout(volume.number, stapled)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (number !== null) {
    g.fillStyle = css(ink)
    g.font = `800 ${Math.max(6, Math.round(Math.min(wide * 0.66, pixels * 0.07)))}px ${volumeFamilies()}`
    g.fillText(String(volume.number), wide / 2, pixels * number, wide * 0.86)
  }
  g.translate(wide / 2, (pixels * (name[0] + name[1])) / 2)
  g.rotate(Math.PI / 2)
  g.fillStyle = css(second)
  g.fillText(fitted(g, volume.series || volume.title, { weight: 700, size: Math.max(6, Math.round(Math.min(wide * 0.62, pixels * 0.062))), room: pixels * (name[1] - name[0]), least: Math.min(9, Math.max(5, Math.floor(wide * 0.5))) }), 0, 0)
  return c
}

/**
 * A volume's spine before its cover has come: its words on a plain paper. @param {Volume} volume @param {readonly number[]} colour of the paper, from 0 to 255
 * @param {Parameters<typeof spineOf>[2]} size @param {number} pixels of its height @returns {Pixels | null} null: no words go on it
 */
export function plainSpine(volume, colour, size, pixels) {
  if (!(size.spineName ?? hasSpineName({ binding: size.binding ?? 'glued', thickness: size.thickness }))) return null
  const { data } = plain([...colour]).getContext('2d')?.getImageData(0, 0, 4, 4) ?? {}
  return data ? risen(spineOf(volume, spineColours(data, true), size, pixels)) : null
}

/**
 * The back, which no file has unless it begins with the whole jacket: the volume's own paper, with its cover small in it, its series and its number.
 * @param {Volume} volume @param {HTMLCanvasElement} front @param {ReturnType<typeof coloursOf>} colours @param {{ width: number, height: number }} size @param {number} pixels across
 */
function backOf(volume, front, { paper, ink, second }, { width, height }, pixels) {
  const { c, g } = sheet(pixels, (pixels * height) / width)
  g.fillStyle = css(paper)
  g.fillRect(0, 0, c.width, c.height)
  const [w, h] = [c.width * 0.44, (c.width * 0.44 * front.height) / front.width]
  const [x, y] = [(c.width - w) / 2, c.height * 0.44 - h / 2]
  g.imageSmoothingQuality = 'high'
  g.drawImage(front, x, y, w, h)
  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  g.fillStyle = css(second)
  const text = fitted(g, volume.series || volume.title, { weight: 700, size: Math.round(c.width * 0.048), room: c.width * 0.76, least: Math.round(c.width * 0.03) })
  g.fillText(text, c.width / 2, y + h + c.width * 0.095)
  if (volume.number !== null) {
    g.fillStyle = css(ink)
    g.font = `800 ${Math.round(c.width * 0.062)}px ${volumeFamilies()}`
    g.fillText(String(volume.number), c.width / 2, y + h + c.width * 0.18)
  }
  return c
}

/**
 * Draws the fine striated paper block edge texture (fore-edge, top, bottom) with subtle yellowing.
 * @param {Volume} volume
 * @param {number} [w]
 * @param {number} [h]
 */
export function drawPageBlock(volume, w = 256, h = 512) {
  const { c, g } = sheet(w, h)
  const wear = wearOf(volume.id)
  const rand = seeded(`${volume.id}:pages`)
  const sheets = Math.max(1, Math.min(300, Math.ceil(effectivePages(volume) / 2)))

  // Base warm uncoated cream paper with subtle deterministic yellowing
  const yMix = wear.yellowing
  const r0 = Math.round(238 - yMix * 16)
  const g0 = Math.round(230 - yMix * 26)
  const b0 = Math.round(212 - yMix * 46)
  g.fillStyle = `rgb(${r0},${g0},${b0})`
  g.fillRect(0, 0, w, h)

  // Fine sheet lines running vertically along UV.x (thickness axis), matching the actual leaf count
  const lineCount = Math.min(w, Math.max(1, sheets))
  const step = w / lineCount
  const signatures = sheets >= 24
  for (let i = 0; i < lineCount; i++) {
    const x = i * step
    const shade = (rand() - 0.5) * (sheets <= 6 ? 18 : 44)
    const leaf = i % 2 === 0 ? 7 : -9
    const dark = signatures ? (i % 16 === 0 ? -34 : i % 8 === 0 ? -12 : 0) : 0
    const rr = Math.max(0, Math.min(255, r0 + shade + leaf + dark))
    const gg = Math.max(0, Math.min(255, g0 + shade * 0.94 + leaf + dark * 1.04))
    const bb = Math.max(0, Math.min(255, b0 + shade * 0.86 + leaf + dark * 1.10))
    g.fillStyle = `rgb(${Math.round(rr)},${Math.round(gg)},${Math.round(bb)})`
    g.fillRect(x, 0, Math.max(1, Math.ceil(step)), h)
    // Crisp gap between the few individual leaves of a thin stapled leaflet
    if (sheets > 1 && sheets <= 16 && i > 0) {
      g.fillStyle = `rgba(92,78,56,${sheets <= 4 ? 0.28 : 0.18})`
      g.fillRect(x, 0, Math.max(1, Math.round(step * 0.08)), h)
    }
  }

  // Subtle air/light yellowing gradient towards outer exposed edges (top/bottom of paper block)
  const edgeGrad = g.createLinearGradient(0, 0, 0, h)
  edgeGrad.addColorStop(0, `rgba(182,146,86,${0.16 + yMix * 0.24})`)
  edgeGrad.addColorStop(0.16, 'rgba(182,146,86,0)')
  edgeGrad.addColorStop(0.84, 'rgba(182,146,86,0)')
  edgeGrad.addColorStop(1, `rgba(182,146,86,${0.18 + yMix * 0.26})`)
  g.fillStyle = edgeGrad
  g.fillRect(0, 0, w, h)

  // Subtle longitudinal trim variation so the stack reads as cut paper sheets rather than flat bars
  for (let i = 0; i < 90; i++) {
    const shade = rand() < 0.5 ? 'rgba(92,78,56,' : 'rgba(255,250,240,'
    g.fillStyle = `${shade}${(0.05 + rand() * 0.09).toFixed(3)})`
    g.fillRect(rand() * w, rand() * h, 1 + rand() * 1.5, 10 + rand() * 44)
  }
  return c
}

/** The edges of the pages, one for all that have about as many sheets: nobody tells one from another. Kept as pixels, not a canvas that a hidden page can empty. @type {Map<number, Pixels>} */
const blocks = new Map()
/** @param {Volume} volume @returns {Pixels} */
function blockOf(volume) {
  const sheets = Math.max(1, Math.min(300, Math.ceil(effectivePages(volume) / 2)))
  const key = sheets <= 32 ? sheets : Math.round(sheets / 25) * 25
  const was = blocks.get(key)
  if (was) return was
  const made = drawPageBlock({ ...volume, id: `sheets ${key}`, pages: key * 2 }, 256, 256)
  const { data, width, height } = /** @type {CanvasRenderingContext2D} */ (made.getContext('2d')).getImageData(0, 0, made.width, made.height)
  const pixels = { data: new Uint8Array(data.buffer), width, height }
  blocks.set(key, pixels)
  return pixels
}

/**
 * What is seen of a volume from outside. @param {Volume} volume @param {CanvasImageSource & { width: number, height: number }} picture its first page
 * @param {{ width: number, height: number, thickness: number, binding?: import('./metrics.js').Binding, spineName?: boolean }} size centimetres; its real `thickness` @param {number} pixels across its cover @param {boolean} [stapled] whether it is stapled
 */
export function outsideOf(volume, picture, size, pixels, stapled = size.binding === 'stapled') {
  const tall = size.height / size.width
  const { left = volume.rtl } = volume
  const front = frontOf(picture, pixels, tall, left)
  const colours = coloursOf(front)
  const half = picture.width / 2
  return {
    front, spine: spineOf(volume, colours, size, Math.round(pixels * tall), stapled),
    back: isJacket(picture) ? filling(picture, { x: left ? half : 0, w: half }, pixels, tall) : backOf(volume, front, colours, size, pixels), paper: plain(colours.paper)
  }
}
/** What stands for the cover of a volume that has none to show: its name on a colour of its series. @param {{ series: string, title: string }} volume @param {number} wide */
export function nameCover({ series, title }, wide) {
  const { c, g } = sheet(wide, wide * 1.53)
  g.fillStyle = `hsl(${Math.round(seeded(series)() * 360)} 16% 27%)`
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = 'rgb(236 229 214)'
  const size = Math.round(wide * 0.095)
  g.font = `700 ${size}px ${volumeFamilies()}`
  /** @type {string[]} */
  const lines = ['']
  for (const word of title.split(/\s+/)) {
    const longer = `${lines[lines.length - 1]} ${word}`.trim()
    if (g.measureText(longer).width > wide * 0.8 && lines[lines.length - 1]) lines.push(word)
    else lines[lines.length - 1] = longer
  }
  lines.slice(0, 6).forEach((line, i) => g.fillText(line, wide * 0.1, wide * 0.24 + i * size * 1.18, wide * 0.8))
  return c
}
/** A drawing as plain numbers, the last row first: the card takes them as they are, and in parts. @param {Canvas} c @returns {Pixels} */
export function risen(c) {
  const { width, height } = c
  const { data } = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d')).getImageData(0, 0, width, height)
  const [from, to, row] = [new Uint8Array(data.buffer), new Uint8Array(data.length), width * 4]
  for (let y = 0; y < height; y++) to.set(from.subarray(y * row, (y + 1) * row), (height - 1 - y) * row)
  return { data: to, width, height, risen: true }
}
/** What it has inside and by its edges, and what stays the same however near it is seen. @param {Volume} volume @param {Picture} flap */
export const insideOf = (volume, flap) => ({ inside: plain([236, 230, 217]), block: blockOf(volume), flap })
