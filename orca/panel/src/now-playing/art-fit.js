// Shelfworn Now Playing for Orca — Proportional Uncropped Front Art, Silver Disc & Spine Textures
// SPDX-License-Identifier: GPL-3.0-or-later
// Replaces center-cropping frontPrint with proportional contain fit on neutral
// matte padding (zero crop, zero tint/overlay on artwork); adds neutral sleeve
// for missing/delayed art and HTMLCanvasElement fallback alongside OffscreenCanvas.

import { seeded } from '../../../../src/art.js'
export { extractPixels } from '../shared/textures.js'
export { seeded }

/** @typedef {[number, number, number]} Rgb */

/** Neutral matte dark paper backing used around rectangular artwork and for missing covers. */
export const NEUTRAL_PAD_COLOR = '#141519'

/**
 * Compute proportional contain placement for an image inside a square box of `boxSize x boxSize`.
 * Preserves 100% of the source image (all four corners intact, zero cropping) while centering it
 * on neutral padding. Pure function testable in Node.
 * @param {number} srcWidth
 * @param {number} srcHeight
 * @param {number} boxSize
 * @returns {{ x: number, y: number, width: number, height: number, scale: number }}
 */
export function computeContainRect(srcWidth, srcHeight, boxSize) {
  if (!(srcWidth > 0) || !(srcHeight > 0) || !(boxSize > 0)) {
    return { x: 0, y: 0, width: 0, height: 0, scale: 0 }
  }
  const scale = Math.min(boxSize / srcWidth, boxSize / srcHeight)
  const width = Math.max(1, Math.min(boxSize, Math.round(srcWidth * scale)))
  const height = Math.max(1, Math.min(boxSize, Math.round(srcHeight * scale)))
  const x = Math.floor((boxSize - width) / 2)
  const y = Math.floor((boxSize - height) / 2)
  return { x, y, width, height, scale }
}

/**
 * Create a 2D drawing surface using OffscreenCanvas when available, falling back to HTMLCanvasElement.
 * @param {number} w
 * @param {number} h
 */
function makeSurface(w, h) {
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d', { willReadFrequently: true })
    if (g) return { c, g }
  }
  const c = new OffscreenCanvas(w, h)
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }))
  return { c, g }
}

/**
 * Render the front booklet cover using proportional contain fitting onto neutral padding.
 * Guarantees ZERO cropping, ZERO tinting, and ZERO print/overlay added onto the artwork.
 * @param {CanvasImageSource & { width: number, height: number, naturalWidth?: number, naturalHeight?: number }} image
 * @param {number} [size]
 */
export function renderFrontBooklet(image, size = 1024) {
  const { c, g } = makeSurface(size, size)
  g.fillStyle = NEUTRAL_PAD_COLOR
  g.fillRect(0, 0, size, size)
  const srcW = image.naturalWidth || image.width
  const srcH = image.naturalHeight || image.height
  const rect = computeContainRect(srcW, srcH, size)
  if (rect.width > 0 && rect.height > 0) {
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(image, 0, 0, srcW, srcH, rect.x, rect.y, rect.width, rect.height)
  }
  return c
}

/**
 * Fit a limited number of readable lines without squeezing the lettering.
 * @param {string} text
 * @param {(text: string) => number} measure
 * @param {number} width
 * @param {number} maxLines
 */
export function sleeveLines(text, measure, width, maxLines) {
  const characters = Array.from(new Intl.Segmenter().segment(text.trim()), part => part.segment)
  const lines = []
  let line = ''
  for (let i = 0; i < characters.length; i++) {
    const next = line + characters[i]
    if (measure(next) <= width) {
      line = next
      continue
    }
    if (lines.length === maxLines - 1 || !line) {
      const fitting = Array.from(new Intl.Segmenter().segment(line.trimEnd()), part => part.segment)
      while (fitting.length && measure(fitting.join('') + '…') > width) fitting.pop()
      lines.push(fitting.join('').trimEnd() + '…')
      return lines
    }
    const space = line.trimEnd().lastIndexOf(' ')
    if (space > 0 && characters[i].trim()) {
      lines.push(line.slice(0, space))
      line = line.slice(space + 1) + characters[i]
    } else {
      lines.push(line.trimEnd())
      line = characters[i].trimStart()
    }
  }
  if (line.trim()) lines.push(line.trim())
  return lines
}

/**
 * Render a matte paper sleeve with the active track and artist when supplied.
 * @param {number} [size]
 * @param {{ title?: string, artist?: string }} [metadata]
 */
