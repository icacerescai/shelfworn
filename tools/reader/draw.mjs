// The two made-up books of the trial, drawn here from numbers: a manga of 200 pages about a lamp-lighter robot and its
// cat, and a comic of 32 in colour. Nothing in them comes from a published one.
import { Buffer } from 'node:buffer'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

/** @typedef {{ id: string, series: string, number: number, title: string, pages: number, rtl: boolean, at: number }} Volume */
/** @typedef {{ x: number, y: number, w: number, h: number }} Box */
/** @typedef {{ sky: string, far: string, near: string, ground: string, ink: string, robot: string, light: string, cat: string }} Colours */

/** @type {(Volume & { doubles: number[], width: number, height: number })[]} */
export const BOOKS = [
  { id: 'manga', series: 'The Lamp at Kilometre Nine', number: 1, title: 'Night Rounds', pages: 200, rtl: true, at: 0, doubles: [4, 61, 128], width: 1200, height: 1700 },
  { id: 'comic', series: 'Bolt and Biscuit', number: 1, title: 'The Tin Harbour', pages: 32, rtl: false, at: 0, doubles: [13], width: 1300, height: 2000 }
]

/** Always the same numbers from the same seed. @param {number} seed */
function dice(seed) {
  let s = (seed * 2654435761) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** @type {Colours} */
const INK = { sky: '#fff', far: '#ccc', near: '#888', ground: '#fff', ink: '#111', robot: '#fff', light: '#fff', cat: '#111' }
/** @type {Colours[]} */
const PAINTS = [
  { sky: '#f4b860', far: '#d9774b', near: '#8c3f4d', ground: '#5b2a3c', ink: '#24121f', robot: '#8fd0c8', light: '#fff1b8', cat: '#2b1b2e' },
  { sky: '#8ec9dc', far: '#5d9fb8', near: '#2f6f80', ground: '#e6cf9c', ink: '#14252e', robot: '#f2a65a', light: '#fff6d0', cat: '#26323a' },
  { sky: '#2c2f63', far: '#454a8c', near: '#1b1d42', ground: '#6a5a8f', ink: '#0d0e22', robot: '#9be0d2', light: '#ffe58a', cat: '#0f1026' },
  { sky: '#bfe0a8', far: '#7fb685', near: '#3f7f63', ground: '#e9e2b5', ink: '#16301f', robot: '#f08a7a', light: '#fffbe0', cat: '#24402c' }
]

const SAYINGS = [
  ['One more lamp.', 'Then home.'], ['Did you hear', 'the rails sing?'], ['Mind the step,', 'little one.'], ['It was lit', 'when I left it.'], ['Who walks here', 'at this hour?'],
  ['The oil is low.'], ['Meow.'], ['Wait for me!'], ['It smells of rain.'], ['Nine kilometres', 'and not one star.'], ['Hold the ladder.'], ['There. Look.'], ['I remember', 'this door.'],
  ['We are late.'], ['Listen...'], ['Not that way!'], ['A light, far off.'], ['Is it ours?'], ['Up you come.'], ['Good night,', 'number forty.']
]
const NOISES = ['KLANG', 'fshhh', 'TOK TOK', 'whirr', 'CLICK', 'drip', 'VROOM', 'pat pat']

/** Balloons are measured by their letters, so that none goes past its panel. @param {Box} b @param {string[]} lines @param {number} cx @param {number} cy @param {number} size @param {string} ink */
function balloon(b, lines, cx, cy, size, ink) {
  size = Math.min(size, (b.w - 32) / (Math.max(...lines.map((l) => l.length)) * 0.62 + 2))
  const rx = Math.max(...lines.map((l) => l.length)) * size * 0.31 + size
  const ry = lines.length * size * 0.72 + size * 0.7
  const x = Math.min(b.x + b.w - rx - 14, Math.max(b.x + rx + 14, cx))
  const y = Math.max(b.y + ry + 14, cy)
  return `<path d="M${x - size * 0.5} ${y + ry * 0.8} q${size * 0.2} ${size * 1.2} ${-size * 0.7} ${size * 1.9} q${size * 1.5} ${-size * 0.4} ${size * 1.8} ${-size * 1.9}z" fill="#fff" stroke="${ink}" stroke-width="5"/>
<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#fff" stroke="${ink}" stroke-width="5"/><path d="M${x - size * 0.42} ${y + ry * 0.78} l${size * 0.9} 0 l0 ${size * 0.3} l${-size * 0.9} 0z" fill="#fff"/>
${lines.map((l, i) => `<text x="${x}" y="${y + size * (0.34 + (i - (lines.length - 1) / 2) * 1.14)}" font-size="${size}" text-anchor="middle" font-family="Comic Sans MS, Segoe Print, sans-serif" font-weight="700" fill="#111">${l}</text>`).join('')}`
}

/** The robot that lights the lamps. @param {number} x @param {number} y its feet @param {number} h @param {Colours} c @param {number} way 1 or -1 @param {number} mood */
function robot(x, y, h, c, way, mood) {
  const u = h / 10
  const line = `stroke="${c.ink}" stroke-width="${Math.max(3, u * 0.22)}" stroke-linejoin="round" stroke-linecap="round"`
  const eye = mood < 0.7 ? `<circle cx="0.75" cy="-7.4" r="0.42" fill="${c.ink}"/><circle cx="-0.75" cy="-7.4" r="0.42" fill="${c.ink}"/>` : `<path d="M0.3 -7.3 q0.45 -0.6 0.9 0M-1.2 -7.3 q0.45 -0.6 0.9 0" fill="none" stroke="${c.ink}" stroke-width="0.24" stroke-linecap="round"/>`
  return `<g transform="translate(${x} ${y}) scale(${u * way} ${u})"><g ${line.replace(/stroke-width="[^"]*"/, 'stroke-width="0.22"')} fill="${c.robot}">
<path d="M-1 -2.4 L-1.2 -0.2 L-2 0 L-0.4 0 L-0.3 -2.4z M0.3 -2.4 L0.4 0 L2 0 L1.2 -0.2 L1 -2.4z"/>
<path d="M-1.9 -5 q-1.5 1 -1.3 2.4" fill="none" stroke-width="0.6"/><path d="M1.9 -5 q1.4 -0.4 1.9 -1.9" fill="none" stroke-width="0.6"/>
<path d="M3.8 -0.6 L3.8 -9.4" fill="none" stroke-width="0.3"/><path d="M3.1 -9.4 h1.4 l0.4 -1.5 h-2.2z" fill="${c.light}"/>
<rect x="-2" y="-5.6" width="4" height="3.4" rx="0.8"/><rect x="-2.4" y="-9.2" width="4.8" height="3.5" rx="1.5"/><path d="M0 -9.2 v-1" fill="none"/><circle cx="0" cy="-10.4" r="0.32"/></g>${eye}<path d="M-0.5 -6.5 q0.5 ${mood < 0.4 ? -0.35 : 0.4} 1 0" fill="none" stroke="${c.ink}" stroke-width="0.2" stroke-linecap="round"/></g>`
}
/** Its cat. @param {number} x @param {number} y @param {number} h @param {Colours} c @param {number} way */
const cat = (x, y, h, c, way) => `<g transform="translate(${x} ${y}) scale(${(h / 10) * way} ${h / 10})"><path d="M-3 0 Q-4.6 -5 -1 -5.6 L-1.6 -9.4 L0 -8.2 L1.8 -8.2 L3.3 -9.4 L3 -5.4 Q3.6 -2 2.6 0z" fill="${c.cat}" stroke="#fff" stroke-width="0.35"/><path d="M-3.2 -0.6 Q-7.6 -0.6 -6.4 -5.4" fill="none" stroke="${c.cat}" stroke-width="1.1" stroke-linecap="round"/><circle cx="0" cy="-6.6" r="0.6" fill="#fff"/><circle cx="1.9" cy="-6.6" r="0.6" fill="#fff"/></g>`

/** What is behind them. @param {Box} b @param {number} kind @param {() => number} r @param {Colours} c */
function place(b, kind, r, c) {
  const { x, y, w, h } = b
  const floor = y + h * (0.74 + r() * 0.12)
  const out = [`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c.sky}"/>`]
  const line = `stroke="${c.ink}" stroke-width="4"`
  if (kind === 0) { // a town at night
    out.push(`<circle cx="${x + w * (0.2 + r() * 0.6)}" cy="${y + h * 0.22}" r="${Math.min(w, h) * 0.11}" fill="${c.light}" ${line}/>`)
    for (const [fill, tall] of /** @type {[string, number][]} */ ([[c.far, 0.62], [c.near, 0.4]])) {
      for (let at = x - 20; at < x + w;) {
        const wide = 60 + r() * 130
        const high = h * tall * (0.5 + r() * 0.6)
        out.push(`<path d="M${at} ${floor} v${-high} l${wide / 2} ${-wide * 0.3 * r()} l${wide / 2} ${wide * 0.2} V${floor}z" fill="${fill}" ${line}/>`)
        for (let k = 0; k < 4; k++) if (r() < 0.6) out.push(`<rect x="${at + wide * (0.2 + 0.4 * (k % 2))}" y="${floor - high * (0.75 - 0.3 * (k >> 1))}" width="${wide * 0.18}" height="${wide * 0.24}" fill="${c.light}" ${line}/>`)
        at += wide
      }
    }
  } else if (kind === 1) { // hills and rails
    for (const [fill, high] of /** @type {[string, number][]} */ ([[c.far, 0.5], [c.near, 0.26]])) out.push(`<path d="M${x} ${floor} V${floor - h * high * r()} C${x + w * 0.3} ${floor - h * high * 1.5} ${x + w * 0.5} ${floor - h * high * 0.2} ${x + w} ${floor - h * high * (0.6 + r() * 0.5)} V${floor}z" fill="${fill}" ${line}/>`)
  } else if (kind === 2) { // the sea
    for (let k = 0; k < 7; k++) out.push(`<path d="M${x} ${floor - h * 0.34 + k * h * 0.06} q${w / 8} ${-18 - r() * 16} ${w / 4} 0 t${w / 4} 0 t${w / 4} 0 t${w / 4} 0 V${floor + 4} H${x}z" fill="${k % 2 ? c.far : c.near}" ${line}/>`)
  } else if (kind === 3) { // speed
    const [cx, cy] = [x + w * (0.3 + r() * 0.4), y + h * 0.5]
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c.light}"/>`)
    for (let k = 0; k < 90; k++) {
      const a = (k / 90) * Math.PI * 2 + r() * 0.05
      const from = Math.min(w, h) * (0.36 + r() * 0.2)
      const wide = 0.006 + r() * 0.016
      const far = w + h
      out.push(`<path d="M${cx + Math.cos(a) * from} ${cy + Math.sin(a) * from} L${cx + Math.cos(a - wide) * far} ${cy + Math.sin(a - wide) * far} L${cx + Math.cos(a + wide) * far} ${cy + Math.sin(a + wide) * far}z" fill="${c.ink}"/>`)
    }
    return { art: out.join(''), floor: y + h * 0.92 }
  } else { // rain on a wall
    for (let row = 0, at = y; at < floor; row++, at += 46) for (let across = x - (row % 2) * 60; across < x + w; across += 120) out.push(`<rect x="${across}" y="${at}" width="120" height="46" fill="${r() < 0.3 ? c.near : c.far}" ${line}/>`)
    for (let k = 0; k < 60; k++) {
      const [rx, ry] = [x + r() * w, y + r() * h]
      out.push(`<path d="M${rx} ${ry} l-14 60" stroke="${c.light}" stroke-width="4"/>`)
    }
  }
  out.push(`<rect x="${x}" y="${floor}" width="${w}" height="${y + h - floor + 2}" fill="${c.ground}" ${line}/>`)
  if (kind === 1) for (let k = 0; k < 12; k++) out.push(`<path d="M${x + (k / 11) * w} ${floor} l-24 ${y + h - floor}" ${line}/>`)
  return { art: out.join(''), floor: floor + (y + h - floor) * 0.55 }
}

