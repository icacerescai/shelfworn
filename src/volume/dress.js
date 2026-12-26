// What a real volume wears: its own cover, and for what no file has, such as a spine, plain paper in the cover's colours
// with its series and its number. Nothing is made up: no text that the person's volume does not have.
import { seeded, spineColours } from '../art.js'
import { wearOf } from './metrics.js'

/** @typedef {import('./metrics.js').Volume} Volume */
/** @typedef {HTMLCanvasElement | OffscreenCanvas} Canvas */
/** `flap` and `page`: when they are not as the back and the inside. @typedef {{ spine: Canvas, back: Canvas, inside: Canvas, block: Canvas, flap?: Canvas, page?: Canvas }} Dress */

const css = (/** @type {number[]} */ c) => `rgb(${c.map(Math.round).join(',')})`
/** @param {number} width @param {number} height */
function sheet(width, height) {
  const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) })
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
const isJacket = (picture) => picture.width > picture.height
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
 * The part of a first page that is the front of the volume, as large as asked. Of a whole jacket, it is the side the volume opens to.
 * @param {CanvasImageSource & { width: number, height: number }} picture @param {number} width @param {number} tall its height by its width @param {boolean} rtl
 */
export function frontOf(picture, width, tall, rtl) {
  const half = picture.width / 2
  return filling(picture, isJacket(picture) ? { x: rtl ? 0 : half, w: half } : { x: 0, w: picture.width }, width, tall)
}

/**
 * How a spine is laid out from the top down, in parts of its height; without a number the name has its room.
 * @param {number | null} number @param {boolean} [stapled] its staples are seen: the name goes between them
 */
export const spineLayout = (number, stapled = false) => ({ number: number === null ? null : 0.085, name: stapled ? [0.29, 0.71] : [number === null ? 0.08 : 0.17, 0.92] })

const FACE = '"Schibsted Grotesk", system-ui, sans-serif'
/** The colours of a volume's plain paper and its ink, from its cover. @param {HTMLCanvasElement} front */
function coloursOf(front) {
  const { g } = sheet(48, 48)
  g.drawImage(front, 0, 0, 48, 48)
  return spineColours(g.getImageData(0, 0, 48, 48).data)
}
/** A text as large as it may be to fit, or cut short. @param {CanvasRenderingContext2D} g @param {string} says @param {{ weight: number, size: number, room: number, least: number }} how */
function fitted(g, says, { weight, size, room, least }) {
  const fits = (/** @type {string} */ text) => {
    g.font = `${weight} ${size}px ${FACE}`
    return g.measureText(text).width <= room
  }
  while (size > least && !fits(says)) size--
  let text = says
  while (text.length > 4 && !fits(text)) text = `${text.replace(/…$/, '').slice(0, -2).trimEnd()}…`
  return text
}

