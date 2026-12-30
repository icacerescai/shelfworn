// node web/tools/comics.mjs: draws the website's three made-up sample volumes (two manga, one comic):
// front covers from tools/volume/artwork.js and 15 art-directed interior sample pages (5 per volume)
// with three distinct worlds/casts, guaranteed non-overlapping balloons/faces/SFX, and phone-legible lettering.
// Uses software rendering only (never GPU).
import '../../tools/own-folder.mjs'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'

const WEB = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(WEB, '../..')
const COVERS_DIR = join(ROOT, 'web/comics/covers')
const PAGES_DIR = join(ROOT, 'web/comics/pages')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
/** @type {Record<string, string>} */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' }

/** @typedef {{ x: number, y: number, w: number, h: number }} Box */
/** @typedef {{ svg: string, box: Box }} Placed */
/** @typedef {{ svg: string, head: Box }} Actor */
/** @typedef {{ sky: string, far: string, near: string, ground: string, ink: string, accent: string, light: string, paper: string }} Palette */

const FONT = 'Segoe UI, Trebuchet MS, Arial, sans-serif'
const SFX_FONT = 'Impact, Arial Black, sans-serif'

/** Halftone dots matching tools/reader/draw.mjs for crisp B&W manga screentone. @type {Map<number, [number, number]>} */
const TONES = new Map([[0xcc, [11, 2.7]], [0x88, [11, 4.2]]])
/** @param {Buffer} pixels @param {number} width */
function mangaDots(pixels, width) {
  const greys = Uint8Array.from(pixels)
  for (let i = 0; i < pixels.length; i++) {
    const tone = TONES.get(pixels[i])
    if (!tone || (greys[i - 1] !== greys[i] && greys[i + 1] !== greys[i])) continue
    const [apart, size] = tone
    const [x, y] = [i % width, (i / width) | 0]
    const row = Math.floor(y / apart)
    const [dx, dy] = [((x + (row % 2) * (apart / 2)) % apart) - apart / 2, (y % apart) - apart / 2]
    pixels[i] = dx * dx + dy * dy < size * size ? 0x20 : 0xff
  }
  return pixels
}

/** @param {Box} a @param {Box} b @param {number} [pad] */
function overlaps(a, b, pad = 0) {
  return a.x - pad < b.x + b.w && a.x + a.w + pad > b.x && a.y - pad < b.y + b.h && a.y + a.h + pad > b.y
}

/** @param {Box} inner @param {Box} outer @param {number} pad */
function fitsInside(inner, outer, pad) {
  return inner.x >= outer.x + pad && inner.y >= outer.y + pad && inner.x + inner.w <= outer.x + outer.w - pad && inner.y + inner.h <= outer.y + outer.h - pad
}

/** @param {string} s */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// --- Lettering primitives (guaranteed phone-legible >= 40 px and clamped inside panel) --------------------

/**
 * Draws a crisp rounded-oval comic/manga speech balloon with generous padding so corner letters never touch the stroke.
 * @param {Box} b panel box
 * @param {string[]} lines 1-2 short lines
 * @param {'left' | 'right' | 'center'} side horizontal anchor
 * @param {{ size?: number, yFrac?: number, tailX?: number, ink?: string }} [opts]
 * @returns {Placed}
 */
function balloon(b, lines, side, opts = {}) {
  const ink = opts.ink ?? '#111'
  const size = opts.size ?? 42
  const maxChars = Math.max(...lines.map((l) => l.length))
  const pad = 16
  const w = Math.min(b.w - pad * 2, Math.max(196, Math.round(maxChars * size * 0.56 + 68)))
  const h = Math.round(lines.length * size * 1.2 + 44)
  const rad = Math.min(Math.round(h * 0.48), 54)
  const rx = w / 2
  const ry = h / 2
  const rawX = side === 'left' ? b.x + pad + rx : side === 'right' ? b.x + b.w - pad - rx : b.x + b.w * 0.5
  const x = Math.min(b.x + b.w - rx - pad, Math.max(b.x + rx + pad, rawX))
  const rawY = b.y + Math.max(pad + ry, b.h * (opts.yFrac ?? 0.16))
  const y = Math.min(b.y + b.h - ry - pad - size * 0.52, Math.max(b.y + ry + pad, rawY))
  const tailTarget = opts.tailX ?? (side === 'left' ? x + rx * 0.25 : side === 'right' ? x - rx * 0.25 : x)
  const dir = tailTarget >= x ? 1 : -1
  const tx0 = x + dir * Math.min(rx * 0.34, 42)
  const tipX = Math.max(b.x + pad, Math.min(b.x + b.w - pad, tx0 + dir * 20))
  const tipY = Math.min(b.y + b.h - pad, y + ry + size * 0.44)
  const svg = `<path d="M${tx0 - 14} ${y + ry - 8} Q${tx0} ${y + ry + 10} ${tipX} ${tipY} Q${tx0 + 18} ${y + ry + 6} ${tx0 + 16} ${y + ry - 8} Z" fill="#fff" stroke="${ink}" stroke-width="5" stroke-linejoin="round"/>
<rect x="${x - rx}" y="${y - ry}" width="${w}" height="${h}" rx="${rad}" ry="${rad}" fill="#fff" stroke="${ink}" stroke-width="5"/>
<path d="M${tx0 - 12} ${y + ry - 10} L${tx0 + 14} ${y + ry - 10} L${tx0 + 13} ${y + ry + 2} L${tx0 - 11} ${y + ry + 2} Z" fill="#fff"/>
${lines.map((l, i) => `<text x="${x}" y="${y + size * (0.34 + (i - (lines.length - 1) / 2) * 1.18)}" font-size="${size}" text-anchor="middle" font-family="${FONT}" font-weight="700" fill="#111">${esc(l)}</text>`).join('')}`
  return {
    svg,
    box: { x: x - rx, y: y - ry, w, h: Math.max(h, tipY - (y - ry)) }
  }
}

/**
 * Draws a flat narrative caption box (used in comics and quiet manga openings).
 * Throws if text would overflow the panel width instead of silently clipping.
 * @param {Box} b panel box
 * @param {string[]} lines
 * @param {'tl' | 'tr' | 'bl' | 'br'} corner
 * @param {{ size?: number, bg?: string, ink?: string, text?: string }} [opts]
 * @returns {Placed}
 */
