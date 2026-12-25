// What a real volume wears: its own cover, and for what no file has, such as a spine, plain paper in the cover's colours
// with its series and its number. Nothing is made up: no text that the person's volume does not have.
import { spineColours } from '../art.js'
import { drawPageBlock } from './artwork.js'

/** @typedef {import('./metrics.js').Volume} Volume */
/** @typedef {{ spine: HTMLCanvasElement, back: HTMLCanvasElement, inside: HTMLCanvasElement, block: HTMLCanvasElement }} Dress */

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

/** The edges of the pages, one for all that are about as thick: nobody tells one from another. @type {Map<number, HTMLCanvasElement>} */
const blocks = new Map()
/** @param {Volume} volume */
function blockOf(volume) {
  const many = Math.max(16, Math.min(360, Math.round(volume.pages / 60) * 60))
  const was = blocks.get(many)
  if (was) return was
  const made = /** @type {HTMLCanvasElement} */ (drawPageBlock({ ...volume, id: `pages ${many}`, pages: many }, 128, 128))
  blocks.set(many, made)
  return made
}

/** @param {Volume} volume @param {HTMLCanvasElement} front @param {{ width: number, height: number, thickness: number }} size @param {number} pixels @returns {Dress} */
export function dressOf(volume, front, size, pixels) {
  const { spine, paper } = spineOf(volume, front, size, pixels)
  return { spine, back: plain(paper), inside: plain([236, 230, 217]), block: blockOf(volume) }
}