export function renderNeutralSleeve(size = 512, { title = '', artist = '' } = {}) {
  const { c, g } = makeSurface(size, size)
  const grad = g.createLinearGradient(0, 0, size, size)
  grad.addColorStop(0, '#1e2026')
  grad.addColorStop(0.55, '#17191e')
  grad.addColorStop(1, '#121318')
  g.fillStyle = grad
  g.fillRect(0, 0, size, size)

  // Subtle matte paper border & embossed disc silhouette hint
  const inset = Math.round(size * 0.065)
  g.strokeStyle = 'rgba(255, 255, 255, 0.06)'
  g.lineWidth = Math.max(1, size * 0.003)
  g.strokeRect(inset, inset, size - inset * 2, size - inset * 2)

  if (title || artist) {
    const fonts = [`700 ${size * 0.15}px "Segoe UI", system-ui, sans-serif`,
      `500 ${size * 0.105}px "Segoe UI", system-ui, sans-serif`]
    const width = size * 0.80
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = fonts[0]
    const titles = sleeveLines(title, text => g.measureText(text).width, width, 3)
    g.font = fonts[1]
    const artists = sleeveLines(artist, text => g.measureText(text).width, width, 2)
    const titleStep = size * 0.17
    const artistStep = size * 0.12
    const gap = titles.length && artists.length ? size * 0.065 : 0
    let y = (size - titles.length * titleStep - artists.length * artistStep - gap) / 2
    /** @type {[string[], string, number, string][]} */
    const groups = [
      [titles, fonts[0], titleStep, '#f7f3eb'],
      [artists, fonts[1], artistStep, '#cbd4df']
    ]
    for (const [lines, font, step, color] of groups) {
      g.font = font
      g.fillStyle = color
      for (const line of lines) {
        g.fillText(line, size / 2, y + step / 2, width)
        y += step
      }
      y += gap
    }
    return c
  }

  const cx = size / 2
  const cy = size / 2
  g.strokeStyle = 'rgba(255, 255, 255, 0.07)'
  g.lineWidth = Math.max(1, size * 0.004)
  g.beginPath()
  g.arc(cx, cy, size * 0.26, 0, Math.PI * 2)
  g.stroke()

  g.beginPath()
  g.arc(cx, cy, size * 0.075, 0, Math.PI * 2)
  g.stroke()

  return c
}

/**
 * Curved rim text helper adapted from upstream Shelfworn src/art.js.
 * @param {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D} g
 * @param {number} size
 * @param {string} line
 * @param {number} r
 * @param {{ from?: number, scale?: number, flip?: boolean, most?: number }} [how]
 */
function printAround(g, size, line, r, { from = -Math.PI / 2, scale = 1, flip = false, most = 0.56 } = {}) {
  const text = line.trim()
  if (!text) return
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const spread = (/** @type {number} */ px) => {
    g.font = `600 ${px}px "Segoe UI", system-ui, sans-serif`
    return [...text].map((ch) => (g.measureText(ch).width + px * 0.2) / r)
  }
  const share = Math.PI * 2
  const natural = size * 0.0118 * scale
  const turns = spread(natural).reduce((a, b) => a + b, 0)
  if (!(turns > 0)) return
  const steps = spread(natural * Math.min(1, (share * most) / turns))
  const arc = steps.reduce((a, b) => a + b, 0)
  const way = flip ? -1 : 1
  let a = from - way * (arc / 2)
  ;[...text].forEach((ch, i) => {
    a += (way * steps[i]) / 2
    g.save()
    g.translate(size / 2 + r * Math.cos(a), size / 2 + r * Math.sin(a))
    g.rotate(a + (flip ? -Math.PI / 2 : Math.PI / 2))
    g.fillText(ch, 0, 0)
    g.restore()
    a += (way * steps[i]) / 2
  })
}

/**
 * Classic brushed silver CD texture (never prints the cover on the disc).
 * Based on upstream Shelfworn src/art.js silverDisc().
 * @param {{ title?: string, artist?: string }} meta
 * @param {number} [size]
 */