/** Cuts a page into panels, as many times as it can take. @param {Box} b @param {() => number} r @param {number} deep @param {boolean} rtl @returns {Box[]} */
function cut(b, r, deep, rtl) {
  if (!deep || (b.w < 560 && b.h < 620)) return [b]
  const down = b.h > b.w * (0.8 + r() * 0.5)
  const at = 0.36 + r() * 0.28
  const gap = down ? 26 : 18
  /** @type {[Box, Box]} */
  const two = down
    ? [{ ...b, h: b.h * at - gap / 2 }, { ...b, y: b.y + b.h * at + gap / 2, h: b.h * (1 - at) - gap / 2 }]
    : [{ ...b, w: b.w * at - gap / 2 }, { ...b, x: b.x + b.w * at + gap / 2, w: b.w * (1 - at) - gap / 2 }]
  if (!down && rtl) two.reverse()
  return two.flatMap((half) => cut(half, r, deep - 1, rtl))
}

/** One panel with what happens in it. @param {Box} b @param {() => number} r @param {Colours} c @param {number} n */
function panel(b, r, c, n) {
  const id = `p${n}`
  const { art, floor } = place(b, Math.floor(r() * 5), r, c)
  const tall = Math.min(b.h * 0.62, b.w * 0.75)
  const way = r() < 0.5 ? 1 : -1
  const at = b.x + b.w * (way > 0 ? 0.3 : 0.7)
  const who = r()
  const people = who < 0.75 ? robot(at, floor, tall, c, way, r()) + (r() < 0.6 ? cat(at + way * tall * 0.75, floor + 6, tall * 0.34, c, -way) : '') : cat(at, floor, tall * 0.8, c, way)
  const size = Math.max(30, Math.min(46, b.w / 13))
  const says = r() < 0.72 ? balloon(b, SAYINGS[Math.floor(r() * SAYINGS.length)], b.x + b.w * (way > 0 ? 0.66 : 0.34), b.y + b.h * 0.14, size, c.ink) : ''
  const noise = r() < 0.22 ? `<text x="${b.x + b.w * 0.5}" y="${b.y + b.h * 0.9}" text-anchor="middle" font-family="Impact, sans-serif" font-size="${Math.min(150, b.w / 5)}" fill="#fff" stroke="${c.ink}" stroke-width="9" paint-order="stroke" transform="rotate(${-10 + r() * 20} ${b.x + b.w / 2} ${b.y + b.h * 0.85})">${NOISES[Math.floor(r() * NOISES.length)]}</text>` : ''
  return `<clipPath id="${id}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/></clipPath><g clip-path="url(#${id})">${art}${people}${noise}${says}</g><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="${c.ink}" stroke-width="9"/>`
}