/** The fewest pixels a spine is drawn across: with fewer its letters are not read. */
const ACROSS = 34
/** @param {Volume} volume @param {ReturnType<typeof coloursOf>} colours @param {{ height: number, thickness: number }} size centimetres @param {number} pixels of its height @param {boolean} [stapled] */
function spineOf(volume, { paper, ink, second }, { height, thickness }, pixels, stapled = false) {
  const wide = (pixels * thickness) / height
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
    g.font = `800 ${Math.max(6, Math.round(Math.min(wide * 0.66, pixels * 0.07)))}px ${FACE}`
    g.fillText(String(volume.number), wide / 2, pixels * number, wide * 0.86)
  }
  g.translate(wide / 2, (pixels * (name[0] + name[1])) / 2)
  g.rotate(Math.PI / 2)
  g.fillStyle = css(second)
  g.fillText(fitted(g, volume.series || volume.title, { weight: 700, size: Math.max(6, Math.round(Math.min(wide * 0.62, pixels * 0.062))), room: pixels * (name[1] - name[0]), least: Math.min(9, Math.max(5, Math.floor(wide * 0.5))) }), 0, 0)
  return c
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
    g.font = `800 ${Math.round(c.width * 0.062)}px ${FACE}`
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
  const sheets = Math.max(16, Math.min(180, Math.round(volume.pages / 2)))

  // Base cream paper with subtle deterministic yellowing
  const yMix = wear.yellowing
  const r0 = Math.round(244 - yMix * 16)
  const g0 = Math.round(237 - yMix * 26)
  const b0 = Math.round(220 - yMix * 48)
  g.fillStyle = `rgb(${r0},${g0},${b0})`
  g.fillRect(0, 0, w, h)

  // Fine sheet lines running vertically along UV.x (thickness axis)
  const lineCount = Math.min(w, Math.max(24, sheets))
  for (let i = 0; i < lineCount; i++) {
    const x = (i / lineCount) * w
    const shade = (rand() - 0.5) * 24
    const dark = i % 16 === 0 ? -18 : 0 // signature gathering shadow every 16 leaves
    const rr = Math.max(0, Math.min(255, r0 + shade + dark))
    const gg = Math.max(0, Math.min(255, g0 + shade * 0.95 + dark))
    const bb = Math.max(0, Math.min(255, b0 + shade * 0.85 + dark))
    g.fillStyle = `rgb(${Math.round(rr)},${Math.round(gg)},${Math.round(bb)})`
    g.fillRect(x, 0, Math.max(1, w / lineCount), h)
  }

  // Subtle air/light yellowing gradient towards outer exposed edges (top/bottom of paper block)
  const edgeGrad = g.createLinearGradient(0, 0, 0, h)
  edgeGrad.addColorStop(0, `rgba(196,158,92,${0.12 + yMix * 0.24})`)
  edgeGrad.addColorStop(0.15, 'rgba(196,158,92,0)')
  edgeGrad.addColorStop(0.85, 'rgba(196,158,92,0)')
  edgeGrad.addColorStop(1, `rgba(196,158,92,${0.14 + yMix * 0.26})`)
  g.fillStyle = edgeGrad
  g.fillRect(0, 0, w, h)

  // Tiny paper fibre grain
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(145,120,82,${0.04 + rand() * 0.08})`
    g.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 4 + rand() * 18)
  }
  return c
}

/** The edges of the pages, one for all that are about as thick: nobody tells one from another. @type {Map<number, HTMLCanvasElement>} */
const blocks = new Map()
/** @param {Volume} volume */
function blockOf(volume) {
  const many = Math.max(16, Math.min(360, Math.round(volume.pages / 60) * 60))
  const was = blocks.get(many)
  if (was) return was
  const made = drawPageBlock({ ...volume, id: `pages ${many}`, pages: many }, 128, 128)
  blocks.set(many, made)
  return made
}

/**
 * What is seen of a volume from outside. @param {Volume} volume @param {CanvasImageSource & { width: number, height: number }} picture its first page
 * @param {{ width: number, height: number, thickness: number }} size centimetres; its `thickness`, as it is going to be seen @param {number} pixels across its cover @param {boolean} [stapled] whether its staples are seen
 */
export function outsideOf(volume, picture, size, pixels, stapled = false) {
  const tall = size.height / size.width
  const front = frontOf(picture, pixels, tall, volume.rtl)
  const colours = coloursOf(front)
  const half = picture.width / 2
  return {
    front, spine: spineOf(volume, colours, size, Math.round(pixels * tall), stapled),
    back: isJacket(picture) ? filling(picture, { x: volume.rtl ? half : 0, w: half }, pixels, tall) : backOf(volume, front, colours, size, pixels), paper: plain(colours.paper)
  }
}
/** What it has inside and by its edges, and what stays the same however near it is seen. @param {Volume} volume @param {HTMLCanvasElement} flap */
export const insideOf = (volume, flap) => ({ inside: plain([236, 230, 217]), block: blockOf(volume), flap })