function caption(b, lines, corner, opts = {}) {
  const size = opts.size ?? 44
  const bg = opts.bg ?? '#f8e38a'
  const ink = opts.ink ?? '#151926'
  const text = opts.text ?? '#151926'
  const maxChars = Math.max(...lines.map((l) => l.length))
  const pad = 18
  const neededW = Math.round(maxChars * size * 0.67 + 52)
  if (neededW > b.w - pad * 2) {
    throw new Error(`Caption "${lines.join(' / ')}" (${neededW}px) exceeds panel inner width (${b.w - pad * 2}px)`)
  }
  const w = Math.max(220, neededW)
  const h = Math.round(lines.length * size * 1.24 + 34)
  const x = corner.endsWith('r') ? b.x + b.w - pad - w : b.x + pad
  const y = corner.startsWith('b') ? b.y + b.h - pad - h : b.y + pad
  const svg = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${bg}" stroke="${ink}" stroke-width="5"/>
${lines.map((l, i) => `<text x="${x + 24}" y="${y + 20 + size * (0.86 + i * 1.22)}" font-size="${size}" text-anchor="start" font-family="${FONT}" font-weight="700" fill="${text}">${esc(l)}</text>`).join('')}`
  return { svg, box: { x, y, w, h } }
}

/**
 * Draws bold outlined sound-effect lettering strictly inside the panel with margin.
 * @param {Box} b
 * @param {string} word
 * @param {'tl' | 'tr' | 'bl' | 'br' | 'tc' | 'bc'} anchor
 * @param {{ size?: number, rot?: number, fill?: string, ink?: string }} [opts]
 * @returns {Placed}
 */
function sfx(b, word, anchor, opts = {}) {
  const size = opts.size ?? 70
  const rot = opts.rot ?? -5
  const fill = opts.fill ?? '#fff'
  const ink = opts.ink ?? '#111'
  const pad = 26
  const estW = word.length * size * 0.54 + 28
  const estH = size * 1.05 + 16
  let cx = b.x + b.w * 0.5
  let cy = b.y + b.h * 0.5
  if (anchor.endsWith('l')) cx = b.x + pad + estW * 0.5
  if (anchor.endsWith('r')) cx = b.x + b.w - pad - estW * 0.5
  if (anchor.startsWith('t')) cy = b.y + pad + estH * 0.5
  if (anchor.startsWith('b')) cy = b.y + b.h - pad - estH * 0.5
  cx = Math.max(b.x + pad + estW * 0.5, Math.min(b.x + b.w - pad - estW * 0.5, cx))
  cy = Math.max(b.y + pad + estH * 0.5, Math.min(b.y + b.h - pad - estH * 0.5, cy))
  const svg = `<text x="${cx}" y="${cy + size * 0.34}" text-anchor="middle" font-family="${SFX_FONT}" font-size="${size}" letter-spacing="3" fill="${fill}" stroke="${ink}" stroke-width="11" stroke-linejoin="round" paint-order="stroke" transform="rotate(${rot} ${cx} ${cy})">${esc(word)}</text>`
  return { svg, box: { x: cx - estW * 0.5, y: cy - estH * 0.5, w: estW, h: estH } }
}

// --- Characters (each returns { svg, head } so collision checker guarantees clear faces) -------------------

/**
 * Manga 1 (SOLAR KILN): Ren, the young ceramic potter in a knotted head-towel & linen apron.
 * @param {number} x @param {number} y feet @param {number} h @param {1 | -1} way @param {'paddle' | 'bowl' | 'rest' | 'tongs'} pose @param {'calm' | 'happy' | 'focus'} mood
 * @returns {Actor}
 */
function potter(x, y, h, way, pose, mood) {
  const u = h / 10
  const ink = '#111'
  const brow = mood === 'focus'
    ? `<path d="M-1.2 -8.2 L-0.3 -7.9 M0.3 -7.9 L1.2 -8.2" stroke="${ink}" stroke-width="0.24" stroke-linecap="round"/>`
    : `<path d="M-1.2 -8.3 q0.45 -0.25 0.9 0 M0.3 -8.3 q0.45 -0.25 0.9 0" fill="none" stroke="${ink}" stroke-width="0.2" stroke-linecap="round"/>`
  const eyes = mood === 'happy'
    ? `<path d="M-1.15 -7.5 q0.4 -0.45 0.8 0 M0.35 -7.5 q0.4 -0.45 0.8 0" fill="none" stroke="${ink}" stroke-width="0.24" stroke-linecap="round"/>`
    : `<circle cx="-0.75" cy="-7.45" r="0.28" fill="${ink}"/><circle cx="0.75" cy="-7.45" r="0.28" fill="${ink}"/>`
  const mouth = mood === 'happy'
    ? `<path d="M-0.45 -6.55 q0.45 0.45 0.9 0" fill="none" stroke="${ink}" stroke-width="0.2" stroke-linecap="round"/>`
    : `<path d="M-0.38 -6.55 L0.38 -6.55" stroke="${ink}" stroke-width="0.2" stroke-linecap="round"/>`
  let prop = ''
  if (pose === 'paddle') {
    prop = `<path d="M2.2 -3.6 L4.1 -7.6" stroke="${ink}" stroke-width="0.34" stroke-linecap="round"/><rect x="3.5" y="-9.2" width="1.2" height="1.9" rx="0.25" transform="rotate(24 4.1 -8.2)" fill="#ccc" stroke="${ink}" stroke-width="0.24"/>`
  } else if (pose === 'bowl') {
    prop = `<path d="M1.3 -4.6 Q2.4 -3.2 3.5 -4.6 Z" fill="#888" stroke="${ink}" stroke-width="0.24"/><path d="M1.4 -4.6 L3.4 -4.6" stroke="${ink}" stroke-width="0.24"/><path d="M2.0 -5.2 q0.2 -0.6 -0.1 -1.1 M2.7 -5.3 q0.25 -0.6 0 -1.2" fill="none" stroke="${ink}" stroke-width="0.16" stroke-linecap="round"/>`
  } else if (pose === 'tongs') {
    prop = `<path d="M1.9 -4.5 L4.1 -4.9 M1.9 -4.1 L4.1 -4.2" stroke="${ink}" stroke-width="0.22" stroke-linecap="round"/><path d="M3.7 -4.6 Q4.5 -3.7 5.2 -4.6 Z" fill="#ccc" stroke="${ink}" stroke-width="0.22"/>`
  }
  const svg = `<g transform="translate(${x} ${y}) scale(${u * way} ${u})">
    <!-- legs & boots -->
    <path d="M-1.1 -2.3 L-1.2 0 L-0.2 0 L-0.1 -2.3 Z M0.2 -2.3 L0.3 0 L1.3 0 L1.2 -2.3 Z" fill="#111"/>
    <!-- tunic & work apron -->
    <path d="M-2.2 -5.8 L2.2 -5.8 L2.5 -2.2 L-2.5 -2.2 Z" fill="#fff" stroke="${ink}" stroke-width="0.24" stroke-linejoin="round"/>
    <path d="M-1.5 -5.5 L1.5 -5.5 L1.7 -2.0 L-1.7 -2.0 Z" fill="#ccc" stroke="${ink}" stroke-width="0.22"/>
    <path d="M-2.2 -4.0 L2.2 -4.0" stroke="${ink}" stroke-width="0.26"/>
    <!-- arms -->
    <path d="M-2.1 -5.4 Q-3.0 -4.2 -2.1 -3.3" fill="none" stroke="${ink}" stroke-width="0.46" stroke-linecap="round"/>
    <path d="M2.1 -5.4 Q2.9 -4.6 ${pose === 'rest' ? '2.2 -3.3' : '2.4 -4.3'}" fill="none" stroke="${ink}" stroke-width="0.46" stroke-linecap="round"/>
    <!-- neck & head -->
    <rect x="-0.55" y="-6.2" width="1.1" height="0.65" fill="#fff" stroke="${ink}" stroke-width="0.2"/>
    <ellipse cx="0" cy="-7.6" rx="1.95" ry="1.85" fill="#fff" stroke="${ink}" stroke-width="0.24"/>
    <!-- spiky dark hair & knotted potter's head-towel (hachimaki) -->
    <path d="M-2.0 -8.0 Q-2.1 -9.9 0 -9.9 Q2.1 -9.9 2.0 -8.0 Q1.0 -8.6 0 -8.5 Q-1.0 -8.6 -2.0 -8.0 Z" fill="#111"/>
    <path d="M-2.0 -8.3 Q0 -8.7 2.0 -8.3 L1.9 -7.85 Q0 -8.25 -1.9 -7.85 Z" fill="#fff" stroke="${ink}" stroke-width="0.18"/>
    <path d="M-1.9 -8.2 L-2.9 -8.6 M-1.9 -8.0 L-2.8 -7.7" stroke="${ink}" stroke-width="0.28" stroke-linecap="round"/>
    ${brow}${eyes}${mouth}${prop}
  </g>`
  return {
    svg,
    head: { x: x - u * 2.5, y: y - u * 10.1, w: u * 5.0, h: u * 4.2 }
  }
}

/**
 * Manga 1 companion: perched desert crow.
 * @param {number} x @param {number} y feet @param {number} h @param {1 | -1} way
 * @returns {Actor}
 */
function crow(x, y, h, way) {
  const u = h / 10
  const svg = `<g transform="translate(${x} ${y}) scale(${u * way} ${u})">
    <path d="M-0.7 -1.6 L-0.9 0 M0.6 -1.6 L0.9 0" stroke="#111" stroke-width="0.34" stroke-linecap="round"/>
    <path d="M-3.8 -2.8 Q-2.2 -5.8 0.8 -6.6 Q2.2 -8.6 3.5 -8.0 L5.0 -7.3 L3.6 -6.6 Q3.4 -4.2 1.2 -2.2 L-2.6 -1.4 L-4.8 -0.6 Z" fill="#111" stroke="#fff" stroke-width="0.25" stroke-linejoin="round"/>
    <circle cx="2.7" cy="-7.4" r="0.45" fill="#fff"/><circle cx="2.8" cy="-7.4" r="0.2" fill="#111"/>
  </g>`
  return {
    svg,
    head: { x: x - u * 3.8, y: y - u * 9.0, w: u * 8.6, h: u * 5.0 }
  }
}

/**
 * Manga 2 (KIRI NO MACHI): the lamp-lighter robot from tools/reader/draw.mjs, crisp & expressive.
 * @param {number} x @param {number} y feet @param {number} h @param {1 | -1} way @param {'calm' | 'happy' | 'wonder'} mood @param {boolean} [pole]
 * @returns {Actor}
 */
function robot(x, y, h, way, mood, pole = true) {
  const u = h / 10
  const ink = '#111'
  const eye = mood === 'happy'
    ? `<path d="M0.3 -7.3 q0.45 -0.6 0.9 0 M-1.2 -7.3 q0.45 -0.6 0.9 0" fill="none" stroke="${ink}" stroke-width="0.25" stroke-linecap="round"/>`
    : `<circle cx="0.75" cy="-7.4" r="0.42" fill="${ink}"/><circle cx="-0.75" cy="-7.4" r="0.42" fill="${ink}"/>`
  const mouth = mood === 'wonder'
    ? `<circle cx="0" cy="-6.4" r="0.34" fill="none" stroke="${ink}" stroke-width="0.22"/>`
    : `<path d="M-0.55 -6.5 q0.55 ${mood === 'happy' ? '0.45' : '0.18'} 1.1 0" fill="none" stroke="${ink}" stroke-width="0.22" stroke-linecap="round"/>`
  const lanternPole = pole
    ? `<path d="M3.6 -0.5 L3.6 -9.3" fill="none" stroke="${ink}" stroke-width="0.32" stroke-linecap="round"/>
       <path d="M2.85 -9.3 h1.5 l0.45 -1.45 h-2.4 z" fill="#fff" stroke="${ink}" stroke-width="0.24" stroke-linejoin="round"/>
       <circle cx="3.6" cy="-10.05" r="0.35" fill="#111"/>`
    : ''
  const svg = `<g transform="translate(${x} ${y}) scale(${u * way} ${u})">
    <g stroke="${ink}" stroke-width="0.24" stroke-linejoin="round" stroke-linecap="round" fill="#fff">
      <path d="M-1 -2.4 L-1.2 -0.2 L-2 0 L-0.4 0 L-0.3 -2.4 Z M0.3 -2.4 L0.4 0 L2 0 L1.2 -0.2 L1 -2.4 Z"/>
      <path d="M-1.9 -5 q-1.4 0.9 -1.2 2.2" fill="none" stroke-width="0.56"/>
      <path d="M1.9 -5 q1.3 -0.4 1.7 -1.8" fill="none" stroke-width="0.56"/>
      ${lanternPole}
      <rect x="-2" y="-5.6" width="4" height="3.4" rx="0.8"/>
      <rect x="-2.4" y="-9.2" width="4.8" height="3.5" rx="1.4"/>
      <path d="M0 -9.2 v-0.9" fill="none"/>
      <circle cx="0" cy="-10.35" r="0.32"/>
    </g>${eye}${mouth}
  </g>`
  return {
    svg,
    head: { x: x - u * 2.8, y: y - u * 10.7, w: u * 5.8, h: u * 5.2 }
  }
}

/**
 * Manga 2 companion: the black cat from tools/reader/draw.mjs.
 * @param {number} x @param {number} y @param {number} h @param {1 | -1} way
 * @returns {Actor}
 */
function cat(x, y, h, way) {
  const u = h / 10
  const svg = `<g transform="translate(${x} ${y}) scale(${u * way} ${u})">
    <path d="M-3 0 Q-4.6 -5 -1 -5.6 L-1.6 -9.4 L0 -8.2 L1.8 -8.2 L3.3 -9.4 L3 -5.4 Q3.6 -2 2.6 0 Z" fill="#111" stroke="#fff" stroke-width="0.32"/>
    <path d="M-3.2 -0.6 Q-7.2 -0.6 -6.2 -5.2" fill="none" stroke="#111" stroke-width="1.05" stroke-linecap="round"/>
    <circle cx="0" cy="-6.6" r="0.62" fill="#fff"/><circle cx="1.9" cy="-6.6" r="0.62" fill="#fff"/>
    <circle cx="0.1" cy="-6.6" r="0.22" fill="#111"/><circle cx="2.0" cy="-6.6" r="0.22" fill="#111"/>
  </g>`
  return {
    svg,
    head: { x: x - u * 3.8, y: y - u * 9.6, w: u * 7.6, h: u * 4.8 }
  }
}

/**
 * Comic 3 (ORBITAL DRIFT): Captain Astrid in crisp cel-shaded space flight suit & clear visor.
 * @param {number} x @param {number} y waist/feet @param {number} h @param {1 | -1} way @param {'calm' | 'happy' | 'focus'} mood
 * @returns {Actor}
 */
function astrid(x, y, h, way, mood) {
  const u = h / 10
  const ink = '#131a2b'
  const eyes = mood === 'happy'
    ? `<path d="M-1.0 -7.2 q0.35 -0.4 0.7 0 M0.4 -7.2 q0.35 -0.4 0.7 0" fill="none" stroke="${ink}" stroke-width="0.24" stroke-linecap="round"/>`
    : `<circle cx="-0.65" cy="-7.25" r="0.28" fill="${ink}"/><circle cx="0.75" cy="-7.25" r="0.28" fill="${ink}"/>`
  const mouth = mood === 'focus'
    ? `<path d="M-0.3 -6.3 L0.45 -6.3" stroke="${ink}" stroke-width="0.2" stroke-linecap="round"/>`
    : `<path d="M-0.4 -6.35 q0.45 0.4 0.9 0" fill="none" stroke="${ink}" stroke-width="0.22" stroke-linecap="round"/>`
  const svg = `<g transform="translate(${x} ${y}) scale(${u * way} ${u})">
    <!-- flight suit torso -->
    <path d="M-2.8 0 L-2.4 -4.8 L2.4 -4.8 L2.8 0 Z" fill="#f3ebd8" stroke="${ink}" stroke-width="0.26" stroke-linejoin="round"/>
    <path d="M-1.2 -4.8 L1.2 -4.8 L1.5 -2.2 L-1.5 -2.2 Z" fill="#e6493e" stroke="${ink}" stroke-width="0.22"/>
    <rect x="-0.85" y="-3.9" width="1.7" height="0.85" rx="0.2" fill="#f5b82e" stroke="${ink}" stroke-width="0.18"/>
    <!-- collar ring -->
    <ellipse cx="0" cy="-4.9" rx="2.1" ry="0.55" fill="#4fb3bf" stroke="${ink}" stroke-width="0.22"/>
    <!-- glass helmet back & face -->
    <circle cx="0" cy="-7.35" r="2.65" fill="#cfe9f5" fill-opacity="0.32" stroke="${ink}" stroke-width="0.26"/>
    <ellipse cx="0" cy="-7.2" rx="1.75" ry="1.8" fill="#f9d8bc" stroke="${ink}" stroke-width="0.22"/>
    <!-- auburn bob hair -->
    <path d="M-1.85 -7.5 Q-1.9 -9.4 0.1 -9.3 Q1.9 -9.2 1.85 -7.4 Q1.0 -8.2 -0.3 -8.1 Q-1.2 -8.0 -1.85 -7.5 Z" fill="#9c3c28" stroke="${ink}" stroke-width="0.2"/>
    ${eyes}${mouth}
    <!-- visor shine -->
    <path d="M-1.6 -8.8 Q-0.4 -9.5 0.9 -9.0" fill="none" stroke="#fff" stroke-width="0.32" stroke-linecap="round" opacity="0.8"/>
  </g>`
  return {
    svg,
    head: { x: x - u * 2.9, y: y - u * 10.2, w: u * 5.8, h: u * 5.4 }
  }
}

/**
 * Comic 3 companion: Biscuit, brass-and-teal floating orbiter drone.
 * @param {number} x @param {number} y center @param {number} r radius @param {1 | -1} way
 * @returns {Actor}
 */
function drone(x, y, r, way) {
  const ink = '#131a2b'
  const svg = `<g transform="translate(${x} ${y}) scale(${way} 1)">
    <path d="M0 ${-r} L0 ${-r * 1.48}" stroke="${ink}" stroke-width="6" stroke-linecap="round"/>
    <circle cx="0" cy="${-r * 1.56}" r="${r * 0.16}" fill="#f5b82e" stroke="${ink}" stroke-width="4"/>
    <circle cx="0" cy="0" r="${r}" fill="#4fb3bf" stroke="${ink}" stroke-width="6"/>
    <path d="M${-r * 0.95} 0 H${r * 0.95}" stroke="${ink}" stroke-width="5"/>
    <circle cx="${r * 0.32}" cy="${-r * 0.15}" r="${r * 0.42}" fill="#132752" stroke="${ink}" stroke-width="5"/>
    <circle cx="${r * 0.36}" cy="${-r * 0.15}" r="${r * 0.2}" fill="#f5b82e"/>
    <circle cx="${r * 0.44}" cy="${-r * 0.24}" r="${r * 0.08}" fill="#fff"/>
  </g>`
  return {
    svg,
    head: { x: x - r * 1.15, y: y - r * 1.75, w: r * 2.3, h: r * 2.8 }
  }
}

// --- Background scenes -----------------------------------------------------------------------------------

/** @param {Box} b @param {'kiln' | 'workshop' | 'ridge' | 'dawn'} kind */
function solarScene(b, kind) {
  const { x, y, w, h } = b
  const ink = '#111'
  const sw = 'stroke="#111" stroke-width="4"'
  const floor = y + h * 0.78
  const out = [`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${kind === 'ridge' ? '#ccc' : '#fff'}"/>`]
  if (kind === 'kiln') {
    // Big sun disc + stepped climbing kiln dome on hillside + rising smoke
    out.push(`<circle cx="${x + w * 0.78}" cy="${y + h * 0.24}" r="${Math.min(w, h) * 0.16}" fill="#ccc" ${sw}/>`)
    out.push(`<path d="M${x} ${floor} Q${x + w * 0.32} ${y + h * 0.56} ${x + w} ${floor - 28} V${y + h} H${x} Z" fill="#888" ${sw}/>`)
    // Stepped brick kiln dome
    const kx = x + w * 0.54
    const kw = w * 0.34
    out.push(`<path d="M${kx} ${floor} V${floor - h * 0.28} Q${kx + kw * 0.5} ${floor - h * 0.44} ${kx + kw} ${floor - h * 0.28} V${floor} Z" fill="#ccc" ${sw}/>`)
    out.push(`<path d="M${kx + kw * 0.28} ${floor} V${floor - h * 0.16} Q${kx + kw * 0.5} ${floor - h * 0.24} ${kx + kw * 0.72} ${floor - h * 0.16} V${floor} Z" fill="#111"/>`)
    out.push(`<rect x="${kx + kw * 0.72}" y="${floor - h * 0.54}" width="${kw * 0.16}" height="${h * 0.28}" fill="#888" ${sw}/>`)
    out.push(`<path d="M${kx + kw * 0.8} ${floor - h * 0.55} Q${kx + kw * 0.68} ${y + h * 0.12} ${kx + kw * 0.94} ${y + 12}" fill="none" stroke="#888" stroke-width="18" stroke-linecap="round"/>`)
  } else if (kind === 'workshop') {
    // Pottery shelves with vessels & warm screentone back wall
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${floor - y}" fill="#ccc"/>`)
    for (let s = 0; s < 2; s++) {
      const sy = y + h * (0.44 + s * 0.18)
      out.push(`<rect x="${x + 18}" y="${sy}" width="${w - 36}" height="14" fill="#111"/>`)
      for (let k = 0; k < 5; k++) {
        const vx = x + 64 + k * ((w - 130) / 4)
        out.push(`<path d="M${vx - 18} ${sy} Q${vx - 26} ${sy - 26} ${vx - 12} ${sy - 46} H${vx + 12} Q${vx + 26} ${sy - 26} ${vx + 18} ${sy} Z" fill="#fff" ${sw}/>`)
      }
    }
  } else if (kind === 'ridge') {
    // Sunlit desert mesas & radial sunset sky
    const cx = x + w * 0.52
    const cy = y + h * 0.62
    out.push(`<circle cx="${cx}" cy="${cy}" r="${Math.min(w, h) * 0.22}" fill="#fff" ${sw}/>`)
    out.push(`<path d="M${x} ${floor} L${x + w * 0.18} ${y + h * 0.54} H${x + w * 0.34} L${x + w * 0.44} ${floor - 20} L${x + w * 0.68} ${y + h * 0.52} H${x + w * 0.86} L${x + w} ${floor - 10} V${y + h} H${x} Z" fill="#888" ${sw}/>`)
  } else {
    // Quiet dawn wooden display ledge with finished ceramic bowls sitting cleanly on top
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h * 0.56}" fill="#ccc"/>`)
    out.push(`<path d="M${x} ${y + h * 0.56} Q${x + w * 0.5} ${y + h * 0.48} ${x + w} ${y + h * 0.56} V${floor} H${x} Z" fill="#fff" ${sw}/>`)
  }
  out.push(`<rect x="${x}" y="${floor}" width="${w}" height="${y + h - floor + 2}" fill="#fff" stroke="${ink}" stroke-width="4"/>`)
  if (kind === 'dawn') {
    for (let k = 0; k < 3; k++) {
      const bx = x + w * (0.16 + k * 0.14)
      out.push(`<path d="M${bx - 22} ${floor - 18} Q${bx} ${floor + 8} ${bx + 22} ${floor - 18} Z" fill="${k === 2 ? '#fff' : '#888'}" ${sw}/>`)
      out.push(`<line x1="${bx - 22}" y1="${floor - 18}" x2="${bx + 22}" y2="${floor - 18}" ${sw}/>`)
    }
  }
  return { svg: out.join(''), floor: y + h - 22 }
}