/** How far apart the dots of a grey are, in pixels, and how large each is. @type {Map<number, [number, number]>} */
const TONES = new Map([[0xcc, [11, 2.7]], [0x88, [11, 4.2]]])
/** Prints the greys as dots, as a manga is. @param {Buffer} pixels one byte each @param {number} width */
function dots(pixels, width) {
  const greys = Uint8Array.from(pixels)
  for (let i = 0; i < pixels.length; i++) {
    const tone = TONES.get(pixels[i])
    // Between two inks there are greys too, and those are no tone.
    if (!tone || (greys[i - 1] !== greys[i] && greys[i + 1] !== greys[i])) continue
    const [apart, size] = tone
    const [x, y] = [i % width, Math.floor(i / width)]
    const across = (((x + y) * Math.SQRT1_2) % apart) - apart / 2
    const down = ((((x - y) * Math.SQRT1_2) % apart) + apart) % apart - apart / 2
    pixels[i] = 34 + 221 * Math.min(1, Math.max(0, Math.hypot(across, down) - size + 0.5))
  }
  return pixels
}

/** One page, as an SVG. @param {typeof BOOKS[number]} book @param {number} n */
export function pageOf(book, n) {
  const r = dice(n + (book.rtl ? 1 : 5000))
  const double = book.doubles.includes(n)
  const [w, h] = [book.width * (double ? 2 : 1), book.height]
  const c = book.rtl && n > 0 ? INK : PAINTS[book.rtl ? 2 : Math.floor(n / 4) % PAINTS.length]
  /** @type {Box} */
  const all = { x: 0, y: 0, w, h }
  const label = (/** @type {number} */ x) => `<text x="${x}" y="${h - 26}" text-anchor="middle" font-family="Georgia, serif" font-size="38" fill="#111">${n + 1}</text>`
  let inside
  if (n === 0) {
    const { art, floor } = place(all, book.rtl ? 0 : 2, r, c)
    const words = book.series.split(' ')
    const half = Math.ceil(words.length / 2)
    inside = `${art}${robot(w * 0.42, floor, h * 0.5, c, 1, 0.8)}${cat(w * 0.72, floor + 30, h * 0.17, c, -1)}${[words.slice(0, half), words.slice(half)].map((line, i) => `<text x="${w / 2}" y="${h * 0.12 + i * 150}" text-anchor="middle" font-family="Impact, sans-serif" font-size="140" fill="${c.light}" stroke="${c.ink}" stroke-width="18" paint-order="stroke">${line.join(' ')}</text>`).join('')}<text x="${w / 2}" y="${h - 70}" text-anchor="middle" font-family="Georgia, serif" font-size="54" fill="${c.light}">${book.title} · ${book.number}</text>`
  } else if (double) {
    const { art, floor } = place(all, n % 3, r, c)
    inside = `${art}${robot(w * 0.3, floor, h * 0.62, c, 1, 0.8)}${cat(w * 0.62, floor + 20, h * 0.24, c, -1)}${balloon({ ...all, x: w * 0.55, w: w * 0.45 }, ['All of it, lit.', 'Every last one.'], w * 0.78, h * 0.16, 64, c.ink)}`
  } else if (n === book.pages - 1) {
    const { art, floor } = place({ x: 160, y: 420, w: w - 320, h: h - 900 }, 1, r, c)
    inside = `<rect width="${w}" height="${h}" fill="#fff"/><g>${art}${robot(w * 0.45, floor, h * 0.26, c, -1, 0.9)}${cat(w * 0.66, floor, h * 0.1, c, -1)}</g><text x="${w / 2}" y="${h - 260}" text-anchor="middle" font-family="Georgia, serif" font-size="90" fill="#111">The end</text>${label(w / 2)}`
  } else {
    const edge = 74
    const panels = cut({ x: edge, y: edge, w: w - edge * 2, h: h - edge * 2 - 30 }, r, 2 + Math.floor(r() * 2), book.rtl)
    inside = `<rect width="${w}" height="${h}" fill="${book.rtl ? '#fff' : '#fdf8ea'}"/>${panels.map((b, i) => panel(b, r, c, i)).join('')}${label(w / 2)}`
  }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inside}</svg>`, width: w, height: h }
}

export const nameOf = (/** @type {string} */ id, /** @type {number} */ n) => `${id}/${String(n).padStart(3, '0')}.webp`

/** Draws the pages that are missing in a folder. @param {string} to @returns {Promise<number>} how many were drawn */
export async function drawBooks(to) {
  const all = BOOKS.flatMap((book) => Array.from({ length: book.pages }, (_, n) => ({ book, n })))
  await Promise.all(BOOKS.map(({ id }) => mkdir(join(to, id), { recursive: true })))
  let drawn = 0
  const hand = async () => {
    for (let next = all.shift(); next; next = all.shift()) {
      const file = join(to, nameOf(next.book.id, next.n))
      if (await stat(file).catch(() => null)) continue
      const { svg, width, height } = pageOf(next.book, next.n)
      const drawnPage = sharp(Buffer.from(svg))
      const printed = next.book.rtl && next.n
        ? sharp(dots(await drawnPage.flatten({ background: '#fff' }).toColourspace('b-w').raw().toBuffer(), width), { raw: { width, height, channels: 1 } })
        : drawnPage
      await writeFile(file, await printed.webp({ quality: 42, effort: 3 }).toBuffer())
      drawn++
    }
  }
  await Promise.all(Array.from({ length: Math.max(2, Math.min(6, availableParallelism() >> 1)) }, hand))
  return drawn
}