export function renderSilverDisc(meta, size = 1024) {
  const { c, g } = makeSurface(size, size)
  const half = size / 2
  const base = g.createRadialGradient(half, half, size * 0.1, half, half, half)
  base.addColorStop(0, '#eef0f4')
  base.addColorStop(0.68, '#d4d8de')
  base.addColorStop(1, '#bcc1c9')
  g.fillStyle = base
  g.fillRect(0, 0, size, size)

  if (typeof g.createConicGradient === 'function') {
    const sheen = g.createConicGradient(0.5, half, half)
    for (let i = 0; i <= 8; i++) {
      sheen.addColorStop(i / 8, i % 2 ? 'rgba(255,255,255,0.18)' : 'rgba(105,112,126,0.13)')
    }
    g.fillStyle = sheen
    g.fillRect(0, 0, size, size)
  }

  // Subtle brushed concentric rings so spin is unmistakable even without text
  g.strokeStyle = 'rgba(40, 44, 52, 0.08)'
  g.lineWidth = Math.max(1, size * 0.0018)
  for (const frac of [0.2, 0.315, 0.445]) {
    g.beginPath()
    g.arc(half, half, size * frac, 0, Math.PI * 2)
    g.stroke()
  }

  // Subtle alignment tick near outer rim for smooth visual rotation cue
  g.fillStyle = 'rgba(28, 30, 34, 0.24)'
  g.fillRect(half - size * 0.006, size * 0.045, size * 0.012, size * 0.022)

  const title = (meta.title || '').slice(0, 64).toUpperCase()
  const artist = (meta.artist || '').slice(0, 64).toUpperCase()
  g.fillStyle = 'rgba(26, 28, 34, 0.84)'
  if (title) {
    printAround(g, size, title, size * 0.372, { scale: 3.1, most: 0.52 })
  }
  if (artist) {
    printAround(g, size, artist, size * 0.372, { from: Math.PI / 2, scale: 2.1, flip: true, most: 0.52 })
  }
  g.fillStyle = 'rgba(26, 28, 34, 0.46)'
  printAround(g, size, 'COMPACT DISC DIGITAL AUDIO', size * 0.472, { from: 0, scale: 1.0, most: 0.4 })
  return c
}

/**
 * Render the classic jewel-case spine paper strip (neutral dark paper when idle, or subtle
 * artist/title spine lettering when active).
 * @param {{ title?: string, artist?: string }} meta
 * @param {number} [w]
 */
export function renderSpineLabel(meta, w = 96) {
  const h = Math.round(w * 10.5)
  const { c, g } = makeSurface(w, h)
  g.fillStyle = '#191b20'
  g.fillRect(0, 0, w, h)

  // Subtle worn paper grain
  const rand = seeded(`${meta.artist || ''}:${meta.title || ''}:spine`)
  g.fillStyle = 'rgba(255,255,255,0.035)'
  for (let i = 0; i < 60; i++) {
    g.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 14)
  }

  const label = [meta.artist, meta.title].filter(Boolean).join('  ·  ')
  if (label) {
    g.save()
    g.translate(w / 2, h / 2)
    g.rotate(Math.PI / 2)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = 'rgba(220, 224, 232, 0.72)'
    g.font = `600 ${Math.round(w * 0.36)}px "Segoe UI", system-ui, sans-serif`
    g.fillText(label.slice(0, 64), 0, 0, h * 0.84)
    g.restore()
  }
  return c
}

/**
 * Fine micro-hairline scratches map for the jewel case plastic shader (ported from src/art.js).
 * @param {number} [size]
 */
export function renderHairlines(size = 1024) {
  const random = seeded('hairlines')
  const { c, g } = makeSurface(size, size)
  g.fillStyle = 'rgb(128,128,0)'
  g.fillRect(0, 0, size, size)
  for (let k = 0; k < 620; k++) {
    const a = random() * Math.PI * 2
    const len = (random() ** 3 * 0.11 + 0.006) * size
    const x = random() * size
    const y = random() * size
    const bend = (random() - 0.5) * len * 0.5
    g.strokeStyle = `rgba(${Math.round(128 - 127 * Math.sin(a))},${Math.round(128 + 127 * Math.cos(a))},255,${0.12 + random() ** 2 * 0.88})`
    g.lineWidth = 0.5 + random() * 0.75
    g.beginPath()
    g.moveTo(x, y)
    g.quadraticCurveTo(
      x + (Math.cos(a) * len) / 2 - Math.sin(a) * bend,
      y + (Math.sin(a) * len) / 2 + Math.cos(a) * bend,
      x + Math.cos(a) * len,
      y + Math.sin(a) * len
    )
    g.stroke()
  }
  for (let k = 0; k < 240; k++) {
    g.fillStyle = `rgba(128,128,255,${random() * 0.8})`
    g.fillRect(random() * size, random() * size, 1 + random(), 1 + random())
  }
  return c
}