/** @param {Box} b @param {'bridge' | 'canal' | 'rails' | 'speed'} kind */
function kiriScene(b, kind) {
  const { x, y, w, h } = b
  const sw = 'stroke="#111" stroke-width="4"'
  const floor = y + h * 0.78
  const out = [`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>`]
  if (kind === 'bridge') {
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${floor - y}" fill="#ccc"/>`)
    out.push(`<circle cx="${x + w * 0.22}" cy="${y + h * 0.24}" r="${Math.min(w, h) * 0.11}" fill="#fff" ${sw}/>`)
    // Misty town roofs + hanging lantern
    out.push(`<path d="M${x} ${floor} V${y + h * 0.52} L${x + w * 0.16} ${y + h * 0.44} L${x + w * 0.34} ${y + h * 0.54} L${x + w * 0.6} ${y + h * 0.46} L${x + w * 0.84} ${y + h * 0.54} L${x + w} ${y + h * 0.46} V${floor} Z" fill="#888" ${sw}/>`)
    // Arched bridge parapet
    out.push(`<path d="M${x} ${floor} Q${x + w * 0.5} ${floor - 42} ${x + w} ${floor} V${y + h} H${x} Z" fill="#fff" ${sw}/>`)
    return { svg: out.join(''), floor: y + h - 22 }
  } else if (kind === 'canal') {
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${floor - y}" fill="#888"/>`)
    // Rain streaks
    for (let k = 0; k < 28; k++) {
      const rx = x + ((k * 73) % Math.max(1, Math.floor(w)))
      const ry = y + ((k * 97) % Math.max(1, Math.floor(floor - y - 50)))
      out.push(`<path d="M${rx} ${ry} l-12 46" stroke="#fff" stroke-width="3.5"/>`)
    }
    // Hanging warm paper lantern on far post
    const lx = x + w * 0.84
    out.push(`<path d="M${lx} ${y + h * 0.34} V${floor}" stroke="#111" stroke-width="6"/><ellipse cx="${lx}" cy="${y + h * 0.42}" rx="22" ry="30" fill="#fff" ${sw}/>`)
  } else if (kind === 'rails') {
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${floor - y}" fill="#ccc"/>`)
    out.push(`<path d="M${x} ${floor} Q${x + w * 0.35} ${y + h * 0.56} ${x + w} ${y + h * 0.62} V${floor} Z" fill="#888" ${sw}/>`)
    out.push(`<rect x="${x}" y="${floor}" width="${w}" height="${y + h - floor + 2}" fill="#fff" ${sw}/>`)
    // Tram ties
    for (let k = 0; k < 10; k++) {
      const tx = x + (k / 9) * w
      out.push(`<path d="M${tx} ${floor} l-24 ${y + h - floor}" ${sw}/>`)
    }
    return { svg: out.join(''), floor: y + h - 22 }
  } else {
    // Clean radial speedlines centered on lower-middle focus
    const cx = x + w * 0.5
    const cy = y + h * 0.66
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2
      const from = Math.min(w, h) * 0.34
      const far = w + h
      out.push(`<path d="M${cx + Math.cos(a) * from} ${cy + Math.sin(a) * from} L${cx + Math.cos(a - 0.012) * far} ${cy + Math.sin(a - 0.012) * far} L${cx + Math.cos(a + 0.012) * far} ${cy + Math.sin(a + 0.012) * far} Z" fill="#111"/>`)
    }
    return { svg: out.join(''), floor: y + h - 18 }
  }
  out.push(`<rect x="${x}" y="${floor}" width="${w}" height="${y + h - floor + 2}" fill="#fff" ${sw}/>`)
  return { svg: out.join(''), floor: y + h - 22 }
}

