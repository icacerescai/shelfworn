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

/**
 * The part of a first page that is the front of the volume, as large as asked. Some files begin with the whole jacket,
 * front and back in one picture: its front is on the side the volume opens to.
 * @param {CanvasImageSource & { width: number, height: number }} picture @param {number} width @param {number} tall its height by its width @param {boolean} rtl
 */
export function frontOf(picture, width, tall, rtl) {
  const { c, g } = sheet(width, width * tall)
  const whole = picture.width > picture.height
  const from = { x: whole && !rtl ? picture.width / 2 : 0, w: whole ? picture.width / 2 : picture.width }
  // It fills the cover: what does not fit is lost evenly at both sides, and nothing is stretched.
  const k = Math.max(c.width / from.w, c.height / picture.height)
  const [w, h] = [c.width / k, c.height / k]
  g.drawImage(picture, from.x + (from.w - w) / 2, (picture.height - h) / 2, w, h, 0, 0, c.width, c.height)
  return c
}

/**
 * How a spine is laid out from the top down, in parts of its height; without a number the name has its room.
 * @param {number | null} number
 */
export const spineLayout = (number) => (number === null ? { number: null, name: [0.08, 0.92] } : { number: 0.085, name: [0.17, 0.92] })

/** @param {Volume} volume @param {HTMLCanvasElement} front @param {{ width: number, height: number, thickness: number }} size centimetres @param {number} pixels of its height */
function spineOf(volume, front, { height, thickness }, pixels) {
  // On a thin one no letter could be read: it has its colour.
  const { c, g } = sheet(Math.max(12, (pixels * thickness) / height), pixels)
  const { c: small, g: read } = sheet(48, 48)
  read.drawImage(front, 0, 0, 48, 48)
  const { paper, ink, second } = spineColours(read.getImageData(0, 0, small.width, small.height).data)
  g.fillStyle = css(paper)
  g.fillRect(0, 0, c.width, c.height)
  if (thickness < 0.55) return { spine: c, paper }
  const { number, name } = spineLayout(volume.number)
  const face = '"Schibsted Grotesk", system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  if (number !== null) {
    g.fillStyle = css(ink)
    g.font = `800 ${Math.round(Math.min(c.width * 0.62, pixels * 0.07))}px ${face}`
    g.fillText(String(volume.number), c.width / 2, pixels * number, c.width * 0.8)
  }
  g.translate(c.width / 2, (pixels * (name[0] + name[1])) / 2)
  g.rotate(Math.PI / 2)
  g.fillStyle = css(second)
  const room = pixels * (name[1] - name[0])
  let size = Math.round(Math.min(c.width * 0.5, pixels * 0.062))
  const fits = (/** @type {string} */ text) => {
    g.font = `700 ${size}px ${face}`
    return g.measureText(text).width <= room
  }
  while (size > 9 && !fits(volume.series)) size--
  let text = volume.series
  while (text.length > 4 && !fits(text)) text = `${text.replace(/…$/, '').slice(0, -2).trimEnd()}…`
  g.fillText(text, 0, 0)
  return { spine: c, paper }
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

/** @param {Volume} volume @param {HTMLCanvasElement} front @param {{ width: number, height: number, thickness: number }} size @param {number} pixels @returns {Dress} */
export function dressOf(volume, front, size, pixels) {
  const { spine, paper } = spineOf(volume, front, size, pixels)
  return { spine, back: plain(paper), inside: plain([236, 230, 217]), block: blockOf(volume) }
}