/** Deterministic starfield scatter (no diagonal aliasing). @param {Box} b @param {number} count @param {number} heightFrac @param {number} seed */
function stars(b, count, heightFrac, seed) {
  const out = []
  let s = (seed * 2654435761) >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  for (let k = 0; k < count; k++) {
    const sx = b.x + 26 + next() * Math.max(1, b.w - 52)
    const sy = b.y + 26 + next() * Math.max(1, b.h * heightFrac - 36)
    out.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${k % 4 === 0 ? 3.8 : 2.3}" fill="#fff7e0"/>`)
  }
  return out.join('')
}

/** @param {Box} b @param {'sunlimb' | 'cockpit' | 'burn' | 'dock'} kind @param {number} [seed] */
function orbitalScene(b, kind, seed = 1) {
  const { x, y, w, h } = b
  const ink = '#131a2b'
  const out = []
  if (kind === 'sunlimb') {
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#132752"/>`)
    out.push(stars(b, 24, 0.56, seed + 11))
    // Curved golden solar limb + orbital tug silhouette
    out.push(`<circle cx="${x + w * 0.5}" cy="${y + h * 1.48}" r="${w * 0.85}" fill="#e6493e" stroke="${ink}" stroke-width="6"/>`)
    out.push(`<circle cx="${x + w * 0.5}" cy="${y + h * 1.54}" r="${w * 0.78}" fill="#f5b82e"/>`)
    // Space tug cruising across upper-mid sky
    const tx = x + w * 0.56
    const ty = y + h * 0.58
    out.push(`<path d="M${tx - 110} ${ty} L${tx - 210} ${ty - 24} L${tx - 190} ${ty} L${tx - 210} ${ty + 24} Z" fill="#fff7e0"/>`)
    out.push(`<path d="M${tx - 105} ${ty - 32} H${tx + 40} L${tx + 96} ${ty} L${tx + 40} ${ty + 32} H${tx - 105} Z" fill="#f3ebd8" stroke="${ink}" stroke-width="6" stroke-linejoin="round"/>`)
    out.push(`<rect x="${tx - 55}" y="${ty - 16}" width="58" height="32" rx="6" fill="#4fb3bf" stroke="${ink}" stroke-width="5"/>`)
    return { svg: out.join(''), floor: y + h * 0.92 }
  } else if (kind === 'cockpit') {
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#1d2f5e"/>`)
    out.push(stars(b, 20, 0.55, seed + 23))
    // Canopy struts
    out.push(`<path d="M${x} ${y + h * 0.14} L${x + w * 0.25} ${y + h * 0.74} M${x + w} ${y + h * 0.14} L${x + w * 0.75} ${y + h * 0.74}" stroke="#0f172a" stroke-width="14"/>`)
    // Glowing console desk along bottom
    const desk = y + h * 0.76
    out.push(`<path d="M${x} ${desk} L${x + w} ${desk} L${x + w} ${y + h} L${x} ${y + h} Z" fill="#222a40" stroke="${ink}" stroke-width="6"/>`)
    out.push(`<rect x="${x + w * 0.34}" y="${desk + 22}" width="${w * 0.32}" height="${h * 0.14}" rx="8" fill="#132752" stroke="#4fb3bf" stroke-width="4"/>`)
    out.push(`<path d="M${x + w * 0.37} ${desk + 64} Q${x + w * 0.5} ${desk + 26} ${x + w * 0.63} ${desk + 64}" fill="none" stroke="#f5b82e" stroke-width="5"/>`)
    return { svg: out.join(''), floor: y + h - 14 }
  } else if (kind === 'burn') {
    // Dramatic golden starburst speedlines
    const cx = x + w * 0.52
    const cy = y + h * 0.54
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f5b82e"/>`)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2
      const far = w + h
      out.push(`<path d="M${cx} ${cy} L${cx + Math.cos(a) * far} ${cy + Math.sin(a) * far} L${cx + Math.cos(a + 0.12) * far} ${cy + Math.sin(a + 0.12) * far} Z" fill="${k % 2 ? '#e6493e' : '#ffcf5c'}"/>`)
    }
    out.push(`<circle cx="${cx}" cy="${cy}" r="${Math.min(w, h) * 0.22}" fill="#fff7e0"/>`)
    // Banking ship
    out.push(`<g transform="translate(${cx} ${cy}) rotate(-18)"><path d="M-110 -34 H45 L110 0 L45 34 H-110 Z" fill="#f3ebd8" stroke="${ink}" stroke-width="7" stroke-linejoin="round"/><path d="M-40 -34 L-80 -80 H-18 Z M-40 34 L-80 80 H-18 Z" fill="#e6493e" stroke="${ink}" stroke-width="6"/><rect x="-35" y="-14" width="52" height="28" rx="6" fill="#4fb3bf" stroke="${ink}" stroke-width="5"/></g>`)
    return { svg: out.join(''), floor: y + h * 0.9 }
  } else {
    // Cool twilight orbital dock & ringed crescent planet
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#1b2347"/>`)
    out.push(stars(b, 24, 0.72, seed + 37))
    const px = x + w * 0.72
    const py = y + h * 0.6
    out.push(`<circle cx="${px}" cy="${py}" r="${Math.min(w, h) * 0.22}" fill="#4fb3bf" stroke="${ink}" stroke-width="6"/>`)
    out.push(`<ellipse cx="${px}" cy="${py}" rx="${Math.min(w, h) * 0.34}" ry="${Math.min(w, h) * 0.08}" transform="rotate(-16 ${px} ${py})" fill="none" stroke="#f5b82e" stroke-width="10"/>`)
    // Station docking ring on left
    const dx = x + w * 0.26
    const dy = y + h * 0.64
    out.push(`<circle cx="${dx}" cy="${dy}" r="58" fill="none" stroke="#f3ebd8" stroke-width="14"/><circle cx="${dx}" cy="${dy}" r="58" fill="none" stroke="${ink}" stroke-width="4"/><circle cx="${dx}" cy="${dy}" r="14" fill="#e6493e"/>`)
    return { svg: out.join(''), floor: y + h * 0.9 }
  }
}

// --- Panel composer with hard geometric assertions -------------------------------------------------------

/**
 * @typedef {{
 *   box: Box,
 *   bg: string,
 *   actors?: Actor[],
 *   balloons?: Placed[],
 *   captions?: Placed[],
 *   sfxs?: Placed[],
 *   ink?: string
 * }} PanelSpec
 */

/** @type {string[]} */
const layoutIssues = []

/** @param {string} label @param {PanelSpec[]} specs @param {number} width @param {number} height @param {string} ground */
function buildPage(label, specs, width, height, ground) {
  const parts = [`<rect width="${width}" height="${height}" fill="${ground}"/>`]
  specs.forEach((p, idx) => {
    const id = `p${idx}`
    const ink = p.ink ?? '#111'
    const actors = p.actors ?? []
    const balloons = p.balloons ?? []
    const captions = p.captions ?? []
    const sfxs = p.sfxs ?? []
    const overlays = [...balloons, ...captions, ...sfxs]

    // Strict geometric guarantees: nothing cut by border, no balloon over a face or SFX, no SFX over a face
    for (const item of overlays) {
      if (!fitsInside(item.box, p.box, 10)) {
        layoutIssues.push(`${label} panel ${idx}: overlay clipped by border (${JSON.stringify(item.box)} vs ${JSON.stringify(p.box)})`)
      }
    }
    for (let i = 0; i < overlays.length; i++) {
      for (let j = i + 1; j < overlays.length; j++) {
        if (overlaps(overlays[i].box, overlays[j].box, 8)) {
          layoutIssues.push(`${label} panel ${idx}: overlays collide (${JSON.stringify(overlays[i].box)} vs ${JSON.stringify(overlays[j].box)})`)
        }
      }
    }
    for (const actor of actors) {
      for (const item of overlays) {
        if (overlaps(item.box, actor.head, 8)) {
          layoutIssues.push(`${label} panel ${idx}: overlay covers character face (${JSON.stringify(item.box)} vs ${JSON.stringify(actor.head)})`)
        }
      }
    }

    parts.push(`<clipPath id="${id}"><rect x="${p.box.x}" y="${p.box.y}" width="${p.box.w}" height="${p.box.h}"/></clipPath>`)
    parts.push(`<g clip-path="url(#${id})">${p.bg}${actors.map((a) => a.svg).join('')}${sfxs.map((s) => s.svg).join('')}${captions.map((c) => c.svg).join('')}${balloons.map((bl) => bl.svg).join('')}</g>`)
    parts.push(`<rect x="${p.box.x}" y="${p.box.y}" width="${p.box.w}" height="${p.box.h}" fill="none" stroke="${ink}" stroke-width="9"/>`)
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`
}

// --- Clean panel grid helpers (every panel >= 426x440 on manga, >= 500x480 on comic) ---------------------

/** @param {number} W @param {number} H @param {number} edge @param {number} gap @param {number[]} rowFracs @param {number[][]} colsPerRow */
function grid(W, H, edge, gap, rowFracs, colsPerRow) {
  const usableW = W - edge * 2
  const usableH = H - edge * 2 - gap * (rowFracs.length - 1)
  /** @type {Box[]} */
  const out = []
  let y = edge
  rowFracs.forEach((rf, ri) => {
    const h = Math.round(usableH * rf)
    const cols = colsPerRow[ri]
    const rowW = usableW - gap * (cols.length - 1)
    let x = edge
    cols.forEach((cf) => {
      const w = Math.round(rowW * cf)
      out.push({ x, y, w, h })
      x += w + gap
    })
    y += h + gap
  })
  return out
}

// --- The 15 art-directed interior pages (3 distinct worlds x 5 pages) ------------------------------------

/** @returns {{ svg: string, width: number, height: number }[]} */
function makeSolarPages() {
  const [W, H] = [1200, 1700]
  /** @type {{ svg: string, width: number, height: number }[]} */
  const pages = []

  // Page 1: Firing the hillside kiln at dawn
  {
    const [r1l, r1r, r2, r3l, r3r] = grid(W, H, 64, 26, [0.31, 0.34, 0.35], [[0.44, 0.56], [1], [0.54, 0.46]])
    const s0 = solarScene(r1r, 'kiln')
    const s1 = solarScene(r1l, 'dawn')
    const s2 = solarScene(r2, 'kiln')
    const s3 = solarScene(r3r, 'workshop')
    const s4 = solarScene(r3l, 'ridge')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('solar-1', [
        {
          box: r1r, bg: s0.svg,
          actors: [potter(r1r.x + r1r.w * 0.28, s0.floor, 250, 1, 'paddle', 'calm')],
          balloons: [balloon(r1r, ['First light.', 'Wake the kiln.'], 'right', { size: 42, tailX: r1r.x + r1r.w * 0.35 })]
        },
        {
          box: r1l, bg: s1.svg,
          actors: [crow(r1l.x + r1l.w * 0.58, s1.floor - 16, 150, -1)],
          balloons: [balloon(r1l, ['Dry pine', 'burns clean.'], 'left', { size: 42 })]
        },
        {
          box: r2, bg: s2.svg,
          actors: [
            potter(r2.x + r2.w * 0.24, s2.floor, 290, 1, 'paddle', 'focus'),
            crow(r2.x + r2.w * 0.44, s2.floor - 10, 125, -1)
          ],
          balloons: [balloon(r2, ['Hold the draft steady', 'until the arch glows.'], 'right', { size: 44, tailX: r2.x + r2.w * 0.3 })],
          sfxs: [sfx(r2, 'CRACKLE', 'tl', { size: 62, rot: -5 })]
        },
        {
          box: r3r, bg: s3.svg,
          actors: [potter(r3r.x + r3r.w * 0.68, s3.floor, 255, -1, 'bowl', 'calm')],
          balloons: [balloon(r3r, ['Seven bowls', 'inside today.'], 'left', { size: 42 })]
        },
        {
          box: r3l, bg: s4.svg,
          actors: [crow(r3l.x + r3l.w * 0.3, s4.floor - 8, 165, 1)],
          balloons: [balloon(r3l, ['No wind from', 'the canyon.'], 'right', { size: 42 })]
        }
      ], W, H, '#fff')
    })
  }

  // Page 2: Checking the peephole and ash glaze
  {
    const [r1, r2l, r2r, r3l, r3r] = grid(W, H, 64, 26, [0.32, 0.34, 0.34], [[1], [0.5, 0.5], [0.46, 0.54]])
    const s0 = solarScene(r1, 'workshop')
    const s1 = solarScene(r2r, 'kiln')
    const s2 = solarScene(r2l, 'workshop')
    const s3 = solarScene(r3r, 'kiln')
    const s4 = solarScene(r3l, 'dawn')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('solar-2', [
        {
          box: r1, bg: s0.svg,
          actors: [
            potter(r1.x + r1.w * 0.72, s0.floor, 280, -1, 'tongs', 'focus'),
            crow(r1.x + r1.w * 0.45, s0.floor - 10, 120, 1)
          ],
          balloons: [balloon(r1, ['Pull one test cup', 'from the side port.'], 'left', { size: 44, tailX: r1.x + r1.w * 0.68 })]
        },
        {
          box: r2r, bg: s1.svg,
          actors: [potter(r2r.x + r2r.w * 0.28, s1.floor, 250, 1, 'tongs', 'focus')],
          sfxs: [sfx(r2r, 'HISS', 'tr', { size: 74, rot: 6 })]
        },
        {
          box: r2l, bg: s2.svg,
          actors: [potter(r2l.x + r2l.w * 0.72, s2.floor, 250, -1, 'bowl', 'happy')],
          balloons: [balloon(r2l, ['Ash is melting', 'into pale green.'], 'left', { size: 42 })]
        },
        {
          box: r3r, bg: s3.svg,
          actors: [crow(r3r.x + r3r.w * 0.74, s3.floor - 12, 160, -1)],
          balloons: [balloon(r3r, ['Close the damper.', 'Let it rest.'], 'left', { size: 42 })]
        },
        {
          box: r3l, bg: s4.svg,
          actors: [potter(r3l.x + r3l.w * 0.34, s4.floor, 245, 1, 'rest', 'calm')],
          sfxs: [sfx(r3l, 'THUD', 'tr', { size: 68, rot: -6 })]
        }
      ], W, H, '#fff')
    })
  }

  // Page 3: Sunset over the desert terraces (3 big dramatic panels)
  {
    const [r1l, r1r, r2, r3] = grid(W, H, 64, 26, [0.28, 0.41, 0.31], [[0.5, 0.5], [1], [1]])
    const s0 = solarScene(r1r, 'kiln')
    const s1 = solarScene(r1l, 'dawn')
    const s2 = solarScene(r2, 'ridge')
    const s3 = solarScene(r3, 'kiln')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('solar-3', [
        {
          box: r1r, bg: s0.svg,
          actors: [potter(r1r.x + r1r.w * 0.74, s0.floor, 200, -1, 'rest', 'calm')],
          balloons: [balloon(r1r, ['Brick stays warm', 'until midnight.'], 'left', { size: 42 })]
        },
        {
          box: r1l, bg: s1.svg,
          actors: [crow(r1l.x + r1l.w * 0.3, s1.floor - 8, 145, 1)],
          balloons: [balloon(r1l, ['Now we wait', 'for the glaze.'], 'right', { size: 42 })]
        },
        {
          box: r2, bg: s2.svg,
          actors: [
            potter(r2.x + r2.w * 0.26, s2.floor, 330, 1, 'rest', 'calm'),
            crow(r2.x + r2.w * 0.78, s2.floor - 14, 155, -1)
          ],
          balloons: [balloon(r2, ['Every firing', 'leaves its own sky.'], 'right', { size: 46, tailX: r2.x + r2.w * 0.34 })]
        },
        {
          box: r3, bg: s3.svg,
          actors: [potter(r3.x + r3.w * 0.72, s3.floor, 250, -1, 'bowl', 'calm')],
          sfxs: [sfx(r3, 'TICK... TICK', 'tl', { size: 64, rot: -3 })]
        }
      ], W, H, '#fff')
    })
  }

  // Page 4: Unbricking the door at morning
  {
    const [r1l, r1r, r2l, r2r, r3] = grid(W, H, 64, 26, [0.33, 0.33, 0.34], [[0.54, 0.46], [0.46, 0.54], [1]])
    const s0 = solarScene(r1r, 'kiln')
    const s1 = solarScene(r1l, 'kiln')
    const s2 = solarScene(r2r, 'workshop')
    const s3 = solarScene(r2l, 'dawn')
    const s4 = solarScene(r3, 'workshop')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('solar-4', [
        {
          box: r1r, bg: s0.svg,
          actors: [potter(r1r.x + r1r.w * 0.3, s0.floor, 245, 1, 'tongs', 'focus')],
          sfxs: [sfx(r1r, 'CLINK', 'tr', { size: 66, rot: 5 })]
        },
        {
          box: r1l, bg: s1.svg,
          actors: [crow(r1l.x + r1l.w * 0.72, s1.floor - 12, 160, -1)],
          balloons: [balloon(r1l, ['Cool enough', 'to open now.'], 'left', { size: 42 })]
        },
        {
          box: r2r, bg: s2.svg,
          actors: [potter(r2r.x + r2r.w * 0.74, s2.floor, 250, -1, 'bowl', 'happy')],
          balloons: [balloon(r2r, ['Not a single', 'hairline crack.'], 'left', { size: 42 })]
        },
        {
          box: r2l, bg: s3.svg,
          actors: [crow(r2l.x + r2l.w * 0.28, s3.floor - 8, 155, 1)],
          balloons: [balloon(r2l, ['Look at that', 'rim of ash.'], 'right', { size: 42 })]
        },
        {
          box: r3, bg: s4.svg,
          actors: [
            potter(r3.x + r3.w * 0.28, s4.floor, 290, 1, 'bowl', 'happy'),
            crow(r3.x + r3.w * 0.58, s4.floor - 10, 130, -1)
          ],
          balloons: [balloon(r3, ['Number seven belongs', 'by the window.'], 'right', { size: 44, tailX: r3.x + r3.w * 0.35 })]
        }
      ], W, H, '#fff')
    })
  }

  // Page 5: Quiet ending — setting the vessel on the shelf
  {
    const [r1, r2l, r2r, r3] = grid(W, H, 64, 26, [0.3, 0.34, 0.36], [[1], [0.5, 0.5], [1]])
    const s0 = solarScene(r1, 'dawn')
    const s1 = solarScene(r2r, 'workshop')
    const s2 = solarScene(r2l, 'ridge')
    const s3 = solarScene(r3, 'dawn')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('solar-5', [
        {
          box: r1, bg: s0.svg,
          actors: [
            potter(r1.x + r1.w * 0.74, s0.floor, 265, -1, 'bowl', 'calm'),
            crow(r1.x + r1.w * 0.5, s0.floor - 8, 125, 1)
          ],
          balloons: [balloon(r1, ['Warm clay, cool air,', 'and room for one more.'], 'left', { size: 44, tailX: r1.x + r1.w * 0.7 })]
        },
        {
          box: r2r, bg: s1.svg,
          actors: [potter(r2r.x + r2r.w * 0.3, s1.floor, 250, 1, 'rest', 'happy')],
          balloons: [balloon(r2r, ['Six behind it,', 'each a season.'], 'right', { size: 42 })]
        },
        {
          box: r2l, bg: s2.svg,
          actors: [crow(r2l.x + r2l.w * 0.68, s2.floor - 10, 160, -1)],
          sfxs: [sfx(r2l, 'FLAP', 'tl', { size: 68, rot: -7 })]
        },
        {
          box: r3, bg: s3.svg,
          actors: [
            potter(r3.x + r3.w * 0.25, s3.floor, 295, 1, 'rest', 'happy'),
            crow(r3.x + r3.w * 0.74, s3.floor - 12, 145, -1)
          ],
          balloons: [balloon(r3, ['Tomorrow we dig', 'fresh river clay.'], 'center', { size: 44, yFrac: 0.16, tailX: r3.x + r3.w * 0.32 })]
        }
      ], W, H, '#fff')
    })
  }

  return pages
}

/** @returns {{ svg: string, width: number, height: number }[]} */
function makeKiriPages() {
  const [W, H] = [1200, 1700]
  /** @type {{ svg: string, width: number, height: number }[]} */
  const pages = []

  // Page 1: Lighting lantern forty on the misty bridge
  {
    const [r1l, r1r, r2, r3l, r3r] = grid(W, H, 64, 26, [0.32, 0.34, 0.34], [[0.46, 0.54], [1], [0.54, 0.46]])
    const s0 = kiriScene(r1r, 'bridge')
    const s1 = kiriScene(r1l, 'canal')
    const s2 = kiriScene(r2, 'bridge')
    const s3 = kiriScene(r3r, 'canal')
    const s4 = kiriScene(r3l, 'rails')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('kiri-1', [
        {
          box: r1r, bg: s0.svg,
          actors: [robot(r1r.x + r1r.w * 0.28, s0.floor, 250, 1, 'calm')],
          balloons: [balloon(r1r, ['Fog is thick', 'by the river.'], 'right', { size: 42 })]
        },
        {
          box: r1l, bg: s1.svg,
          actors: [cat(r1l.x + r1l.w * 0.68, s1.floor, 155, -1)],
          balloons: [balloon(r1l, ['Wait for me!'], 'left', { size: 42 })]
        },
        {
          box: r2, bg: s2.svg,
          actors: [
            robot(r2.x + r2.w * 0.24, s2.floor, 285, 1, 'happy'),
            cat(r2.x + r2.w * 0.48, s2.floor + 6, 130, -1)
          ],
          balloons: [balloon(r2, ['One more bridge,', 'then number forty.'], 'right', { size: 44, tailX: r2.x + r2.w * 0.3 })],
          sfxs: [sfx(r2, 'CLICK', 'tl', { size: 66, rot: -6 })]
        },
        {
          box: r3r, bg: s3.svg,
          actors: [robot(r3r.x + r3r.w * 0.68, s3.floor, 245, -1, 'calm')],
          sfxs: [sfx(r3r, 'DRIP', 'tl', { size: 68, rot: -5 })]
        },
        {
          box: r3l, bg: s4.svg,
          actors: [cat(r3l.x + r3l.w * 0.3, s4.floor, 165, 1)],
          balloons: [balloon(r3l, ['Mind the step,', 'little one.'], 'right', { size: 42 })]
        }
      ], W, H, '#fff')
    })
  }

  // Page 2: Walking the wet canal wall in soft rain
  {
    const [r1, r2l, r2r, r3l, r3r] = grid(W, H, 64, 26, [0.32, 0.34, 0.34], [[1], [0.5, 0.5], [0.46, 0.54]])
    const s0 = kiriScene(r1, 'canal')
    const s1 = kiriScene(r2r, 'speed')
    const s2 = kiriScene(r2l, 'bridge')
    const s3 = kiriScene(r3r, 'canal')
    const s4 = kiriScene(r3l, 'rails')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('kiri-2', [
        {
          box: r1, bg: s0.svg,
          actors: [
            robot(r1.x + r1.w * 0.72, s0.floor, 275, -1, 'calm'),
            cat(r1.x + r1.w * 0.46, s0.floor + 4, 125, 1)
          ],
          balloons: [balloon(r1, ['It smells of rain', 'along the wall.'], 'left', { size: 44, tailX: r1.x + r1.w * 0.66 })]
        },
        {
          box: r2r, bg: s1.svg,
          actors: [cat(r2r.x + r2r.w * 0.5, s1.floor - 16, 205, 1)],
          balloons: [balloon(r2r, ['Meow.'], 'left', { size: 44 })]
        },
        {
          box: r2l, bg: s2.svg,
          actors: [robot(r2l.x + r2l.w * 0.28, s2.floor, 245, 1, 'wonder')],
          balloons: [balloon(r2l, ['The oil is low', 'in this wick.'], 'right', { size: 42 })]
        },
        {
          box: r3r, bg: s3.svg,
          actors: [robot(r3r.x + r3r.w * 0.72, s3.floor, 250, -1, 'calm')],
          sfxs: [sfx(r3r, 'FSHHH', 'tl', { size: 66, rot: -5 })]
        },
        {
          box: r3l, bg: s4.svg,
          actors: [cat(r3l.x + r3l.w * 0.34, s4.floor, 155, 1)],
          balloons: [balloon(r3l, ['Not that way!'], 'right', { size: 42 })]
        }
      ], W, H, '#fff')
    })
  }

  // Page 3: Crossing the singing iron rails
  {
    const [r1l, r1r, r2, r3] = grid(W, H, 64, 26, [0.29, 0.4, 0.31], [[0.5, 0.5], [1], [1]])
    const s0 = kiriScene(r1r, 'rails')
    const s1 = kiriScene(r1l, 'canal')
    const s2 = kiriScene(r2, 'rails')
    const s3 = kiriScene(r3, 'bridge')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('kiri-3', [
        {
          box: r1r, bg: s0.svg,
          actors: [robot(r1r.x + r1r.w * 0.74, s0.floor, 205, -1, 'wonder')],
          balloons: [balloon(r1r, ['Did you hear', 'the rails sing?'], 'left', { size: 42 })]
        },
        {
          box: r1l, bg: s1.svg,
          actors: [cat(r1l.x + r1l.w * 0.3, s1.floor, 150, 1)],
          balloons: [balloon(r1l, ['Listen...'], 'right', { size: 44 })]
        },
        {
          box: r2, bg: s2.svg,
          actors: [
            robot(r2.x + r2.w * 0.24, s2.floor, 320, 1, 'calm'),
            cat(r2.x + r2.w * 0.52, s2.floor + 8, 150, 1)
          ],
          balloons: [balloon(r2, ['A light, far off', 'past the crossing.'], 'right', { size: 46, tailX: r2.x + r2.w * 0.3 })],
          sfxs: [sfx(r2, 'HUMMM', 'tl', { size: 68, rot: -4 })]
        },
        {
          box: r3, bg: s3.svg,
          actors: [robot(r3.x + r3.w * 0.74, s3.floor, 245, -1, 'happy')],
          balloons: [balloon(r3, ['Hold the ladder.', 'Almost there.'], 'left', { size: 44 })]
        }
      ], W, H, '#fff')
    })
  }

  // Page 4: Doorway in the mist & bright eyes
  {
    const [r1l, r1r, r2l, r2r, r3] = grid(W, H, 64, 26, [0.33, 0.33, 0.34], [[0.52, 0.48], [0.48, 0.52], [1]])
    const s0 = kiriScene(r1r, 'canal')
    const s1 = kiriScene(r1l, 'bridge')
    const s2 = kiriScene(r2r, 'speed')
    const s3 = kiriScene(r2l, 'canal')
    const s4 = kiriScene(r3, 'bridge')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('kiri-4', [
        {
          box: r1r, bg: s0.svg,
          actors: [robot(r1r.x + r1r.w * 0.3, s0.floor, 240, 1, 'calm')],
          sfxs: [sfx(r1r, 'TOK TOK', 'tr', { size: 64, rot: 5 })]
        },
        {
          box: r1l, bg: s1.svg,
          actors: [cat(r1l.x + r1l.w * 0.7, s1.floor, 160, -1)],
          balloons: [balloon(r1l, ['I remember', 'this doorway.'], 'left', { size: 42 })]
        },
        {
          box: r2r, bg: s2.svg,
          actors: [robot(r2r.x + r2r.w * 0.68, s2.floor - 16, 255, -1, 'happy')],
          balloons: [balloon(r2r, ['It was lit', 'when I left it.'], 'left', { size: 42 })]
        },
        {
          box: r2l, bg: s3.svg,
          actors: [cat(r2l.x + r2l.w * 0.3, s3.floor, 155, 1)],
          sfxs: [sfx(r2l, 'PAT PAT', 'tr', { size: 60, rot: -5 })]
        },
        {
          box: r3, bg: s4.svg,
          actors: [
            robot(r3.x + r3.w * 0.26, s4.floor, 285, 1, 'happy'),
            cat(r3.x + r3.w * 0.52, s4.floor + 4, 130, -1)
          ],
          balloons: [balloon(r3, ['Up you come.', 'One last lamp tonight.'], 'right', { size: 44, tailX: r3.x + r3.w * 0.32 })]
        }
      ], W, H, '#fff')
    })
  }

  // Page 5: Nine kilometres done — quiet closing over the lit town
  {
    const [r1, r2l, r2r, r3] = grid(W, H, 64, 26, [0.3, 0.34, 0.36], [[1], [0.5, 0.5], [1]])
    const s0 = kiriScene(r1, 'bridge')
    const s1 = kiriScene(r2r, 'speed')
    const s2 = kiriScene(r2l, 'canal')
    const s3 = kiriScene(r3, 'rails')
    pages.push({
      width: W,
      height: H,
      svg: buildPage('kiri-5', [
        {
          box: r1, bg: s0.svg,
          actors: [
            robot(r1.x + r1.w * 0.72, s0.floor, 265, -1, 'calm'),
            cat(r1.x + r1.w * 0.48, s0.floor + 4, 125, 1)
          ],
          balloons: [balloon(r1, ['Nine kilometres,', 'and not one star.'], 'left', { size: 44, tailX: r1.x + r1.w * 0.66 })]
        },
        {
          box: r2r, bg: s1.svg,
          actors: [cat(r2r.x + r2r.w * 0.34, s1.floor - 16, 200, 1)],
          balloons: [balloon(r2r, ['We are late.'], 'right', { size: 44 })]
        },
        {
          box: r2l, bg: s2.svg,
          actors: [robot(r2l.x + r2l.w * 0.72, s2.floor, 245, -1, 'happy')],
          sfxs: [sfx(r2l, 'WHIRR', 'tl', { size: 64, rot: -6 })]
        },
        {
          box: r3, bg: s3.svg,
          actors: [
            robot(r3.x + r3.w * 0.25, s3.floor, 290, 1, 'happy'),
            cat(r3.x + r3.w * 0.74, s3.floor + 4, 140, -1)
          ],
          balloons: [balloon(r3, ['Good night,', 'number forty.'], 'center', { size: 44, yFrac: 0.16, tailX: r3.x + r3.w * 0.32 })]
        }
      ], W, H, '#fff')
    })
  }

  return pages
}

/** @returns {{ svg: string, width: number, height: number }[]} */
function makeOrbitalPages() {
  const [W, H] = [1300, 2000]
  const ink = '#131a2b'
  /** @type {{ svg: string, width: number, height: number }[]} */
  const pages = []

  // Page 1: Skirting the solar limb
  {
    const [r1, r2l, r2r, r3] = grid(W, H, 68, 28, [0.34, 0.33, 0.33], [[1], [0.52, 0.48], [1]])
    const s0 = orbitalScene(r1, 'sunlimb', 1)
    const s1 = orbitalScene(r2l, 'cockpit', 2)
    const s2 = orbitalScene(r2r, 'cockpit', 3)
    const s3 = orbitalScene(r3, 'cockpit', 4)
    pages.push({
      width: W,
      height: H,
      svg: buildPage('orbital-1', [
        {
          box: r1, bg: s0.svg, ink,
          captions: [caption(r1, ['PERIHELION PASS — SECTOR 14'], 'tl', { size: 42, bg: '#f5b82e', ink })],
          sfxs: [sfx(r1, 'ROAR', 'tr', { size: 84, rot: 5, fill: '#fff7e0', ink })]
        },
        {
          box: r2l, bg: s1.svg, ink,
          actors: [astrid(r2l.x + r2l.w * 0.32, s1.floor, 290, 1, 'focus')],
          balloons: [balloon(r2l, ['Hull heat rising.', 'Hold the vector.'], 'right', { size: 44, ink })]
        },
        {
          box: r2r, bg: s2.svg, ink,
          actors: [drone(r2r.x + r2r.w * 0.68, r2r.y + r2r.h * 0.62, 66, -1)],
          balloons: [balloon(r2r, ['Sixty seconds', 'to burn!'], 'left', { size: 44, ink })]
        },
        {
          box: r3, bg: s3.svg, ink,
          actors: [
            astrid(r3.x + r3.w * 0.24, s3.floor, 285, 1, 'calm'),
            drone(r3.x + r3.w * 0.78, r3.y + r3.h * 0.64, 62, -1)
          ],
          balloons: [balloon(r3, ['Ride the gold arc,', 'Biscuit. Steady now.'], 'center', { size: 46, yFrac: 0.16, tailX: r3.x + r3.w * 0.3, ink })]
        }
      ], W, H, '#fdf8ea')
    })
  }

  // Page 2: Cabin instruments and telemetry
  {
    const [r1l, r1r, r2, r3l, r3r] = grid(W, H, 68, 28, [0.32, 0.35, 0.33], [[0.48, 0.52], [1], [0.54, 0.46]])
    const s0 = orbitalScene(r1l, 'cockpit', 5)
    const s1 = orbitalScene(r1r, 'dock', 6)
    const s2 = orbitalScene(r2, 'cockpit', 7)
    const s3 = orbitalScene(r3l, 'sunlimb', 8)
    const s4 = orbitalScene(r3r, 'cockpit', 9)
    pages.push({
      width: W,
      height: H,
      svg: buildPage('orbital-2', [
        {
          box: r1l, bg: s0.svg, ink,
          actors: [drone(r1l.x + r1l.w * 0.3, r1l.y + r1l.h * 0.62, 64, 1)],
          sfxs: [sfx(r1l, 'BEEP!', 'tr', { size: 72, rot: 6, fill: '#f5b82e', ink })]
        },
        {
          box: r1r, bg: s1.svg, ink,
          captions: [caption(r1r, ['BEACON LOCKED:', '420 KM AHEAD'], 'tl', { size: 40, bg: '#f5b82e', ink })]
        },
        {
          box: r2, bg: s2.svg, ink,
          actors: [
            astrid(r2.x + r2.w * 0.26, s2.floor, 320, 1, 'focus'),
            drone(r2.x + r2.w * 0.76, r2.y + r2.h * 0.62, 68, -1)
          ],
          balloons: [balloon(r2, ['Cut port thrusters', 'on my mark.'], 'right', { size: 46, tailX: r2.x + r2.w * 0.32, ink })]
        },
        {
          box: r3l, bg: s3.svg, ink,
          captions: [caption(r3l, ['SOLAR CORONA', 'CLOSING IN'], 'tl', { size: 40, bg: '#f8e38a', ink })]
        },
        {
          box: r3r, bg: s4.svg, ink,
          actors: [astrid(r3r.x + r3r.w * 0.68, s4.floor, 285, -1, 'happy')],
          balloons: [balloon(r3r, ['Three... two...', 'now!'], 'left', { size: 44, ink })]
        }
      ], W, H, '#fdf8ea')
    })
  }

  // Page 3: Main ignition burn (big kinetic centerpiece)
  {
    const [r1, r2, r3l, r3r] = grid(W, H, 68, 28, [0.27, 0.42, 0.31], [[1], [1], [0.5, 0.5]])
    const s0 = orbitalScene(r1, 'cockpit', 10)
    const s1 = orbitalScene(r2, 'burn', 11)
    const s2 = orbitalScene(r3l, 'cockpit', 12)
    const s3 = orbitalScene(r3r, 'dock', 13)
    pages.push({
      width: W,
      height: H,
      svg: buildPage('orbital-3', [
        {
          box: r1, bg: s0.svg, ink,
          actors: [astrid(r1.x + r1.w * 0.74, s0.floor, 260, -1, 'focus')],
          balloons: [balloon(r1, ['Full main burn!', 'Hold onto your rivets!'], 'left', { size: 46, tailX: r1.x + r1.w * 0.68, ink })]
        },
        {
          box: r2, bg: s1.svg, ink,
          sfxs: [sfx(r2, 'IGNITE!', 'tl', { size: 96, rot: -7, fill: '#fff7e0', ink })],
          captions: [caption(r2, ['PERIHELION SPEED REACHED'], 'br', { size: 42, bg: '#f5b82e', ink })]
        },
        {
          box: r3l, bg: s2.svg, ink,
          actors: [drone(r3l.x + r3l.w * 0.32, r3l.y + r3l.h * 0.64, 66, 1)],
          balloons: [balloon(r3l, ['Orbit curved', 'right on line!'], 'right', { size: 44, ink })]
        },
        {
          box: r3r, bg: s3.svg, ink,
          actors: [astrid(r3r.x + r3r.w * 0.68, s3.floor, 270, -1, 'happy')],
          balloons: [balloon(r3r, ['Cleanest skim', 'all season.'], 'left', { size: 44, ink })]
        }
      ], W, H, '#fdf8ea')
    })
  }

  // Page 4: Cooling into indigo shadow
  {
    const [r1l, r1r, r2l, r2r, r3] = grid(W, H, 68, 28, [0.33, 0.33, 0.34], [[0.52, 0.48], [0.48, 0.52], [1]])
    const s0 = orbitalScene(r1l, 'dock', 14)
    const s1 = orbitalScene(r1r, 'cockpit', 15)
    const s2 = orbitalScene(r2l, 'cockpit', 16)
    const s3 = orbitalScene(r2r, 'dock', 17)
    const s4 = orbitalScene(r3, 'dock', 18)
    pages.push({
      width: W,
      height: H,
      svg: buildPage('orbital-4', [
        {
          box: r1l, bg: s0.svg, ink,
          sfxs: [sfx(r1l, 'FSHHH', 'tl', { size: 74, rot: -5, fill: '#fff7e0', ink })]
        },
        {
          box: r1r, bg: s1.svg, ink,
          actors: [astrid(r1r.x + r1r.w * 0.7, s1.floor, 280, -1, 'calm')],
          balloons: [balloon(r1r, ['Vents open.', 'Heat dropping.'], 'left', { size: 44, ink })]
        },
        {
          box: r2l, bg: s2.svg, ink,
          actors: [drone(r2l.x + r2l.w * 0.3, r2l.y + r2l.h * 0.64, 66, 1)],
          balloons: [balloon(r2l, ['Dock beacon', 'dead ahead.'], 'right', { size: 44, ink })]
        },
        {
          box: r2r, bg: s3.svg, ink,
          captions: [caption(r2r, ['STATION RING', 'IN VISUAL RANGE'], 'tl', { size: 40, bg: '#f8e38a', ink })]
        },
        {
          box: r3, bg: s4.svg, ink,
          actors: [
            astrid(r3.x + r3.w * 0.24, s4.floor, 290, 1, 'happy'),
            drone(r3.x + r3.w * 0.78, r3.y + r3.h * 0.64, 64, -1)
          ],
          balloons: [balloon(r3, ['Coast in quiet.', 'No hurry now.'], 'center', { size: 46, yFrac: 0.16, tailX: r3.x + r3.w * 0.3, ink })]
        }
      ], W, H, '#fdf8ea')
    })
  }

  // Page 5: Quiet orbital arrival under the ringed planet
  {
    const [r1, r2l, r2r, r3] = grid(W, H, 68, 28, [0.31, 0.33, 0.36], [[1], [0.5, 0.5], [1]])
    const s0 = orbitalScene(r1, 'dock', 19)
    const s1 = orbitalScene(r2l, 'cockpit', 20)
    const s2 = orbitalScene(r2r, 'cockpit', 21)
    const s3 = orbitalScene(r3, 'dock', 22)
    pages.push({
      width: W,
      height: H,
      svg: buildPage('orbital-5', [
        {
          box: r1, bg: s0.svg, ink,
          captions: [caption(r1, ['DOCKING RING 4 — ZERO DRIFT'], 'tl', { size: 42, bg: '#f5b82e', ink })],
          sfxs: [sfx(r1, 'CLANK', 'tr', { size: 74, rot: 4, fill: '#fff7e0', ink })]
        },
        {
          box: r2l, bg: s1.svg, ink,
          actors: [astrid(r2l.x + r2l.w * 0.3, s1.floor, 285, 1, 'happy')],
          balloons: [balloon(r2l, ['Cargo safe,', 'tea still hot.'], 'right', { size: 44, ink })]
        },
        {
          box: r2r, bg: s2.svg, ink,
          actors: [drone(r2r.x + r2r.w * 0.68, r2r.y + r2r.h * 0.64, 66, -1)],
          balloons: [balloon(r2r, ['Next haul', 'at dawn?'], 'left', { size: 44, ink })]
        },
        {
          box: r3, bg: s3.svg, ink,
          actors: [
            astrid(r3.x + r3.w * 0.25, s3.floor, 295, 1, 'happy'),
            drone(r3.x + r3.w * 0.76, r3.y + r3.h * 0.64, 66, -1)
          ],
          balloons: [balloon(r3, ['First we watch', 'the sun come round.'], 'center', { size: 46, yFrac: 0.16, tailX: r3.x + r3.w * 0.3, ink })]
        }
      ], W, H, '#fdf8ea')
    })
  }

  return pages
}

// --- Run generation --------------------------------------------------------------------------------------

/** @type {{ id: string, series: string, number: number, title: string, author: string, pages: number, rtl: boolean, kind: 'manga' | 'comic', samplePages: number }[]} */
const samples = JSON.parse(await readFile(join(ROOT, 'web/data/comics.json'), 'utf8'))
await mkdir(COVERS_DIR, { recursive: true })
await mkdir(PAGES_DIR, { recursive: true })

/** @type {Record<string, () => { svg: string, width: number, height: number }[]>} */
const PAGES_FOR = {
  'manga-solar-07': makeSolarPages,
  'manga-kiri-01': makeKiriPages,
  'comic-orbital-14': makeOrbitalPages
}

// 1. Interior pages (pure Node + sharp, zero browser)
/** @type {{ vol: typeof samples[number], i: number, page: { svg: string, width: number, height: number } }[]} */
const built = []
for (const vol of samples) {
  const list = PAGES_FOR[vol.id]()
  list.forEach((page, i) => built.push({ vol, i, page }))
}
if (layoutIssues.length) throw new Error(`Layout issues:\n${layoutIssues.join('\n')}`)
for (const { vol, i, page } of built) {
  const { svg, width, height } = page
  const out = join(PAGES_DIR, `${vol.id}-${i + 1}.webp`)
  const drawn = sharp(Buffer.from(svg))
  if (vol.kind === 'manga') {
    const raw = await drawn.flatten({ background: '#ffffff' }).toColourspace('b-w').raw().toBuffer()
    await sharp(mangaDots(raw, width), { raw: { width, height, channels: 1 } })
      .resize(840)
      .webp({ quality: 62, effort: 6 })
      .toFile(out)
  } else {
    await drawn
      .resize(840)
      .webp({ quality: 80, effort: 6 })
      .toFile(out)
  }
  console.log(`web/comics/pages/${vol.id}-${i + 1}.webp`)
}

// 2. Front covers from tools/volume/artwork.js (software Chrome with local fonts)
const server = createServer(async (req, res) => {
  const path = decodeURIComponent((req.url || '/').split('?')[0])
  if (path === '/draw') {
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      @font-face { font-family: "Schibsted Grotesk"; src: url("/public/font/schibsted-grotesk.woff2") format("woff2"); font-weight: 400 900; font-display: block; }
      @font-face { font-family: "Atkinson Hyperlegible"; src: url("/public/font/atkinson-hyperlegible-400.woff2") format("woff2"); font-weight: 400; font-display: block; }
      @font-face { font-family: "Atkinson Hyperlegible"; src: url("/public/font/atkinson-hyperlegible-700.woff2") format("woff2"); font-weight: 700; font-display: block; }
      @font-face { font-family: "Syne"; src: url("/public/font/syne-700.woff2") format("woff2"); font-weight: 700; font-display: block; }
      @font-face { font-family: "Space Mono"; src: url("/public/font/space-mono-700.woff2") format("woff2"); font-weight: 700; font-display: block; }
      body { margin: 0; background: #000; }
    </style></head><body><script type="module">
      import { SAMPLE_VOLUMES, drawFrontCover } from '/tools/volume/artwork.js'
      window.renderCover = async (id, width) => {
        await document.fonts.ready
        const vol = SAMPLE_VOLUMES.find((v) => v.id === id)
        if (!vol) throw new Error('missing sample volume: ' + id)
        const c = drawFrontCover(vol, width)
        return c.toDataURL('image/png')
      }
      window.ready = true
    </script></body></html>`
    return res.writeHead(200, { 'content-type': MIME['.html'] }).end(html)
  }
  const file = resolve(ROOT, path.replace(/^\/+/, ''))
  if (!file.startsWith(ROOT)) return res.writeHead(403).end()
  try {
    const data = await readFile(file)
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(data)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)))
const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port
const profile = await mkdtemp(join(tmpdir(), 'shelfworn-web-comics-'))
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profile,
  args: ['--disable-gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']
})

try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${port}/draw`, { waitUntil: 'networkidle0' })
  await page.waitForFunction(() => Boolean(/** @type {any} */ (window).ready))
  for (const vol of samples) {
    const dataUrl = await page.evaluate((id) => /** @type {any} */ (window).renderCover(id, 768), vol.id)
    const png = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64')
    const out = join(COVERS_DIR, `${vol.id}.webp`)
    await sharp(png).webp({ quality: 84, effort: 6 }).toFile(out)
    console.log(`web/comics/covers/${vol.id}.webp`)
  }
  await page.close()
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
  browser.process()?.kill()
  server.close()
  server.closeAllConnections()
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {})
}
