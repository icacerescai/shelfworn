// node web/tools/clean-brand.mjs [--only=a,b,c,a-light,x,youtube,facebook,tiktok,readme] [--share] [--thumbs] [--gpu]
// Renders clean 0.5.0 brand share cards (1200x630), social covers, the light brand study, and the text-free README picture
// using Shelfworn's real 3D stage (src/stage.js), real CD jewel case model (/models/case.glb),
// real 3D volumes (src/volume/), real wear (src/worn.js), made-up covers, and real vector wordmark.
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'

import { BOOKS, pageOf } from '../../tools/reader/draw.mjs'

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const OUT_DIR = join(ROOT, 'dist', 'marca', 'clean')
const WEB_OUT_DIR = join(ROOT, 'dist', 'marca', 'web')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const TAGLINE = 'Your collection, back on the shelf'
const TAGLINE_ES = 'Tu colección, de vuelta en el estante'

/** Spanish balloon translations for made-up manga/comic interior pages in Spanish slides. @type {Record<string, string>} */
const BALLOON_ES = {
  'One more lamp.': 'Un farol más.',
  'Then home.': 'Y a casa.',
  'Did you hear': '¿Escuchaste',
  'the rails sing?': 'cantar los rieles?',
  'Mind the step,': 'Cuidado el escalón,',
  'little one.': 'pequeño.',
  'It was lit': 'Estaba prendido',
  'when I left it.': 'cuando me fui.',
  'Who walks here': '¿Quién anda acá',
  'at this hour?': 'a esta hora?',
  'The oil is low.': 'Queda poco aceite.',
  'Meow.': 'Miau.',
  'Wait for me!': '¡Esperame!',
  'It smells of rain.': 'Huele a lluvia.',
  'Nine kilometres': 'Nueve kilómetros',
  'and not one star.': 'y ni una estrella.',
  'Hold the ladder.': 'Sostené la escalera.',
  'There. Look.': 'Ahí. Mirá.',
  'I remember': 'Me acuerdo de',
  'this door.': 'esta puerta.',
  'We are late.': 'Llegamos tarde.',
  'Listen...': 'Escuchá...',
  'Not that way!': '¡Por ahí no!',
  'A light, far off.': 'Una luz, a lo lejos.',
  'Is it ours?': '¿Es la nuestra?',
  'Up you come.': 'Subí.',
  'Good night,': 'Buenas noches,',
  'number forty.': 'número cuarenta.',
  'All of it, lit.': 'Todo prendido.',
  'Every last one.': 'Hasta el último.'
}

/** Halftone dots matching tools/reader/draw.mjs for crisp B&W manga pages. @type {Map<number, [number, number]>} */
const READER_TONES = new Map([[0xcc, [11, 2.7]], [0x88, [11, 4.2]]])
/** @param {Buffer} pixels @param {number} width */
function applyMangaDots(pixels, width) {
  const greys = Uint8Array.from(pixels)
  for (let i = 0; i < pixels.length; i++) {
    const tone = READER_TONES.get(pixels[i])
    if (!tone || (greys[i - 1] !== greys[i] && greys[i + 1] !== greys[i])) continue
    const [apart, size] = tone
    const [x, y] = [i % width, Math.floor(i / width)]
    const across = (((x + y) * Math.SQRT1_2) % apart) - apart / 2
    const down = ((((x - y) * Math.SQRT1_2) % apart) + apart) % apart - apart / 2
    pixels[i] = Math.round(34 + 221 * Math.min(1, Math.max(0, Math.hypot(across, down) - size + 0.5)))
  }
  return pixels
}

/** Renders one made-up manga or comic page from tools/reader/draw.mjs as a crisp PNG buffer. @param {'manga' | 'comic'} kind @param {'en' | 'es'} lang @param {number} pageIndex */
async function renderReaderPagePng(kind, lang, pageIndex) {
  const book = BOOKS[kind === 'comic' ? 1 : 0]
  let { svg, width, height } = pageOf(book, pageIndex)
  svg = svg.replaceAll('Comic Sans MS, Segoe Print, sans-serif', 'Arial, sans-serif')
  if (lang === 'es') {
    for (const [en, es] of Object.entries(BALLOON_ES)) svg = svg.replaceAll(`>${en}<`, `>${es}<`)
  }
  const drawn = sharp(Buffer.from(svg))
  if (kind === 'manga' && pageIndex > 0) {
    const raw = await drawn.flatten({ background: '#ffffff' }).toColourspace('b-w').raw().toBuffer()
    return sharp(applyMangaDots(raw, width), { raw: { width, height, channels: 1 } }).png().toBuffer()
  }
  return drawn.png().toBuffer()
}

/** @type {Record<string, string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.json': 'application/json'
}

/** Made-up CD albums using Shelfworn's own original covers in web/discs/covers/. */
const DISCS = {
  'take-one-out': {
    id: 'take-one-out',
    title: 'Take One Out',
    artist: 'Various Artists',
    year: 2026,
    tracks: 4,
    cover: '/covers/take-one-out.webp'
  },
  recordable: {
    id: 'recordable',
    title: 'Summer, Burned at Home',
    artist: 'Your Handwriting',
    year: 2026,
    tracks: 3,
    cover: '/covers/recordable.webp'
  },
  'rain-skylight': {
    id: 'rain-skylight',
    title: 'Drizzle on Glass',
    artist: 'Attic Window',
    year: 2026,
    tracks: 3,
    cover: '/covers/rain-skylight.webp'
  },
  'salt-road': {
    id: 'salt-road',
    title: 'Chalk Flat Noon',
    artist: 'Loom & Shale',
    year: 2025,
    tracks: 4,
    cover: '/covers/salt-road.webp'
  },
  'night-bus': {
    id: 'night-bus',
    title: 'Siding Nine',
    artist: 'Late Line',
    year: 2024,
    tracks: 4,
    cover: '/covers/night-bus.webp'
  },
  'cliff-road': {
    id: 'cliff-road',
    title: 'Amber Headland',
    artist: 'Gable & Pine',
    year: 2023,
    tracks: 3,
    cover: '/covers/cliff-road.webp'
  },
  tale: {
    id: 'tale',
    title: 'Arched Courtyard',
    artist: 'Quiet Porch',
    year: 2025,
    tracks: 3,
    cover: '/covers/tale.webp'
  }
}

/**
 * Exact inverse of src/shaders.js FINISH `toScreen()` (including its rolloff above 0.75 linear)
 * so an sRGB hex background renders to its exact requested colour inside src/stage.js.
 * @param {string} hex @param {number} [mul]
 * @returns {[number, number, number]}
 */
function srgbToStageLinear(hex, mul = 1) {
  const n = parseInt(hex.replace('#', ''), 16)
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((b) => {
    const s = Math.min(0.995, Math.max(0, (b / 255) * mul))
    const lin = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    if (lin <= 0.75) return Number(lin.toFixed(4))
    const t = Math.min(0.995, (lin - 0.75) / 0.25)
    return Number((0.75 - Math.log(1 - t) / 2.2).toFixed(4))
  })
  return [channels[0], channels[1], channels[2]]
}

/**
 * Exact composition of Direction A on a flat, even #e6d6ab aged-plastic cream ground
 * (#1c1722 ink, #e0568f pink), with soft shadows strictly under and beside the two objects.
 * @param {string} file @param {string} hex
 */
function makeLightStudy(file, hex) {
  const flat = srgbToStageLinear(hex, 1)
  return {
    file,
    width: 1200,
    height: 630,
    fov: 28,
    close: 0.24,
    bend: 1.0,
    castVolumeShadow: false,
    backdrop: {
      center: flat,
      edge: flat,
      pool: [0.5, 0.5],
      radius: [1.0, 1.0],
      grain: 0,
      boxes: [
        // Soft directional lower-right cast shadow directly under & beside Solar Kiln manga
        { x: 0.799, y: 0.514, hx: 0.126, hy: 0.365, angle: 0.022, blur: 0.034, strength: 0.24 },
        // Tight contact shadow along Solar Kiln's bottom & spine edge
        { x: 0.790, y: 0.502, hx: 0.124, hy: 0.364, angle: 0.022, blur: 0.010, strength: 0.14 },
        // Soft directional lower-right cast shadow directly under & beside Take One Out CD jewel case
        { x: 0.581, y: 0.588, hx: 0.168, hy: 0.294, angle: -0.022, blur: 0.030, strength: 0.22 },
        // Tight perimeter contact shadow right behind the clear polystyrene case walls so edges read cleanly
        { x: 0.570, y: 0.575, hx: 0.168, hy: 0.296, angle: -0.022, blur: 0.008, strength: 0.11 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [13.2, 0.3, -49.8],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [3.2, -1.35, -44.2],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'light-ink',
      align: 'left',
      x: 66,
      y: 238,
      logoWidth: 344,
      tagline: TAGLINE,
      taglineGap: 18,
      taglineSize: 22.5
    }
  }
}

/**
 * Curated directions and social cover layouts.
 * Every object is rendered in real world centimetres by src/stage.js:
 * - CD jewel case: 14.2 x 12.4 x 1.25 cm
 * - Manga volume: ~11.5 x 17.5 x 1.7–2.7 cm (from real page count)
 * - Comic issue: 17.0 x 26.0 x 0.35 cm (stapled)
 */
const SHOTS = {
  // Direction A: Dark studio split — brand + one quiet line on the left, paired CD + thick manga on the right.
  a: {
    file: 'a.jpg',
    width: 1200,
    height: 630,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0016, 0.0012, 0.0026],
      pool: [0.71, 0.50],
      radius: [0.54, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.79, y: 0.57, rx: 0.14, ry: 0.29, strength: 0.45 },
        { x: 0.61, y: 0.62, rx: 0.15, ry: 0.21, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [13.2, 0.3, -49.8],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [3.2, -1.35, -44.2],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 66,
      y: 238,
      logoWidth: 344,
      tagline: TAGLINE,
      taglineGap: 18,
      taglineSize: 22.5
    }
  },

  // Direction B: Dark macro still life — open jewel case + open manga catching studio light, logo alone (no tagline).
  b: {
    file: 'b.jpg',
    width: 1200,
    height: 630,
    fov: 27,
    close: 0.44,
    bend: 1.0,
    backdrop: {
      center: [0.0085, 0.0068, 0.0130],
      edge: [0.0012, 0.0010, 0.0020],
      pool: [0.53, 0.46],
      radius: [0.58, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.39, y: 0.53, rx: 0.17, ry: 0.21, strength: 0.42 },
        { x: 0.70, y: 0.54, rx: 0.15, ry: 0.26, strength: 0.44 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-kiri-01',
        pos: [8.8, -0.1, -54.0],
        rot: [-0.07, 0.24, -0.015],
        wear: 0.28,
        open: 0.56
      },
      {
        kind: 'cd',
        id: 'recordable',
        pos: [-4.4, 0.6, -49.2],
        rot: [-0.06, 0.24, 0.02],
        wear: 0.48,
        open: 0.20,
        spin: -0.06
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'bottom-left',
      x: 64,
      y: 518,
      logoWidth: 272,
      tagline: null
    }
  },

  // What is seen when shelfworn.dev/discord is shared: the Cascade shelf, the logo and two words.
  discord: {
    file: 'discord.jpg',
    outPath: join(ROOT, 'web', 'static', 'discord.jpg'),
    width: 1200,
    height: 630,
    fov: 32,
    close: 0.32,
    bend: 1.0,
    backdropZ: -190,
    backdropSize: [520, 320],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.50, 0.58],
      radius: [0.76, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.50, y: 0.64, rx: 0.44, ry: 0.30, strength: 0.42 }
      ]
    },
    items: [
      { kind: 'volume', id: 'manga-orchard-05', pos: [-34.0, -8.6, -90.0], rot: [-0.14, 0.54, 0.03], wear: 0.30, open: 0 },
      { kind: 'cd', id: 'cliff-road', pos: [-22.8, -7.0, -79.0], rot: [-0.16, 0.38, 0.02], wear: 0.38, open: 0.0001, spin: 0.14 },
      { kind: 'volume', id: 'comic-canyon-03', pos: [-11.5, -4.4, -72.0], rot: [-0.18, 0.22, 0.01], wear: 0.32, open: 0 },
      { kind: 'cd', id: 'take-one-out', pos: [-0.8, -2.8, -57.0], rot: [-0.20, -0.18, -0.02], wear: 0.48, open: 0.0001, spin: 0.08 },
      { kind: 'volume', id: 'manga-solar-07', pos: [11.4, -1.4, -62.0], rot: [-0.18, -0.42, -0.02], wear: 0.44, open: 0 },
      { kind: 'cd', id: 'rain-skylight', pos: [22.6, 0.2, -70.0], rot: [-0.15, -0.58, -0.02], wear: 0.40, open: 0.0001, spin: -0.10 },
      { kind: 'volume', id: 'manga-tram-01', pos: [33.0, 1.4, -81.0], rot: [-0.12, -0.68, -0.03], wear: 0.38, open: 0 }
    ],
    overlay: {
      theme: 'dark',
      align: 'top-bar',
      x: 64,
      y: 40,
      logoWidth: 370,
      tagline: 'The Discord',
      taglineSize: 50
    }
  },

  // Direction C: Warm daylight paper studio — clear CD refracting warm paper + dark manga with page block, dark ink & pink mark.
  c: {
    file: 'c.jpg',
    width: 1200,
    height: 630,
    fov: 27,
    close: 0.40,
    bend: 1.0,
    castVolumeShadow: false,
    backdrop: {
      center: [0.82, 0.77, 0.69],
      edge: [0.66, 0.61, 0.54],
      pool: [0.38, 0.30],
      radius: [0.80, 0.90],
      grain: 0.007,
      shadows: [
        { x: 0.37, y: 0.66, rx: 0.16, ry: 0.21, strength: 0.14 },
        { x: 0.69, y: 0.64, rx: 0.13, ry: 0.26, strength: 0.16 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-kiri-01',
        pos: [7.8, -1.25, -50.6],
        rot: [-0.03, 0.44, -0.02],
        wear: 0.26,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [-6.6, -1.65, -47.4],
        rot: [-0.07, 0.20, 0.025],
        wear: 0.42,
        open: 0,
        spin: 0.06
      }
    ],
    overlay: {
      theme: 'light',
      align: 'top-bar',
      x: 72,
      y: 38,
      logoWidth: 280,
      tagline: TAGLINE,
      taglineRightX: 72,
      taglineSize: 22
    }
  },

  // Light brand study: exact composition of Direction A on flat, even #e6d6ab aged-plastic cream.
  'a-light': makeLightStudy('a-light.jpg', '#e6d6ab'),

  // Text-free README picture (docs/readme/comics.jpg): CD jewel case, thick bound manga, and open manga revealing inked pages.
  readme: {
    file: 'comics.jpg',
    outPath: join(ROOT, 'docs', 'readme', 'comics.jpg'),
    width: 1200,
    height: 630,
    fov: 27,
    close: 0.38,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.50, 0.50],
      radius: [0.64, 0.72],
      grain: 0.003,
      shadows: [
        { x: 0.28, y: 0.56, rx: 0.14, ry: 0.22, strength: 0.42 },
        { x: 0.54, y: 0.53, rx: 0.13, ry: 0.28, strength: 0.45 },
        { x: 0.77, y: 0.53, rx: 0.14, ry: 0.28, strength: 0.44 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-kiri-01',
        pos: [14.85, -0.1, -55.8],
        rot: [-0.07, 0.24, -0.015],
        wear: 0.28,
        open: 0.54
      },
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [1.65, 0.05, -53.0],
        rot: [-0.07, -0.36, -0.015],
        wear: 0.44,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [-10.95, -0.7, -50.3],
        rot: [-0.05, 0.30, 0.02],
        wear: 0.46,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: null
  },

  // --- Best direction (A) adapted as social covers ---

  // X (Twitter) header 1500x500: logo & tagline clear of desktop and mobile bottom-left avatar (x < 360),
  // and objects comfortably inside mobile's central 1500x380 vertical crop (y: 60..440).
  x: {
    file: 'x.jpg',
    width: 1500,
    height: 500,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.72, 0.50],
      radius: [0.48, 0.72],
      grain: 0.003,
      shadows: [
        { x: 0.79, y: 0.55, rx: 0.10, ry: 0.28, strength: 0.45 },
        { x: 0.66, y: 0.60, rx: 0.11, ry: 0.21, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [23.2, 0.2, -58.5],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [13.2, -1.2, -52.5],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 374,
      y: 158,
      logoWidth: 354,
      tagline: TAGLINE,
      taglineGap: 18,
      taglineSize: 22
    }
  },

  // YouTube banner 2560x1440: logo, tagline AND hero pair inside central 1546x423 (x 507..2053, y 509..931),
  // with a real, softly lit wider shelf row continuing above and outside the safe band behind an atmospheric veil,
  // and a calm, dark lower third for full-bleed channel views.
  youtube: {
    file: 'youtube.jpg',
    width: 2560,
    height: 1440,
    fov: 26,
    close: 0.36,
    bend: 1.0,
    backdropZ: -230,
    backdropSize: [780, 480],
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.54, 0.43],
      radius: [0.58, 0.36],
      grain: 0.0025,
      lowerDark: 0.62,
      shadows: [
        { x: 0.68, y: 0.51, rx: 0.08, ry: 0.12, strength: 0.45 },
        { x: 0.58, y: 0.53, rx: 0.09, ry: 0.09, strength: 0.48 }
      ]
    },
    veil: {
      z: -166,
      size: [620, 380],
      color: [0.0022, 0.0017, 0.0034],
      baseAlpha: 0.74,
      upperLift: 0.66,
      lowerStart: 0.64,
      lowerAlpha: 0.96,
      centerDark: 0.86
    },
    items: [
      // Coherent upper shelf row (above y = 509, softly dimmed by the dark-room veil in front of it)
      { kind: 'volume', id: 'manga-kiri-01', pos: [-66.0, 27.5, -190.0], rot: [-0.10, 0.34, 0.015], wear: 0.32, open: 0 },
      { kind: 'cd', id: 'rain-skylight', pos: [-47.5, 25.8, -187.0], rot: [-0.08, 0.28, 0.02], wear: 0.38, open: 0, spin: 0.20 },
      { kind: 'volume', id: 'manga-harbor-03', pos: [-28.5, 27.2, -190.0], rot: [-0.10, 0.20, -0.01], wear: 0.35, open: 0 },
      { kind: 'cd', id: 'recordable', pos: [-9.0, 25.6, -187.0], rot: [-0.08, 0.10, 0.015], wear: 0.38, open: 0, spin: -0.14 },
      { kind: 'volume', id: 'manga-tram-01', pos: [10.0, 27.4, -190.0], rot: [-0.10, -0.14, -0.01], wear: 0.35, open: 0 },
      { kind: 'cd', id: 'salt-road', pos: [29.5, 25.8, -187.0], rot: [-0.08, -0.22, -0.02], wear: 0.38, open: 0, spin: 0.12 },
      { kind: 'volume', id: 'manga-orchard-05', pos: [49.0, 27.2, -190.0], rot: [-0.10, -0.32, -0.015], wear: 0.32, open: 0 },
      { kind: 'cd', id: 'night-bus', pos: [68.0, 25.8, -187.0], rot: [-0.08, -0.36, -0.02], wear: 0.36, open: 0, spin: -0.22 },
      // Outer left & right shelf flanks (strictly outside tablet 1855x423 crop x: 352..2207)
      { kind: 'volume', id: 'manga-tide-12', pos: [-80.5, 0.8, -189.0], rot: [-0.06, 0.36, 0.01], wear: 0.34, open: 0 },
      { kind: 'cd', id: 'cliff-road', pos: [-65.5, -0.8, -185.0], rot: [-0.05, 0.30, 0.02], wear: 0.40, open: 0, spin: 0.16 },
      { kind: 'cd', id: 'tale', pos: [65.5, -0.8, -185.0], rot: [-0.05, -0.28, -0.02], wear: 0.40, open: 0, spin: -0.10 },
      { kind: 'volume', id: 'manga-kiri-42', pos: [80.5, 0.8, -189.0], rot: [-0.06, -0.38, -0.015], wear: 0.30, open: 0 },
      // Hero pair inside central 1546x423 safe band (in front of the veil, full studio light)
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [22.8, 0.2, -145.5],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [12.9, -1.25, -139.2],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0.0001,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 562,
      y: 632,
      logoWidth: 468,
      tagline: TAGLINE_ES,
      taglineGap: 20,
      taglineSize: 26.5
    }
  },

  // Facebook cover 1640x624 (820x312 @2x): Spanish tagline; logo and objects comfortably inside mobile 16:9 crop (1109x624, x: 266..1375)
  // and lifted clear of both desktop bottom-left and mobile bottom-left/center profile avatars.
  facebook: {
    file: 'facebook.jpg',
    width: 1640,
    height: 624,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.66, 0.42],
      radius: [0.46, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.72, y: 0.45, rx: 0.10, ry: 0.25, strength: 0.45 },
        { x: 0.60, y: 0.50, rx: 0.11, ry: 0.19, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [15.4, 2.55, -60.5],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [6.5, 1.15, -54.5],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 342,
      y: 162,
      logoWidth: 342,
      tagline: TAGLINE_ES,
      taglineGap: 18,
      taglineSize: 20
    }
  },

  // TikTok cover 1920x960 (2:1): Spanish tagline; balanced split cleanly inside the central 75% safe box (x: 240..1680, y: 120..840).
  tiktok: {
    file: 'tiktok.jpg',
    width: 1920,
    height: 960,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.67, 0.50],
      radius: [0.54, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.75, y: 0.55, rx: 0.12, ry: 0.27, strength: 0.45 },
        { x: 0.60, y: 0.60, rx: 0.13, ry: 0.20, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [12.4, 0.3, -56.2],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [3.2, -1.2, -50.4],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 256,
      y: 374,
      logoWidth: 460,
      tagline: TAGLINE_ES,
      taglineGap: 24,
      taglineSize: 27.5
    }
  },

  // GitHub repository social preview 1280x640 (2:1, official GitHub recommended size, >= 40px safe margin).
  github: {
    file: 'github.jpg',
    width: 1280,
    height: 640,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0016, 0.0012, 0.0026],
      pool: [0.70, 0.50],
      radius: [0.54, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.78, y: 0.56, rx: 0.13, ry: 0.28, strength: 0.45 },
        { x: 0.61, y: 0.61, rx: 0.14, ry: 0.21, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [13.8, 0.3, -51.8],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [3.6, -1.35, -46.0],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 84,
      y: 244,
      logoWidth: 356,
      tagline: TAGLINE,
      taglineGap: 18,
      taglineSize: 23
    }
  },

  // Reddit profile banner 1920x384 (5:1): centre-only composition inside central mobile-safe third (x: 560..1360),
  // clear of bottom-left avatar overlap, with calm dark studio falloff to the edges.
  reddit: {
    file: 'reddit.jpg',
    width: 1920,
    height: 384,
    fov: 26,
    close: 0.36,
    bend: 1.0,
    backdropZ: -160,
    backdropSize: [780, 220],
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.56, 0.50],
      radius: [0.30, 0.78],
      grain: 0.0025,
      shadows: [
        { x: 0.65, y: 0.54, rx: 0.05, ry: 0.34, strength: 0.45 },
        { x: 0.58, y: 0.58, rx: 0.06, ry: 0.26, strength: 0.48 }
      ]
    },
    items: [
      // Hero pair inside central mobile-safe third (x: ~990..1340)
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [17.8, 0.15, -52.5],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [8.4, -1.15, -47.2],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 636,
      y: 98,
      logoWidth: 306,
      tagline: TAGLINE,
      taglineGap: 15,
      taglineSize: 19
    }
  },

  // Vertical video cover 1080x1920 (9:16, Spanish — Reels / TikTok / Shorts)
  'vertical-cover': {
    file: 'vertical-cover.jpg',
    width: 1080,
    height: 1920,
    fov: 28,
    wide: 0.5625,
    close: 0.36,
    bend: 1.0,
    backdropZ: -160,
    backdropSize: [320, 420],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.50, 0.44],
      radius: [0.70, 0.34],
      grain: 0.003,
      shadows: [
        { x: 0.62, y: 0.42, rx: 0.22, ry: 0.16, strength: 0.45 },
        { x: 0.40, y: 0.44, rx: 0.25, ry: 0.13, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [5.4, 6.2, -127.0],
        rot: [-0.07, -0.44, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [-3.9, 4.8, -121.0],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0.0001,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'center',
      x: 540,
      y: 1136,
      logoWidth: 504,
      tagline: TAGLINE_ES,
      taglineGap: 24,
      taglineSize: 29
    }
  },

  // Vertical video cover 1080x1920 (9:16, English — for X)
  'vertical-cover-en': {
    file: 'vertical-cover-en.jpg',
    width: 1080,
    height: 1920,
    fov: 28,
    wide: 0.5625,
    close: 0.36,
    bend: 1.0,
    backdropZ: -160,
    backdropSize: [320, 420],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.50, 0.44],
      radius: [0.70, 0.34],
      grain: 0.003,
      shadows: [
        { x: 0.62, y: 0.42, rx: 0.22, ry: 0.16, strength: 0.45 },
        { x: 0.40, y: 0.44, rx: 0.25, ry: 0.13, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [5.4, 6.2, -127.0],
        rot: [-0.07, -0.44, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [-3.9, 4.8, -121.0],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0.0001,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'center',
      x: 540,
      y: 1136,
      logoWidth: 504,
      tagline: TAGLINE,
      taglineGap: 24,
      taglineSize: 31
    }
  }
}

/**
 * Builds the 6-slide vertical carousel (1080x1350, 4:5) in Spanish ('es') or English ('en').
 * Every slide 1-5 locks its heading to the exact same position (x: 92, y: 108, size: 58).
 * @param {'es' | 'en'} lang
 */
function makeCarouselShots(lang) {
  const pre = lang === 'es' ? 'carousel' : 'carousel-en'
  const copy = lang === 'es'
    ? {
        h1: 'Discos, cómics y libros juntos.',
        h2: 'Cada tomo con su grosor real.',
        h3: 'Abrilo y empezá a leer.',
        h4: 'Escuchá un disco mientras leés.',
        h5: 'Se gasta con el uso.',
        tagline: TAGLINE_ES,
        free: 'Gratis'
      }
    : {
        h1: 'CDs, comics and books together.',
        h2: 'Every volume, its real thickness.',
        h3: 'Open it and start reading.',
        h4: 'Play a disc while you read.',
        h5: 'It wears with use.',
        tagline: TAGLINE,
        free: 'Free'
      }
  const head = (/** @type {string} */ headline, fadeTop = false) => ({
    theme: /** @type {const} */ ('dark'),
    align: /** @type {const} */ ('headline'),
    x: 92,
    y: 108,
    headline,
    headlineSize: 58,
    maxWidth: 896,
    fadeTop
  })

  return {
    // Slide 1: Stop-scroll full-frame mixed shelf (two tiered rows filling the frame edge-to-edge with depth)
    [`${pre}-1`]: {
      file: `${pre}-1.jpg`,
      width: 1080,
      height: 1350,
      fov: 32,
      wide: 0.8,
      close: 0.36,
      bend: 1.0,
      backdropZ: -175,
      backdropSize: [360, 420],
      backdrop: {
        center: [0.0110, 0.0086, 0.0170],
        edge: [0.0012, 0.0009, 0.0020],
        pool: [0.50, 0.62],
        radius: [0.85, 0.58],
        grain: 0.003,
        shadows: [
          { x: 0.50, y: 0.72, rx: 0.55, ry: 0.28, strength: 0.42 }
        ]
      },
      veil: {
        z: -86,
        size: [280, 320],
        color: [0.0020, 0.0016, 0.0032],
        baseAlpha: 0.56,
        upperLift: 0.48,
        lowerStart: 0.99,
        lowerAlpha: 0.56,
        centerDark: 0.46
      },
      items: [
        // Upper/back shelf row receding in depth behind the atmospheric veil (fills upper-mid frame)
        { kind: 'volume', id: 'manga-orchard-05', pos: [-26.5, 6.2, -106.0], rot: [-0.08, 0.36, 0.015], wear: 0.30, open: 0 },
        { kind: 'cd', id: 'cliff-road', pos: [-16.2, 4.8, -101.0], rot: [-0.06, 0.28, 0.02], wear: 0.38, open: 0.0001, spin: 0.12 },
        { kind: 'volume', id: 'comic-canyon-03', pos: [-5.8, 7.0, -108.0], rot: [-0.08, 0.22, 0.01], wear: 0.32, open: 0 },
        { kind: 'cd', id: 'recordable', pos: [4.6, 4.9, -101.0], rot: [-0.06, -0.18, -0.015], wear: 0.42, open: 0.0001, spin: -0.14 },
        { kind: 'volume', id: 'manga-harbor-03', pos: [14.8, 6.0, -105.0], rot: [-0.08, -0.26, -0.01], wear: 0.30, open: 0 },
        { kind: 'cd', id: 'salt-road', pos: [25.0, 4.8, -101.0], rot: [-0.06, -0.34, -0.02], wear: 0.36, open: 0.0001, spin: 0.18 },
        // Foreground hero shelf row near the camera — large, tactile, bleeding cleanly across left & right edges
        { kind: 'volume', id: 'manga-kiri-01', pos: [-22.4, -9.2, -74.0], rot: [-0.08, 0.48, 0.015], wear: 0.36, open: 0 },
        { kind: 'cd', id: 'rain-skylight', pos: [-13.4, -10.8, -67.5], rot: [-0.06, 0.38, 0.02], wear: 0.42, open: 0.0001, spin: 0.16 },
        { kind: 'volume', id: 'manga-tram-01', pos: [22.8, -8.8, -73.5], rot: [-0.08, -0.48, -0.015], wear: 0.40, open: 0 },
        { kind: 'volume', id: 'comic-orbital-14', pos: [11.8, -7.2, -68.5], rot: [-0.07, -0.34, -0.02], wear: 0.36, open: 0 },
        { kind: 'volume', id: 'manga-solar-07', pos: [-5.2, -7.6, -62.0], rot: [-0.07, 0.28, 0.01], wear: 0.48, open: 0 },
        { kind: 'cd', id: 'take-one-out', pos: [2.8, -10.0, -56.0], rot: [-0.05, -0.22, -0.02], wear: 0.48, open: 0.0001, spin: 0.08 }
      ],
      overlay: head(copy.h1, true)
    },

    // Slide 2: A volume out, showing its real thickness
    [`${pre}-2`]: {
      file: `${pre}-2.jpg`,
      width: 1080,
      height: 1350,
      fov: 27,
      wide: 0.8,
      close: 0.42,
      bend: 1.0,
      backdropZ: -165,
      backdropSize: [340, 380],
      backdrop: {
        center: [0.0110, 0.0086, 0.0170],
        edge: [0.0014, 0.0011, 0.0024],
        pool: [0.50, 0.56],
        radius: [0.62, 0.44],
        grain: 0.003,
        shadows: [
          { x: 0.51, y: 0.62, rx: 0.24, ry: 0.28, strength: 0.46 }
        ]
      },
      items: [
        {
          kind: 'volume',
          id: 'manga-tram-01',
          pos: [0.4, -3.2, -62.0],
          rot: [0.16, 0.82, -0.04],
          wear: 0.38,
          open: 0
        }
      ],
      overlay: head(copy.h2)
    },

    // Slide 3: Open and being read — Shelfworn's real WebGL2 open-book reader (src/reader/paint.js)
    // showing two large inked manga pages with drawings and one page actively turning mid-curl.
    [`${pre}-3`]: {
      file: `${pre}-3.jpg`,
      width: 1080,
      height: 1350,
      mode: 'reader',
      light: 0.14,
      backdrop: {
        center: [0.0105, 0.0082, 0.0160],
        edge: [0.0014, 0.0011, 0.0024],
        pool: [0.50, 0.56],
        radius: [0.74, 0.46],
        grain: 0.003,
        shadows: [
          { x: 0.50, y: 0.56, rx: 0.46, ry: 0.28, strength: 0.46 }
        ]
      },
      reader: {
        kind: 'manga',
        lang,
        way: -1,
        pages: [2, 3, 5, 6], // [rightFlat, turningFront, turningBack, leftUnder]
        pageWidth: 468,
        pageHeight: 676,
        top: 392,
        thick: [24, 18],
        sheets: [44, 52],
        light: 0.04,
        turn: { edge: 0.14, along: 0.56, tilt: 0.15, hold: 0.72 }
      },
      items: [],
      overlay: head(copy.h3, false)
    },

    // Slide 4: Music playing while reading — open CD jewel case clearly FIRST in foreground lower-left,
    // with generous studio room separating it from the secondary open full-color comic receding upper-right.
    [`${pre}-4`]: {
      file: `${pre}-4.jpg`,
      width: 1080,
      height: 1350,
      fov: 28,
      wide: 0.8,
      close: 0.58,
      bend: 1.0,
      backdropZ: -185,
      backdropSize: [380, 420],
      backdrop: {
        center: [0.0105, 0.0082, 0.0160],
        edge: [0.0014, 0.0011, 0.0024],
        pool: [0.46, 0.64],
        radius: [0.70, 0.48],
        grain: 0.003,
        shadows: [
          { x: 0.63, y: 0.41, rx: 0.30, ry: 0.18, strength: 0.40 },
          { x: 0.44, y: 0.75, rx: 0.42, ry: 0.18, strength: 0.48 }
        ]
      },
      items: [
        // Secondary: real open full-color comic receding upper-right with two illustrated comic pages
        {
          kind: 'volume',
          id: 'comic-orbital-14',
          cacheKey: `comic-spread-${lang}`,
          readerSpread: { kind: 'comic', lang, pages: [2, 3] },
          pos: [10.6, 8.8, -148.0],
          rot: [-0.08, -0.22, -0.02],
          wear: 0.30,
          open: 2.54,
          flex: 0.04
        },
        // Primary hero (clearly FIRST): real open CD jewel case large & close in foreground lower-left
        {
          kind: 'cd',
          id: 'take-one-out',
          pos: [6.4, -10.2, -77.5],
          rot: [-0.06, 0.16, 0.015],
          wear: 0.42,
          open: 0.86,
          spin: 0.36,
          playingTrack: 1,
          tracks: ['Still Life', 'Morning Glass', 'Old Key', 'Last Train'],
          gauge: { track: 0.44, trackShows: 1, volume: 0.72, volumeShows: 0 }
        }
      ],
      overlay: head(copy.h4)
    },

    // Slide 5: New (wear = 0) beside worn (wear = 1.0, real app maximum via volumeWear + setWear)
    // on deep dark Night Tram 9 so rubbed pale corners, fore-edge wear, and spine creases read clearly at 400 px.
    [`${pre}-5`]: {
      file: `${pre}-5.jpg`,
      width: 1080,
      height: 1350,
      fov: 27,
      wide: 0.8,
      close: 1.0,
      bend: 1.0,
      backdropZ: -165,
      backdropSize: [340, 380],
      backdrop: {
        center: [0.0105, 0.0082, 0.0160],
        edge: [0.0014, 0.0011, 0.0024],
        pool: [0.50, 0.56],
        radius: [0.74, 0.46],
        grain: 0.003,
        shadows: [
          { x: 0.32, y: 0.59, rx: 0.19, ry: 0.25, strength: 0.44 },
          { x: 0.68, y: 0.59, rx: 0.19, ry: 0.25, strength: 0.44 }
        ]
      },
      items: [
        // Left: untouched brand-new volume (wear: 0)
        {
          kind: 'volume',
          id: 'manga-tram-01',
          cacheKey: 'tram-new',
          pos: [-6.15, -2.6, -67.5],
          rot: [-0.04, 0.24, 0.01],
          wear: 0,
          open: 0
        },
        // Right: heavily loved volume (wear: 1.0, real app maximum via src/worn.js volumeWear)
        {
          kind: 'volume',
          id: 'manga-tram-01',
          cacheKey: 'tram-worn',
          pos: [6.45, -2.6, -67.5],
          rot: [-0.04, 0.24, 0.01],
          wear: 1.0,
          open: 0
        }
      ],
      overlay: head(copy.h5)
    },

    // Slide 6: Closing slide — hero pair above exact vector logo, tagline, Free/Gratis, shelfworn.dev
    [`${pre}-6`]: {
      file: `${pre}-6.jpg`,
      width: 1080,
      height: 1350,
      fov: 28,
      wide: 0.8,
      close: 0.36,
      bend: 1.0,
      backdropZ: -165,
      backdropSize: [340, 380],
      backdrop: {
        center: [0.0105, 0.0082, 0.0160],
        edge: [0.0014, 0.0011, 0.0024],
        pool: [0.50, 0.38],
        radius: [0.72, 0.42],
        grain: 0.003,
        shadows: [
          { x: 0.62, y: 0.39, rx: 0.22, ry: 0.21, strength: 0.45 },
          { x: 0.40, y: 0.42, rx: 0.24, ry: 0.16, strength: 0.48 }
        ]
      },
      items: [
        {
          kind: 'volume',
          id: 'manga-solar-07',
          pos: [5.4, 5.2, -88.0],
          rot: [-0.07, -0.44, -0.02],
          wear: 0.48,
          open: 0
        },
        {
          kind: 'cd',
          id: 'take-one-out',
          pos: [-3.9, 3.8, -82.4],
          rot: [-0.05, 0.24, 0.025],
          wear: 0.48,
          open: 0.0001,
          spin: 0.08
        }
      ],
      overlay: {
        theme: /** @type {const} */ ('dark'),
        align: /** @type {const} */ ('closing'),
        x: 540,
        y: 892,
        logoWidth: 486,
        tagline: copy.tagline,
        taglineGap: 26,
        taglineSize: 33,
        footer: [copy.free, 'shelfworn.dev'],
        footerGap: 28,
        footerSize: 28
      }
    }
  }
}

Object.assign(SHOTS, makeCarouselShots('es'), makeCarouselShots('en'))

/**
 * Proposed replacement pictures for the website and both READMEs (rendered into dist/marca/web/ for owner review).
 */
const WEB_SHOTS = {
  // Replaces pre-comics docs/readme/0-shelfworn-*.svg (audio-only hero)
  'readme-hero': {
    file: 'readme-hero.jpg',
    outPath: join(WEB_OUT_DIR, 'readme-hero.jpg'),
    width: 1200,
    height: 520,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdropZ: -170,
    backdropSize: [440, 260],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.50, 0.62],
      radius: [0.76, 0.62],
      grain: 0.003,
      shadows: [
        { x: 0.50, y: 0.72, rx: 0.42, ry: 0.24, strength: 0.44 }
      ]
    },
    items: [
      { kind: 'cd', id: 'rain-skylight', pos: [-22.5, -4.6, -74.0], rot: [-0.05, 0.38, 0.02], wear: 0.38, open: 0.0001, spin: 0.14 },
      { kind: 'volume', id: 'manga-kiri-01', pos: [-11.8, -3.5, -70.0], rot: [-0.06, 0.28, 0.01], wear: 0.34, open: 0 },
      { kind: 'cd', id: 'take-one-out', pos: [-1.0, -4.4, -64.5], rot: [-0.05, 0.18, 0.015], wear: 0.46, open: 0.0001, spin: 0.08 },
      { kind: 'volume', id: 'manga-solar-07', pos: [9.8, -3.3, -68.5], rot: [-0.06, -0.28, -0.015], wear: 0.44, open: 0 },
      { kind: 'volume', id: 'comic-orbital-14', pos: [21.5, -2.5, -78.0], rot: [-0.06, -0.36, -0.02], wear: 0.34, open: 0 }
    ],
    overlay: {
      theme: 'dark',
      align: 'center',
      x: 600,
      y: 34,
      logoWidth: 320,
      tagline: null
    }
  },

  // Replaces pre-comics docs/readme/4-views-*.svg (CD-only views) — real 3D Cascade/Arc mixed shelf
  'readme-views': {
    file: 'readme-views.jpg',
    outPath: join(WEB_OUT_DIR, 'readme-views.jpg'),
    width: 1200,
    height: 630,
    fov: 32,
    close: 0.32,
    bend: 1.0,
    backdropZ: -190,
    backdropSize: [520, 320],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.50, 0.52],
      radius: [0.76, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.50, y: 0.56, rx: 0.44, ry: 0.30, strength: 0.42 }
      ]
    },
    items: [
      { kind: 'volume', id: 'manga-orchard-05', pos: [-34.0, -5.2, -88.0], rot: [-0.14, 0.54, 0.03], wear: 0.30, open: 0 },
      { kind: 'cd', id: 'cliff-road', pos: [-22.8, -3.6, -77.0], rot: [-0.16, 0.38, 0.02], wear: 0.38, open: 0.0001, spin: 0.14 },
      { kind: 'volume', id: 'comic-canyon-03', pos: [-11.5, -1.2, -68.0], rot: [-0.18, 0.22, 0.01], wear: 0.32, open: 0 },
      { kind: 'cd', id: 'take-one-out', pos: [-0.8, 0.2, -55.0], rot: [-0.20, -0.18, -0.02], wear: 0.48, open: 0.0001, spin: 0.08 },
      { kind: 'volume', id: 'manga-solar-07', pos: [11.4, 2.0, -59.5], rot: [-0.18, -0.42, -0.02], wear: 0.44, open: 0 },
      { kind: 'cd', id: 'rain-skylight', pos: [22.6, 4.0, -68.0], rot: [-0.15, -0.58, -0.02], wear: 0.40, open: 0.0001, spin: -0.10 },
      { kind: 'volume', id: 'manga-tram-01', pos: [33.0, 5.8, -79.0], rot: [-0.12, -0.68, -0.03], wear: 0.38, open: 0 }
    ],
    overlay: null
  },

  // Replaces old 0.4.0 docs/readme/7-menu-en-*.svg — real 0.5.0 createMenu (Collection + All/Music/Comics + Comic folders + Wear)
  'readme-menu-en': {
    file: 'readme-menu-en.jpg',
    outPath: join(WEB_OUT_DIR, 'readme-menu-en.jpg'),
    width: 1280,
    height: 760,
    fov: 32,
    close: 0.32,
    bend: 1.0,
    menuLang: 'en',
    backdropZ: -190,
    backdropSize: [520, 340],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.32, 0.52],
      radius: [0.56, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.30, y: 0.56, rx: 0.32, ry: 0.30, strength: 0.44 }
      ]
    },
    items: [
      { kind: 'volume', id: 'manga-kiri-01', pos: [-30.0, -2.0, -76.0], rot: [-0.08, 0.46, 0.015], wear: 0.34, open: 0 },
      { kind: 'cd', id: 'rain-skylight', pos: [-21.0, -3.5, -67.0], rot: [-0.06, 0.36, 0.02], wear: 0.40, open: 0.0001, spin: 0.12 },
      { kind: 'volume', id: 'manga-solar-07', pos: [-11.5, -1.6, -59.0], rot: [-0.07, 0.26, 0.01], wear: 0.46, open: 0 },
      { kind: 'cd', id: 'take-one-out', pos: [-2.8, -3.0, -52.5], rot: [-0.05, 0.18, 0.02], wear: 0.48, open: 0.0001, spin: 0.08 },
      { kind: 'volume', id: 'comic-orbital-14', pos: [6.8, -1.2, -62.0], rot: [-0.07, -0.26, -0.015], wear: 0.32, open: 0 }
    ],
    overlay: null
  },

  // Replaces old 0.4.0 docs/readme/7-menu-es-*.svg — real 0.5.0 createMenu in Spanish
  'readme-menu-es': {
    file: 'readme-menu-es.jpg',
    outPath: join(WEB_OUT_DIR, 'readme-menu-es.jpg'),
    width: 1280,
    height: 760,
    fov: 32,
    close: 0.32,
    bend: 1.0,
    menuLang: 'es',
    backdropZ: -190,
    backdropSize: [520, 340],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.32, 0.52],
      radius: [0.56, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.30, y: 0.56, rx: 0.32, ry: 0.30, strength: 0.44 }
      ]
    },
    items: [
      { kind: 'volume', id: 'manga-kiri-01', pos: [-30.0, -2.0, -76.0], rot: [-0.08, 0.46, 0.015], wear: 0.34, open: 0 },
      { kind: 'cd', id: 'rain-skylight', pos: [-21.0, -3.5, -67.0], rot: [-0.06, 0.36, 0.02], wear: 0.40, open: 0.0001, spin: 0.12 },
      { kind: 'volume', id: 'manga-solar-07', pos: [-11.5, -1.6, -59.0], rot: [-0.07, 0.26, 0.01], wear: 0.46, open: 0 },
      { kind: 'cd', id: 'take-one-out', pos: [-2.8, -3.0, -52.5], rot: [-0.05, 0.18, 0.02], wear: 0.48, open: 0.0001, spin: 0.08 },
      { kind: 'volume', id: 'comic-orbital-14', pos: [6.8, -1.2, -62.0], rot: [-0.07, -0.26, -0.015], wear: 0.32, open: 0 }
    ],
    overlay: null
  },

  // Replaces pre-comics docs/readme/6-back-*.svg (CD-only spine shelf) — real mixed spine shelf with active CD pulled slightly out
  'readme-back': {
    file: 'readme-back.jpg',
    outPath: join(WEB_OUT_DIR, 'readme-back.jpg'),
    width: 1200,
    height: 420,
    fov: 38,
    close: 0.34,
    bend: 1.0,
    backdropZ: -135,
    backdropSize: [380, 180],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.50, 0.50],
      radius: [0.76, 0.72],
      grain: 0.003,
      shadows: [
        { x: 0.50, y: 0.56, rx: 0.48, ry: 0.32, strength: 0.40 }
      ]
    },
    items: [
      { kind: 'volume', id: 'manga-orchard-05', pos: [-26.2, 1.0, -45.5], rot: [0, -1.45, 0], wear: 0.30, open: 0 },
      { kind: 'cd', id: 'cliff-road', pos: [-22.4, -1.5, -44.2], rot: [0, 1.54, 0], wear: 0.36, open: 0 },
      { kind: 'volume', id: 'manga-kiri-01', pos: [-18.4, 1.0, -43.5], rot: [0, -1.48, 0], wear: 0.34, open: 0 },
      { kind: 'volume', id: 'manga-harbor-03', pos: [-14.2, 1.0, -43.2], rot: [0, 1.52, 0], wear: 0.28, open: 0 },
      { kind: 'cd', id: 'rain-skylight', pos: [-10.0, -1.5, -42.4], rot: [0, 1.55, 0], wear: 0.40, open: 0 },
      { kind: 'volume', id: 'manga-tram-01', pos: [-5.6, 1.0, -42.5], rot: [0, -1.52, 0], wear: 0.38, open: 0 },
      // Active CD slightly pulled out of the row
      { kind: 'cd', id: 'take-one-out', pos: [-0.4, -1.5, -36.8], rot: [0, 1.38, 0], wear: 0.48, open: 0, spin: 0.08 },
      { kind: 'volume', id: 'manga-solar-07', pos: [4.8, 1.0, -42.4], rot: [0, -1.54, 0], wear: 0.44, open: 0 },
      { kind: 'cd', id: 'salt-road', pos: [9.4, -1.5, -42.6], rot: [0, 1.58, 0], wear: 0.36, open: 0 },
      { kind: 'volume', id: 'manga-tide-12', pos: [13.8, 1.0, -43.2], rot: [0, 1.62, 0], wear: 0.32, open: 0 },
      { kind: 'cd', id: 'night-bus', pos: [18.2, -1.5, -43.8], rot: [0, 1.64, 0], wear: 0.38, open: 0 },
      { kind: 'volume', id: 'manga-kiri-42', pos: [22.4, 1.0, -44.6], rot: [0, -1.62, 0], wear: 0.32, open: 0 },
      { kind: 'cd', id: 'tale', pos: [26.4, -1.5, -45.6], rot: [0, 1.68, 0], wear: 0.36, open: 0 }
    ],
    overlay: null
  }
}

/** Reads the exact real wordmark SVG and adjusts only its cream fill for light paper when needed. @param {'dark' | 'light' | 'light-ink'} theme */
async function loadWordmark(theme) {
  const raw = await readFile(join(ROOT, 'web', 'static', 'wordmark.svg'), 'utf8')
  if (theme === 'light-ink') return raw.replaceAll('#F5EBDD', '#1c1722')
  if (theme === 'light') return raw.replaceAll('#F5EBDD', '#18131E')
  return raw
}

function buildStudioHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Shelfworn Clean Brand Studio</title>
<link rel="icon" href="data:," />
<script type="importmap">
{
  "imports": {
    "three": "/vendor/three/build/three.module.js",
    "three/addons/": "/vendor/three/examples/jsm/"
  }
}
</script>
<link rel="stylesheet" href="/style.css" />
<style>
  @font-face {
    font-family: "Schibsted Grotesk";
    src: url("/font/schibsted-grotesk.woff2") format("woff2");
    font-weight: 400 900;
    font-display: block;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: #000;
    font-family: "Schibsted Grotesk", system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  #stage, #reader-stage, #composite-stage {
    position: fixed; inset: 0; width: 100%; height: 100%; display: block;
  }
  #reader-stage, #composite-stage { display: none; }
  #more, #fresh { display: none !important; }
  #overlay {
    position: fixed; inset: 0; pointer-events: none; z-index: 4;
  }
  .top-fade {
    position: absolute; left: 0; right: 0; top: 0; height: 340px;
    background: linear-gradient(180deg, rgba(11, 9, 15, 0.94) 0%, rgba(11, 9, 15, 0.72) 56%, rgba(11, 9, 15, 0) 100%);
  }
  .brand-lockup {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  .brand-lockup.center {
    align-items: center;
    text-align: center;
  }
  .brand-lockup svg, .brand-bar svg {
    display: block;
    height: auto;
  }
  .tagline {
    margin: 0;
    font-weight: 400;
    letter-spacing: -0.012em;
    line-height: 1.25;
    white-space: nowrap;
  }
  .theme-dark .tagline {
    color: rgba(245, 235, 221, 0.78);
  }
  .theme-light .tagline {
    color: rgba(24, 19, 30, 0.78);
  }
  .theme-light-ink .tagline {
    color: rgba(28, 23, 34, 0.74);
  }
  .brand-bar {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .slide-headline {
    position: absolute;
    margin: 0;
    color: #f5ebdd;
    font-weight: 600;
    letter-spacing: -0.025em;
    line-height: 1.08;
    text-wrap: balance;
  }
  .closing-footer {
    display: flex;
    align-items: center;
    gap: 18px;
    margin: 0;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: rgba(245, 235, 221, 0.88);
  }
  .closing-footer .dot {
    color: #e0568f;
  }
  .closing-footer .site {
    color: rgba(245, 235, 221, 0.72);
    font-weight: 400;
  }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<canvas id="reader-stage"></canvas>
<canvas id="composite-stage"></canvas>
<div id="overlay"></div>
<button id="more" hidden></button>
<button id="fresh" hidden></button>
<dialog id="menu"></dialog>
<script type="module">
import {
  Box3, Euler, Mesh, PlaneGeometry, Quaternion, Scene, ShaderMaterial, Vector2, Vector3
} from 'three'
import { createStage, maskTexture, skinTexture } from '/src/stage.js'
import { discPrint, spineLabel, trackList } from '/src/art.js'
import { listLayout } from '/src/tracklist.js'
import { loadFaces } from '/src/lettering.js'
import { volumeWear, wearSeed } from '/src/worn.js'
import { createVolumeObject } from '/src/volume/volume.js'
import { halfExtentsOf, metricsOf } from '/src/volume/metrics.js'
import { createPainter } from '/src/reader/paint.js'
import { createMenu } from '/src/menu.js'
import { WORDS } from '/src/words.js'
import { SAMPLE_VOLUMES, drawInteriorPage, madeUp } from '/tools/volume/artwork.js'

const canvas = document.getElementById('stage')
const readerCanvas = document.getElementById('reader-stage')
const compositeCanvas = document.getElementById('composite-stage')
const overlay = document.getElementById('overlay')
const menuEl = document.getElementById('menu')
const moreBtn = document.getElementById('more')

await Promise.all([document.fonts.ready, loadFaces()])
const stage = await createStage(canvas, { light: () => false })
stage.look({ shine: 'full', shadows: 'off', detail: 0 })

let readerPainter = null
const readerTexCache = new Map()
const readerCanvasCache = new Map()
let appMenu = null
let menuLangNow = 'en'

function ensureMenu() {
  if (appMenu) return appMenu
  const noop = () => {}
  appMenu = createMenu(moreBtn, menuEl, {
    act: {
      before: noop, play: noop, after: noop, locate: noop, mute: noop,
      closer: noop, farther: noop, normal: noop, full: noop,
      first: noop, groupBefore: noop, groupAfter: noop, last: noop,
      guides: noop, folders: noop, comicFolders: noop, touches: noop,
      lyrics: noop, report: noop, quit: noop, tutorial: noop
    },
    video: { choose: noop, set: noop },
    changeView: noop,
    lyricsFocus: () => false,
    lyricsChoose: () => false,
    gamepad: noop,
    camera: noop,
    seek: noop,
    volume: noop,
    touchVolume: noop,
    order: noop,
    view: noop,
    show: noop,
    taste: noop,
    wear: noop,
    reading: () => false,
    speak: noop,
    now: () => ({
      playing: true,
      sounds: 'Various Artists — Take One Out',
      place: { at: 84, of: 204 },
      seeks: true,
      level: 0.8,
      muted: false,
      video: { preset: 'auto', values: { scale: 1, aa: 4, detail: 0, cap: 0, glass: 'full', shadows: 'off', motion: 'full' }, picked: 'high', shape: true },
      zoom: 1,
      zoomed: false,
      canZoomOut: true,
      canZoomIn: true,
      full: false,
      canFill: true,
      order: 'artist',
      view: 'skewed',
      guides: true,
      touches: true,
      touchLevel: 0.6,
      lyrics: false,
      folders: true,
      comics: true,
      medium: 'all',
      collection: 'all',
      tastes: { light: 0.25, sound: 0.7 },
      worn: { on: true, level: 0.5 },
      reports: true,
      guide: true,
      language: menuLangNow
    })
  }, { panel: document.createElement('dialog'), open: noop, pad: noop })
  return appMenu
}

async function fetchReaderCanvas(kind, lang, pageNum) {
  const key = \`\${kind}:\${lang}:\${pageNum}\`
  if (readerCanvasCache.has(key)) return readerCanvasCache.get(key)
  const res = await fetch(\`/reader-page/\${kind}/\${lang}/\${pageNum}.png\`)
  const bmp = await createImageBitmap(await res.blob())
  const c = document.createElement('canvas')
  c.width = bmp.width
  c.height = bmp.height
  c.getContext('2d').drawImage(bmp, 0, 0)
  bmp.close()
  readerCanvasCache.set(key, c)
  return c
}

async function fetchReaderTexture(painter, kind, lang, pageNum) {
  const key = \`\${kind}:\${lang}:\${pageNum}\`
  if (readerTexCache.has(key)) return readerTexCache.get(key)
  const res = await fetch(\`/reader-page/\${kind}/\${lang}/\${pageNum}.png\`)
  const bmp = await createImageBitmap(await res.blob())
  const tex = painter.page(bmp)
  bmp.close()
  readerTexCache.set(key, tex)
  return tex
}

/** Cache loaded CD skins and 3D volumes across shots in one browser session. */
const cdCache = new Map()
const volCache = new Map()

function pixelsOf(c, dim = 1) {
  const ctx = c.getContext('2d', { willReadFrequently: true })
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height)
  if (dim < 0.999) {
    for (let i = 0; i < data.length; i += 4) {
      data[i] = Math.round(data[i] * dim)
      data[i + 1] = Math.round(data[i + 1] * dim)
      data[i + 2] = Math.round(data[i + 2] * dim)
    }
  }
  return { data, width, height }
}

function dimCanvas(src, dim = 1) {
  if (dim >= 0.999) return src
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  const g = c.getContext('2d')
  g.drawImage(src, 0, 0)
  g.fillStyle = \`rgba(8, 6, 12, \${(1 - dim).toFixed(3)})\`
  g.fillRect(0, 0, c.width, c.height)
  return c
}

async function getCdSkin(disc, dim = 1, tracks = null, playingTrack = -1) {
  const key = \`\${disc.id}:\${dim}:\${tracks ? tracks.join('|') : ''}\`
  if (cdCache.has(key)) return cdCache.get(key)
  const res = await fetch(disc.cover)
  const bmp = await createImageBitmap(await res.blob())
  const printCanvas = discPrint(bmp, disc, 1024)
  const labelCanvas = spineLabel(bmp, disc, 256)
  let list = null
  if (tracks && tracks.length) {
    const made = trackList(bmp, disc, tracks, 1408)
    const { rows } = listLayout(tracks.length)
    list = {
      ink: maskTexture(pixelsOf(made.list, 1), stage.anisotropy),
      vivid: [224, 86, 143],
      lit: [
        { rect: playingTrack >= 0 ? rows[playingTrack] ?? null : null, amount: 1 },
        { rect: null, amount: 0 },
        { rect: null, amount: 0 }
      ],
      mark: 0
    }
  }
  bmp.close()
  const skin = {
    print: skinTexture(pixelsOf(printCanvas, dim), stage.anisotropy),
    label: skinTexture(pixelsOf(labelCanvas, dim), stage.anisotropy),
    native: 1024,
    list
  }
  cdCache.set(key, skin)
  return skin
}

async function getVolume(id, dim = 1, cacheKey = '', spreadPages = null, readerSpread = null) {
  const key = \`\${id}:\${dim}:\${cacheKey}\`
  if (volCache.has(key)) return volCache.get(key)
  const vol = SAMPLE_VOLUMES.find((v) => v.id === id)
  if (!vol) throw new Error('Unknown sample volume: ' + id)
  const art = madeUp(vol, 1024)
  const marks = volumeWear(vol.id, 1, { width: 256, height: 384, rtl: vol.rtl })
  const dress = dim < 0.999
    ? {
        ...art.dress,
        spine: dimCanvas(art.dress.spine, dim),
        back: dimCanvas(art.dress.back, dim),
        block: dimCanvas(art.dress.block, dim)
      }
    : art.dress
  const obj = createVolumeObject(vol, {
    room: stage.room,
    anisotropy: stage.anisotropy,
    fine: true,
    screen: stage.size,
    wearPixels: marks,
    frontCover: dimCanvas(art.frontCover, dim),
    dress
  })
  if (readerSpread && readerSpread.pages?.length === 2) {
    const [leftImg, rightImg] = await Promise.all([
      fetchReaderCanvas(readerSpread.kind, readerSpread.lang, readerSpread.pages[0]),
      fetchReaderCanvas(readerSpread.kind, readerSpread.lang, readerSpread.pages[1])
    ])
    obj.setInside(leftImg, true)
    obj.setPage(rightImg)
  } else if (spreadPages && spreadPages.length === 2) {
    obj.setInside(drawInteriorPage(vol, spreadPages[0], 1024).image, true)
    obj.setPage(drawInteriorPage(vol, spreadPages[1], 1024).image)
  }
  const [scene, shadow] = [obj.group, obj.shadow].map((thing) => {
    const alone = new Scene()
    alone.matrixWorldAutoUpdate = false
    thing.matrixAutoUpdate = false
    thing.traverse((o) => { o.frustumCulled = false })
    return alone.add(thing)
  })
  const size = metricsOf(vol)
  const [x, y, z] = halfExtentsOf(size)
  const closedBox = new Box3(new Vector3(-x, -y, -z), new Vector3(x, y, z))
  const openBox = new Box3(new Vector3(-3 * x, -y, -z), new Vector3(3 * x, y, z + 2 * x))
  const emptyShadow = new Scene()
  emptyShadow.matrixWorldAutoUpdate = false
  const dummyShade = new Mesh()
  dummyShade.matrixAutoUpdate = false
  const entry = { obj, scene, shadow, emptyShadow, dummyShade, closedBox, openBox, rtl: vol.rtl }
  volCache.set(key, entry)
  return entry
}

/**
 * Builds a studio backdrop sweep rendered INSIDE src/stage.js behind all objects
 * so the real clear plastic CD case genuinely refracts the studio tone and light falloff.
 */
function makeBackdrop(cfg, z = -145, size = [460, 260]) {
  const shadows = (cfg.shadows ?? []).slice(0, 4)
  while (shadows.length < 4) shadows.push({ x: -10, y: -10, rx: 1, ry: 1, strength: 0 })
  const boxes = (cfg.boxes ?? []).slice(0, 4)
  while (boxes.length < 4) boxes.push({ x: -10, y: -10, hx: 0.01, hy: 0.01, angle: 0, blur: 0.02, strength: 0 })
  const mat = new ShaderMaterial({
    vertexShader: \`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    \`,
    fragmentShader: \`
      varying vec2 vUv;
      uniform vec3 uCenter;
      uniform vec3 uEdge;
      uniform vec2 uPool;
      uniform vec2 uRadius;
      uniform vec2 uRes;
      uniform float uGrain;
      uniform float uLowerDark;
      uniform float uAspect;
      uniform vec4 uS0, uS1, uS2, uS3;
      uniform float uA0, uA1, uA2, uA3;
      uniform vec4 uB0, uB1, uB2, uB3;
      uniform vec3 uBP0, uBP1, uBP2, uBP3;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123) - 0.5;
      }
      float sh(vec2 uv, vec4 s, float a) {
        vec2 d = (uv - s.xy) / s.zw;
        return a * exp(-dot(d, d) * 2.2);
      }
      float rbox(vec2 uv, vec4 b, vec3 p) {
        if (p.z <= 0.0001) return 0.0;
        vec2 d = uv - b.xy;
        d.x *= uAspect;
        float c = cos(p.x), s = sin(p.x);
        d = mat2(c, -s, s, c) * d;
        vec2 halfSize = vec2(b.z * uAspect, b.w);
        vec2 q = abs(d) - halfSize;
        float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        return p.z * (1.0 - smoothstep(-p.y * 0.45, p.y, dist));
      }
      void main() {
        vec2 uv = vec2(gl_FragCoord.x / uRes.x, 1.0 - gl_FragCoord.y / uRes.y);
        vec2 q = (uv - uPool) / uRadius;
        float fall = exp(-dot(q, q) * 1.15);
        vec3 col = mix(uEdge, uCenter, fall);
        if (uLowerDark > 0.0) {
          float low = smoothstep(uLowerDark, 0.96, uv.y);
          col = mix(col, uEdge * 0.55, low);
        }
        float occ = sh(uv, uS0, uA0) + sh(uv, uS1, uA1) + sh(uv, uS2, uA2) + sh(uv, uS3, uA3);
        occ += rbox(uv, uB0, uBP0) + rbox(uv, uB1, uBP1) + rbox(uv, uB2, uBP2) + rbox(uv, uB3, uBP3);
        col *= max(0.0, 1.0 - min(0.72, occ));
        col += hash(gl_FragCoord.xy) * uGrain;
        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    \`,
    uniforms: {
      uCenter: { value: new Vector3(...cfg.center) },
      uEdge: { value: new Vector3(...cfg.edge) },
      uPool: { value: new Vector2(...cfg.pool) },
      uRadius: { value: new Vector2(...cfg.radius) },
      uRes: { value: stage.size.clone() },
      uGrain: { value: cfg.grain ?? 0.004 },
      uLowerDark: { value: cfg.lowerDark ?? 0.0 },
      uAspect: { value: cfg.aspect ?? (1200 / 630) },
      uS0: { value: [shadows[0].x, shadows[0].y, shadows[0].rx, shadows[0].ry] },
      uS1: { value: [shadows[1].x, shadows[1].y, shadows[1].rx, shadows[1].ry] },
      uS2: { value: [shadows[2].x, shadows[2].y, shadows[2].rx, shadows[2].ry] },
      uS3: { value: [shadows[3].x, shadows[3].y, shadows[3].rx, shadows[3].ry] },
      uA0: { value: shadows[0].strength },
      uA1: { value: shadows[1].strength },
      uA2: { value: shadows[2].strength },
      uA3: { value: shadows[3].strength },
      uB0: { value: [boxes[0].x, boxes[0].y, boxes[0].hx, boxes[0].hy] },
      uB1: { value: [boxes[1].x, boxes[1].y, boxes[1].hx, boxes[1].hy] },
      uB2: { value: [boxes[2].x, boxes[2].y, boxes[2].hx, boxes[2].hy] },
      uB3: { value: [boxes[3].x, boxes[3].y, boxes[3].hx, boxes[3].hy] },
      uBP0: { value: [boxes[0].angle ?? 0, boxes[0].blur ?? 0.03, boxes[0].strength ?? 0] },
      uBP1: { value: [boxes[1].angle ?? 0, boxes[1].blur ?? 0.03, boxes[1].strength ?? 0] },
      uBP2: { value: [boxes[2].angle ?? 0, boxes[2].blur ?? 0.03, boxes[2].strength ?? 0] },
      uBP3: { value: [boxes[3].angle ?? 0, boxes[3].blur ?? 0.03, boxes[3].strength ?? 0] }
    },
    depthTest: true,
    depthWrite: true
  })
  const geo = new PlaneGeometry(size[0], size[1])
  const mesh = new Mesh(geo, mat)
  mesh.matrixAutoUpdate = false
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.matrixWorldAutoUpdate = false
  scene.add(mesh)
  const emptyShadow = new Scene()
  emptyShadow.matrixWorldAutoUpdate = false
  const dummyShade = new Mesh()
  dummyShade.matrixAutoUpdate = false
  return {
    placed: {
      position: new Vector3(0, 0, z),
      quaternion: new Quaternion(),
      skin: { print: null, label: null, native: 1 },
      open: 0,
      spin: 0,
      wear: 0,
      book: {
        scene,
        group: mesh,
        shadow: emptyShadow,
        shade: dummyShade,
        box: new Box3(new Vector3(-size[0] / 2, -size[1] / 2, -1), new Vector3(size[0] / 2, size[1] / 2, 1)),
        top: 0,
        out: false,
        setWear() {},
        setFocus() {}
      }
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    }
  }
}

/**
 * Atmospheric dark-room falloff plane rendered between background shelf items and foreground heroes.
 * Subdues distant covers and specular highlights smoothly into the dark room while keeping the lower third calm.
 */
function makeVeil(cfg) {
  const mat = new ShaderMaterial({
    vertexShader: \`
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    \`,
    fragmentShader: \`
      uniform vec3 uColor;
      uniform vec2 uRes;
      uniform float uBase;
      uniform float uUpper;
      uniform float uLowerStart;
      uniform float uLowerAlpha;
      uniform float uCenterDark;
      void main() {
        vec2 uv = vec2(gl_FragCoord.x / uRes.x, 1.0 - gl_FragCoord.y / uRes.y);
        // Gentle light falloff: upper & outer shelf softly visible, central safe zone calmer behind hero pair, lower third calm dark
        float edgeDist = length((uv - vec2(0.5, 0.42)) * vec2(1.15, 1.35));
        float alpha = mix(uUpper, uBase, smoothstep(0.18, 0.85, edgeDist));
        // Soft quiet zone behind central 1546x423 band so cropped banner stays spotless
        vec2 c = abs(uv - vec2(0.5, 0.50)) - vec2(0.28, 0.12);
        float inSafe = 1.0 - smoothstep(-0.04, 0.08, max(c.x, c.y));
        alpha = mix(alpha, max(alpha, uCenterDark), inSafe);
        // Calm dark lower third
        float low = smoothstep(uLowerStart, 0.86, uv.y);
        alpha = mix(alpha, uLowerAlpha, low);
        gl_FragColor = vec4(uColor, alpha);
      }
    \`,
    uniforms: {
      uColor: { value: new Vector3(...cfg.color) },
      uRes: { value: stage.size.clone() },
      uBase: { value: cfg.baseAlpha ?? 0.68 },
      uUpper: { value: cfg.upperLift ?? 0.56 },
      uLowerStart: { value: cfg.lowerStart ?? 0.64 },
      uLowerAlpha: { value: cfg.lowerAlpha ?? 0.96 },
      uCenterDark: { value: cfg.centerDark ?? 0.84 }
    },
    transparent: true,
    depthTest: true,
    depthWrite: false
  })
  const [w, h] = cfg.size ?? [620, 380]
  const geo = new PlaneGeometry(w, h)
  const mesh = new Mesh(geo, mat)
  mesh.matrixAutoUpdate = false
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.matrixWorldAutoUpdate = false
  scene.add(mesh)
  const emptyShadow = new Scene()
  emptyShadow.matrixWorldAutoUpdate = false
  const dummyShade = new Mesh()
  dummyShade.matrixAutoUpdate = false
  return {
    placed: {
      position: new Vector3(0, 0, cfg.z),
      quaternion: new Quaternion(),
      skin: { print: null, label: null, native: 1 },
      open: 0,
      spin: 0,
      wear: 0,
      book: {
        scene,
        group: mesh,
        shadow: emptyShadow,
        shade: dummyShade,
        box: new Box3(new Vector3(-w / 2, -h / 2, -1), new Vector3(w / 2, h / 2, 1)),
        top: 0,
        out: false,
        setWear() {},
        setFocus() {}
      }
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    }
  }
}

let activeBackdrop = null
let activeVeil = null

window.renderShot = async function (shot, discs, wordmarkSvg) {
  if (menuEl.open) menuEl.close()
  if (shot.mode === 'reader') {
    const W = shot.width
    const H = shot.height
    compositeCanvas.width = W
    compositeCanvas.height = H
    const cctx = compositeCanvas.getContext('2d', { willReadFrequently: true })

    // 1. Preload reader page textures BEFORE drawing WebGL canvases so no await happens between draw and drawImage.
    readerCanvas.width = W
    readerCanvas.height = H
    if (!readerPainter) readerPainter = createPainter(readerCanvas, { smooth: true, layers: 4 })
    const r = shot.reader
    const [rightTex, frontTex, backTex, underTex] = await Promise.all(
      r.pages.map((p) => fetchReaderTexture(readerPainter, r.kind, r.lang, p))
    )

    // 2. Render the exact cool violet-black studio backdrop on #stage (same sharp: 1.25 as carousel-2/5) and copy immediately.
    canvas.style.display = 'block'
    if (activeBackdrop) { activeBackdrop.dispose(); activeBackdrop = null }
    if (activeVeil) { activeVeil.dispose(); activeVeil = null }
    stage.resize({ sharp: 1.25, samples: 4, clear: false, fullSize: true })
    activeBackdrop = makeBackdrop({ ...shot.backdrop, aspect: W / H }, -165, [340, 380])
    stage.draw([activeBackdrop.placed], {
      fov: 27, wide: 0.8, fade: 1, close: 0.4, bend: 1, dim: 0, flat: 1, zoom: { z: 1, x: 0, y: 0 }, slide: 0
    })
    cctx.drawImage(canvas, 0, 0, W, H)
    const bgImg = cctx.getImageData(0, 0, W, H)

    // 3. Render the real open book with turning page via src/reader/paint.js on #reader-stage and copy immediately.
    const side = (tex) => ({ print: { tex }, box: [0, 0, 1, 1], part: [0, 1] })
    readerPainter.draw({
      leaves: [
        { edge: -1, along: 0.5, tilt: 0, hold: 0.5, front: null, back: side(rightTex), through: false, order: 0 },
        { edge: 1, along: 0.5, tilt: 0, hold: 0.5, front: side(underTex), back: null, through: false, order: 0.001 },
        { edge: r.turn.edge, along: r.turn.along, tilt: r.turn.tilt, hold: r.turn.hold, front: side(frontTex), back: side(backTex), through: false, order: 0.002 }
      ],
      spine: W / 2,
      top: r.top,
      width: r.pageWidth,
      height: r.pageHeight,
      way: r.way,
      two: true,
      thick: r.thick,
      sheets: r.sheets,
      gutter: 1,
      closer: { size: 1, x: 0, y: 0 },
      light: r.light,
      clip: null,
      dots: 1,
      extras: true,
      part: 1
    })
    cctx.drawImage(readerCanvas, 0, 0, W, H)
    const rdImg = cctx.getImageData(0, 0, W, H)
    const bg = bgImg.data
    const rd = rdImg.data

    // Flood-fill from the 4 corners over table pixels (table max RGB <= 34; book outer edges/paper >= 120).
    const isTable = new Uint8Array(W * H)
    const queue = new Int32Array(W * H)
    let qh = 0
    let qt = 0
    const tryPush = (idx) => {
      if (isTable[idx]) return
      const p = idx * 4
      if (Math.max(rd[p], rd[p + 1], rd[p + 2]) <= 36) {
        isTable[idx] = 1
        queue[qt++] = idx
      }
    }
    tryPush(0); tryPush(W - 1); tryPush((H - 1) * W); tryPush(H * W - 1)
    while (qh < qt) {
      const idx = queue[qh++]
      const x = idx % W
      const y = (idx - x) / W
      if (x > 0) tryPush(idx - 1)
      if (x + 1 < W) tryPush(idx + 1)
      if (y > 0) tryPush(idx - W)
      if (y + 1 < H) tryPush(idx + W)
    }

    // Soft 1-pixel anti-aliased edge feathering between book and studio backdrop + natural table contact shadow.
    const refLuma = (rd[40 * W * 4 + 40 * 4] + rd[40 * W * 4 + 40 * 4 + 1] + rd[40 * W * 4 + 40 * 4 + 2]) / 3 || 14
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = y * W + x
        const p = idx * 4
        if (isTable[idx]) {
          // Preserve the soft contact shadow cast by paint.js's TABLE shader near the book edges
          const lum = (rd[p] + rd[p + 1] + rd[p + 2]) / 3
          const sh = Math.min(1, Math.max(0.35, lum / refLuma))
          rd[p] = Math.round(bg[p] * sh)
          rd[p + 1] = Math.round(bg[p + 1] * sh)
          rd[p + 2] = Math.round(bg[p + 2] * sh)
        } else if (x > 0 && x + 1 < W && y > 0 && y + 1 < H) {
          const adj = isTable[idx - 1] + isTable[idx + 1] + isTable[idx - W] + isTable[idx + W]
          if (adj > 0) {
            // Smooth 1px AA transition at the book perimeter
            const cov = Math.min(1, Math.max(0, (Math.max(rd[p], rd[p + 1], rd[p + 2]) - 20) / 140))
            rd[p] = Math.round(bg[p] * (1 - cov) + rd[p] * cov)
            rd[p + 1] = Math.round(bg[p + 1] * (1 - cov) + rd[p + 1] * cov)
            rd[p + 2] = Math.round(bg[p + 2] * (1 - cov) + rd[p + 2] * cov)
          }
        }
      }
    }
    cctx.putImageData(rdImg, 0, 0)
    canvas.style.display = 'none'
    readerCanvas.style.display = 'none'
    compositeCanvas.style.display = 'block'
  } else {
    readerCanvas.style.display = 'none'
    compositeCanvas.style.display = 'none'
    canvas.style.display = 'block'
    if (activeBackdrop) {
      activeBackdrop.dispose()
      activeBackdrop = null
    }
    if (activeVeil) {
      activeVeil.dispose()
      activeVeil = null
    }
    stage.resize({ sharp: 1.25, samples: 4, clear: false, fullSize: true })
    await stage.prepareWear()

    const placed = []
    if (shot.backdrop) {
      activeBackdrop = makeBackdrop({ ...shot.backdrop, aspect: shot.width / shot.height }, shot.backdropZ ?? -145, shot.backdropSize ?? [460, 260])
      placed.push(activeBackdrop.placed)
    }
    if (shot.veil) {
      activeVeil = makeVeil(shot.veil)
      placed.push(activeVeil.placed)
    }

    for (const item of shot.items) {
      const q = new Quaternion().setFromEuler(new Euler(...item.rot, 'YXZ'))
      const scale = item.scale ? new Vector3(item.scale, item.scale, item.scale) : new Vector3(1, 1, 1)
      if (item.kind === 'cd') {
        const disc = discs[item.id]
        const skin = await getCdSkin(disc, item.dim ?? 1, item.tracks ?? null, item.playingTrack ?? -1)
        placed.push({
          position: new Vector3(...item.pos),
          quaternion: q,
          scale,
          skin,
          open: item.open ?? 0,
          spin: item.spin ?? 0,
          wear: item.wear ?? 0,
          wearSeed: wearSeed(disc.id),
          list: skin.list ?? null,
          gauge: item.gauge ?? undefined,
          fade: item.fade ?? 1,
          focus: 0
        })
      } else if (item.kind === 'volume') {
        const entry = await getVolume(item.id, item.dim ?? 1, item.cacheKey ?? '', item.spreadPages ?? null, item.readerSpread ?? null)
        const angle = (item.open ?? 0) * (entry.rtl ? 1 : -1)
        entry.obj.setOpen(angle, item.flex ?? 0.04, 0)
        entry.obj.setHeld(true)
        placed.push({
          position: new Vector3(...item.pos),
          quaternion: q,
          scale,
          skin: { print: null, label: null, native: 1 },
          open: 0,
          spin: 0,
          wear: item.wear ?? 0,
          focus: 0,
          book: {
            scene: entry.scene,
            group: entry.obj.group,
            shadow: shot.castVolumeShadow === false ? entry.emptyShadow : entry.shadow,
            shade: shot.castVolumeShadow === false ? entry.dummyShade : entry.obj.shadow,
            box: Math.abs(angle) > 0.01 ? entry.openBox : entry.closedBox,
            top: 0,
            out: false,
            setWear: (much) => entry.obj.setWear(much),
            setView: (eye, pad) => entry.obj.setView(eye, pad),
            setFocus: (much) => entry.obj.setFocus(much)
          }
        })
      }
    }

    stage.draw(placed, {
      fov: shot.fov,
      wide: shot.wide ?? 1.0,
      fade: 1,
      close: shot.close ?? 0.4,
      bend: shot.bend ?? 1,
      dim: 0,
      flat: 1,
      zoom: { z: 1, x: 0, y: 0 },
      slide: 0
    })
  }

  // Open the real 0.5.0 app menu when requested (for dist/marca/web/readme-menu-*.jpg)
  if (shot.menuLang) {
    menuLangNow = shot.menuLang
    const menu = ensureMenu()
    menu.speak(WORDS[shot.menuLang])
    menu.open()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  // Render crisp vector wordmark & optional single tagline on top (or clear for text-free shots)
  const ov = shot.overlay
  if (!ov) {
    overlay.className = ''
    overlay.innerHTML = ''
  } else {
    overlay.className = ov.theme === 'light-ink' ? 'theme-light-ink' : ov.theme === 'light' ? 'theme-light' : 'theme-dark'
    if (ov.align === 'top-bar') {
      overlay.innerHTML = \`
        <div class="brand-bar" style="left:\${ov.x}px;right:\${ov.taglineRightX ?? ov.x}px;top:\${ov.y}px;">
          <div style="width:\${ov.logoWidth}px;">\${wordmarkSvg}</div>
          \${ov.tagline ? \`<p class="tagline" style="font-size:\${ov.taglineSize}px;">\${ov.tagline}</p>\` : ''}
        </div>
      \`
      overlay.querySelector('svg').style.width = ov.logoWidth + 'px'
    } else if (ov.align === 'headline') {
      overlay.innerHTML = \`
        \${ov.fadeTop ? '<div class="top-fade"></div>' : ''}
        <h1 class="slide-headline" style="left:\${ov.x}px;top:\${ov.y}px;max-width:\${ov.maxWidth ?? 880}px;font-size:\${ov.headlineSize ?? 58}px;">\${ov.headline}</h1>
      \`
    } else if (ov.align === 'closing') {
      overlay.innerHTML = \`
        <div class="brand-lockup center" style="left:\${ov.x}px;top:\${ov.y}px;transform:translateX(-50%);">
          <div style="width:\${ov.logoWidth}px;">\${wordmarkSvg}</div>
          \${ov.tagline ? \`<p class="tagline" style="margin-top:\${ov.taglineGap ?? 24}px;font-size:\${ov.taglineSize ?? 32}px;">\${ov.tagline}</p>\` : ''}
          \${ov.footer ? \`<p class="closing-footer" style="margin-top:\${ov.footerGap ?? 26}px;font-size:\${ov.footerSize ?? 26}px;"><span>\${ov.footer[0]}</span><span class="dot">&middot;</span><span class="site">\${ov.footer[1]}</span></p>\` : ''}
        </div>
      \`
      overlay.querySelector('svg').style.width = ov.logoWidth + 'px'
    } else {
      const isCenter = ov.align === 'center'
      overlay.innerHTML = \`
        <div class="brand-lockup \${isCenter ? 'center' : ''}" style="left:\${ov.x}px;top:\${ov.y}px;\${isCenter ? 'transform:translateX(-50%);' : ''}">
          <div style="width:\${ov.logoWidth}px;">\${wordmarkSvg}</div>
          \${ov.tagline ? \`<p class="tagline" style="margin-top:\${ov.taglineGap ?? 18}px;font-size:\${ov.taglineSize ?? 22}px;">\${ov.tagline}</p>\` : ''}
        </div>
      \`
      overlay.querySelector('svg').style.width = ov.logoWidth + 'px'
    }
  }

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))))
  return { drawn: shot.mode === 'reader' ? 1 : stage.drawn(), video: stage.videoState() }
}

window.studioReady = true
</script>
</body>
</html>`
}

/** Cache of rendered reader PNG buffers per request. @type {Map<string, Buffer>} */
const readerPngCache = new Map()

function startServer() {
  const html = buildStudioHtml()
  return createServer(async (req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    if (pathname === '/' || pathname === '/studio') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(html)
      return
    }
    const readerMatch = pathname.match(/^\/reader-page\/(manga|comic)\/(en|es)\/(\d+)\.png$/)
    if (readerMatch) {
      const [, kind, lang, numStr] = readerMatch
      const key = `${kind}:${lang}:${numStr}`
      let buf = readerPngCache.get(key)
      if (!buf) {
        buf = await renderReaderPagePng(/** @type {'manga' | 'comic'} */ (kind), /** @type {'en' | 'es'} */ (lang), Number(numStr))
        readerPngCache.set(key, buf)
      }
      res.writeHead(200, { 'Content-Type': 'image/png' })
      res.end(buf)
      return
    }
    let filePath = ''
    if (pathname.startsWith('/vendor/three/')) filePath = join(ROOT, 'node_modules', 'three', pathname.slice('/vendor/three/'.length))
    else if (pathname === '/style.css' || pathname.startsWith('/models/') || pathname.startsWith('/font/')) filePath = join(ROOT, 'public', pathname.slice(1))
    else if (pathname.startsWith('/covers/')) filePath = join(ROOT, 'web', 'discs', 'covers', pathname.slice('/covers/'.length))
    else if (pathname.startsWith('/static/')) filePath = join(ROOT, 'web', 'static', pathname.slice('/static/'.length))
    else filePath = join(ROOT, pathname.slice(1))

    const safe = resolve(filePath)
    if (!safe.startsWith(ROOT)) {
      res.writeHead(403).end()
      return
    }
    try {
      const data = await readFile(safe)
      res.writeHead(200, { 'Content-Type': MIME[extname(safe)] ?? 'application/octet-stream' })
      res.end(data)
    } catch {
      res.writeHead(404).end('not found')
    }
  })
}

const ALL_SHOTS = { ...SHOTS, ...WEB_SHOTS }
const args = process.argv.slice(2)
const onlyArg = args.find((a) => a.startsWith('--only='))
const writeShare = args.includes('--share')
const buildSheet = args.includes('--sheet')
const sheetOnly = args.includes('--sheet-only')
const renderWeb = args.includes('--web')
const requested = sheetOnly
  ? []
  : onlyArg
    ? onlyArg.slice('--only='.length).split(',').filter(Boolean)
    : writeShare
      ? ['a', 'readme', 'discord']
      : renderWeb
        ? Object.keys(WEB_SHOTS)
        : [
            'a', 'b', 'c', 'a-light',
            'x', 'youtube', 'facebook', 'tiktok',
            'github', 'reddit', 'vertical-cover', 'vertical-cover-en',
            'carousel-1', 'carousel-2', 'carousel-3', 'carousel-4', 'carousel-5', 'carousel-6',
            'carousel-en-1', 'carousel-en-2', 'carousel-en-3', 'carousel-en-4', 'carousel-en-5', 'carousel-en-6',
            'readme'
          ]
const makeThumbs = args.includes('--thumbs')
const useGpu = args.includes('--gpu')

/**
 * Renders a labeled contact sheet from `[relativeOrAbsPath, title]` pairs.
 * @param {string} outFile @param {string} heading @param {[string, string][]} entries @param {number} [cols]
 */
async function buildContactSheet(outFile, heading, entries, cols = 3) {
  const cellW = 540
  const imgH = 340
  const labelH = 36
  const pad = 24
  const cellH = imgH + labelH
  const rows = Math.ceil(entries.length / cols)
  const W = pad + cols * (cellW + pad)
  const H = pad + 56 + rows * (cellH + pad)
  /** @type {import('sharp').OverlayOptions[]} */
  const composites = []
  const labels = [
    `<text x="${pad}" y="44" fill="#f5ebdd" font-family="Arial,sans-serif" font-size="24" font-weight="700">${heading.replaceAll('&', '&amp;')}</text>`
  ]
  for (let i = 0; i < entries.length; i++) {
    const [file, title] = entries[i]
    const buf = await sharp(file)
      .resize(cellW, imgH, { fit: 'contain', background: { r: 10, g: 8, b: 15, alpha: 1 } })
      .jpeg({ quality: 90 })
      .toBuffer()
    const col = i % cols
    const row = Math.floor(i / cols)
    const x = pad + col * (cellW + pad)
    const y = pad + 56 + row * (cellH + pad)
    composites.push({ input: buf, left: x, top: y })
    labels.push(`<rect x="${x}" y="${y}" width="${cellW}" height="${imgH}" fill="none" stroke="rgba(245,235,221,0.14)" stroke-width="1"/>`)
    labels.push(`<text x="${x}" y="${y + imgH + 24}" fill="#cfc5ba" font-family="Arial,sans-serif" font-size="16">${title.replaceAll('&', '&amp;')}</text>`)
  }
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${labels.join('')}</svg>`)
  composites.push({ input: svg, left: 0, top: 0 })
  await sharp({ create: { width: W, height: H, channels: 3, background: { r: 16, g: 13, b: 22 } } })
    .composite(composites)
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(outFile)
  console.log(`${outFile} (${W}x${H})`)
}

/** Builds the launch contact sheet in dist/marca/clean/contact-sheet.jpg. */
async function makeContactSheet() {
  /** @type {[string, string][]} */
  const entries = [
    [join(OUT_DIR, 'a.jpg'), 'A · Share EN (1200x630)'],
    [join(OUT_DIR, 'b.jpg'), 'B · Open Still Life (1200x630)'],
    [join(OUT_DIR, 'c.jpg'), 'C · Warm Light (1200x630)'],
    [join(OUT_DIR, 'a-light.jpg'), 'A-Light · #e6d6ab (1200x630)'],
    [join(OUT_DIR, 'github.jpg'), 'GitHub Preview EN (1280x640)'],
    [join(OUT_DIR, 'x.jpg'), 'X Header EN (1500x500)'],
    [join(OUT_DIR, 'reddit.jpg'), 'Reddit Banner EN (1920x384)'],
    [join(OUT_DIR, 'youtube.jpg'), 'YouTube Banner ES (2560x1440)'],
    [join(OUT_DIR, 'facebook.jpg'), 'Facebook Cover ES (1640x624)'],
    [join(OUT_DIR, 'tiktok.jpg'), 'TikTok Cover ES (1920x960)'],
    [join(OUT_DIR, 'vertical-cover.jpg'), 'Video Cover ES (1080x1920)'],
    [join(OUT_DIR, 'vertical-cover-en.jpg'), 'Video Cover EN (1080x1920)'],
    [join(OUT_DIR, 'carousel-1.jpg'), 'Carousel ES 1 (1080x1350)'],
    [join(OUT_DIR, 'carousel-2.jpg'), 'Carousel ES 2 (1080x1350)'],
    [join(OUT_DIR, 'carousel-3.jpg'), 'Carousel ES 3 (1080x1350)'],
    [join(OUT_DIR, 'carousel-4.jpg'), 'Carousel ES 4 (1080x1350)'],
    [join(OUT_DIR, 'carousel-5.jpg'), 'Carousel ES 5 (1080x1350)'],
    [join(OUT_DIR, 'carousel-6.jpg'), 'Carousel ES 6 (1080x1350)'],
    [join(OUT_DIR, 'carousel-en-1.jpg'), 'Carousel EN 1 (1080x1350)'],
    [join(OUT_DIR, 'carousel-en-2.jpg'), 'Carousel EN 2 (1080x1350)'],
    [join(OUT_DIR, 'carousel-en-3.jpg'), 'Carousel EN 3 (1080x1350)'],
    [join(OUT_DIR, 'carousel-en-4.jpg'), 'Carousel EN 4 (1080x1350)'],
    [join(OUT_DIR, 'carousel-en-5.jpg'), 'Carousel EN 5 (1080x1350)'],
    [join(OUT_DIR, 'carousel-en-6.jpg'), 'Carousel EN 6 (1080x1350)']
  ]
  await buildContactSheet(join(OUT_DIR, 'contact-sheet.jpg'), 'Shelfworn 0.5.1 — Launch Picture Set', entries, 4)
}

/**
 * Renders the updated support.webp replacement (3 solid today, 3 outlined next, 3 dotted further)
 * and updated no-WebGL launch screenshots into dist/marca/web/.
 * @param {import('puppeteer-core').Browser} browser
 */
async function renderWebExtras(browser) {
  await mkdir(WEB_OUT_DIR, { recursive: true })
  // 1. Updated web/discs/covers/support.webp replacement: 3 today (CDs, Comics, Android), 3 next, 3 further
  const S = 900
  const C = S / 2
  const polar = (/** @type {number} */ r, /** @type {number} */ deg) =>
    [C + r * Math.cos((deg * Math.PI) / 180), C + r * Math.sin((deg * Math.PI) / 180)].map((v) => v.toFixed(1)).join(' ')
  const wedges = Array.from({ length: 9 }, (_, i) => {
    const [a, b] = [-87 + i * 40, -87 + i * 40 + 34]
    const arc = (/** @type {number} */ r, /** @type {number} */ w, /** @type {string} */ c) =>
      `<path d="M${polar(r, a)}A${r} ${r} 0 0 1 ${polar(r, b)}" fill="none" stroke="${c}" stroke-width="${w}"/>`
    if (i < 3) return arc(300, 190, '#241A30')
    const far = i >= 6
    return `<g${far ? ' opacity=".45" stroke-dasharray="5 13"' : ''}>${arc(210, far ? 4 : 7, '#241A30')}${arc(390, far ? 4 : 7, '#241A30')}<path d="M${polar(210, a)}L${polar(390, a)}M${polar(210, b)}L${polar(390, b)}" stroke="#241A30" stroke-width="${far ? 4 : 7}"/></g>`
  }).join('')
  const paper = '<filter id="paper" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".011" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 .9 0 0 0 -.28"/></filter>'
  const supportPage = await browser.newPage()
  await supportPage.setViewport({ width: S, height: S, deviceScaleFactor: 1 })
  await supportPage.setContent(`<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}"><rect width="${S}" height="${S}" fill="#F5EBDD"/>${wedges}${paper}<rect width="${S}" height="${S}" filter="url(#paper)" opacity=".2" style="mix-blend-mode:multiply"/></svg>`)
  await supportPage.screenshot({ path: /** @type {`${string}.webp`} */ (join(WEB_OUT_DIR, 'support.webp')), type: 'webp', quality: 84 })
  await supportPage.close()
  console.log('dist/marca/web/support.webp (900x900)')

  // 2. Updated docs/launch-screenshots/1440.png and 390.png replacements (current 0.5.0 Download page copy with comics & manga)
  const { SAYS } = await import('../app/words.js')
  const supportData = JSON.parse(await readFile(join(ROOT, 'web', 'data', 'support.json'), 'utf8'))
  const w = SAYS.en
  const fontB64 = (await readFile(join(ROOT, 'public', 'font', 'schibsted-grotesk.woff2'))).toString('base64')
  const downloadHtml = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    @font-face{font-family:"Schibsted Grotesk";src:url("data:font/woff2;base64,${fontB64}") format("woff2");font-weight:400 900;font-display:block}
    *{box-sizing:border-box}
    body{margin:0;background:#000;color:#d6d0c8;font:400 16px/1.62 "Schibsted Grotesk",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
    .lang{position:fixed;top:24px;right:28px;color:#b8b0a8;font-size:15px}
    main{max-width:680px;margin:0 auto;padding:74px 24px 64px}
    h1{margin:0 0 22px;color:#fff;font-size:40px;font-weight:700;letter-spacing:-.025em;line-height:1.12}
    .btns{display:flex;flex-wrap:wrap;gap:12px;margin:0 0 28px}
    .btn{display:inline-flex;align-items:center;gap:10px;padding:13px 22px;border-radius:10px;font-size:16px;font-weight:600;text-decoration:none}
    .win{background:#f5ebdd;color:#141019}
    .and{background:transparent;color:#f5ebdd;border:1px solid rgba(245,235,221,.34)}
    .badge{background:#e0568f;color:#141019;font-size:12px;font-weight:700;padding:2px 8px;border-radius:4px}
    p{margin:0 0 18px}
    a{color:#f5ebdd;text-decoration:underline;text-underline-offset:3px}
    .ways{list-style:none;margin:28px 0;padding:0;border-top:1px solid rgba(255,255,255,.16)}
    .ways li{display:flex;justify-content:space-between;align-items:center;padding:14px 0;border-bottom:1px solid rgba(255,255,255,.14);font-size:15px}
    .ways b{color:#fff;font-weight:600}
    .fine{margin-top:24px;font-size:14.5px;color:#b8b0a8}
    .fine p{margin:0 0 12px}
    @media (max-width:480px){main{padding:76px 20px 44px}h1{font-size:32px}.btn{width:100%;justify-content:center}}
  </style></head><body>
    <span class="lang" id="lang-label">Español</span>
    <main>
      <h1>${w.download_title}</h1>
      <div class="btns">
        <span class="btn win">${w.get_windows}</span>
        <span class="btn and">${w.get_android} <span class="badge">${w.fresh}</span></span>
      </div>
      <p>${w.unsigned_note}</p>
      <p>${w.signing} <a href="${supportData.links.source}">Code signing policy</a></p>
      <p>${w.android_note}</p>
      <p>${w.download_why}</p>
      <ul class="ways">
        <li><b>${w.windows}</b><span>${w.windows_needs}</span></li>
        <li><b>${w.android}</b><span>${w.android_needs}</span></li>
        <li><b>${w.source}</b><a href="${supportData.links.source}">${w.read}</a></li>
        <li><b>${w.releases}</b><a href="${supportData.links.releases}">${w.see_releases}</a></li>
      </ul>
      <div class="fine">
        <p>${w.own_files}</p>
        <p>${w.credit_music.replace('{artists}', 'Kimiko Ishizaka, Loyalty Freak Music, Komiku, HoliznaCC0, and Luke Faulkner')}</p>
        <p>${w.credit_idea} <a href="#">yi.xiang</a>.</p>
        <p>${w.credit_data} <a href="#">MusicBrainz</a>, <a href="#">Cover Art Archive</a>, <a href="#">LRCLIB</a>.</p>
        <p>${w.credit_ai}</p>
        <p>${w.not_sony}</p>
      </div>
    </main>
  </body></html>`
  const launchPage = await browser.newPage()
  await launchPage.setContent(downloadHtml, { waitUntil: 'load' })
  await launchPage.evaluate(() => document.fonts.ready)
  for (const [width, height, label] of /** @type {const} */ ([[1440, 900, 'Español'], [390, 844, 'ES']])) {
    await launchPage.setViewport({ width, height, deviceScaleFactor: 1 })
    await launchPage.evaluate((t) => { const el = document.getElementById('lang-label'); if (el) el.textContent = t }, label)
    await launchPage.screenshot({ path: /** @type {`${string}.png`} */ (join(WEB_OUT_DIR, `launch-${width}.png`)) })
    console.log(`dist/marca/web/launch-${width}.png (${width}x${height})`)
  }
  await launchPage.close()
}

/** Builds the web/README replacements contact sheet in dist/marca/web/contact-sheet.jpg. */
async function makeWebContactSheet() {
  /** @type {[string, string][]} */
  const entries = [
    [join(WEB_OUT_DIR, 'readme-hero.jpg'), 'README Hero (replaces 0-shelfworn)'],
    [join(WEB_OUT_DIR, 'readme-views.jpg'), 'README Views (replaces 4-views)'],
    [join(WEB_OUT_DIR, 'readme-back.jpg'), 'README Back (replaces 6-back)'],
    [join(WEB_OUT_DIR, 'readme-menu-en.jpg'), 'README Menu EN (replaces 7-menu-en)'],
    [join(WEB_OUT_DIR, 'readme-menu-es.jpg'), 'README Menu ES (replaces 7-menu-es)'],
    [join(WEB_OUT_DIR, 'support.webp'), 'Website Support Cover (3/3/3)'],
    [join(WEB_OUT_DIR, 'launch-1440.png'), 'Website Fallback 1440 (0.5.0 copy)'],
    [join(WEB_OUT_DIR, 'launch-390.png'), 'Website Fallback 390 (0.5.0 copy)']
  ]
  await buildContactSheet(join(WEB_OUT_DIR, 'contact-sheet.jpg'), 'Shelfworn 0.5.1 — Proposed Website & README Replacements', entries, 3)
}

await mkdir(OUT_DIR, { recursive: true })
const thumbDir = join(OUT_DIR, '_thumbs')
if (makeThumbs) await mkdir(thumbDir, { recursive: true })

if (requested.length || renderWeb) {
  const server = startServer()
  await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)))
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port
  const profile = await mkdtemp(join(tmpdir(), 'shelfworn-clean-brand-'))

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    userDataDir: profile,
    args: [
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      '--no-first-run',
      '--mute-audio',
      '--disable-dev-shm-usage',
      ...(useGpu
        ? ['--use-angle=d3d11', '--force_high_performance_gpu', '--enable-gpu', '--ignore-gpu-blocklist']
        : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'])
    ]
  })

  try {
    if (requested.length) {
      const page = await browser.newPage()
      page.on('pageerror', (e) => console.error('PAGEERROR:', String(e)))
      page.on('console', (m) => { if (m.type() === 'error') console.error('CONSOLE:', m.text()) })

      await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 })
      await page.goto(`http://127.0.0.1:${port}/studio`, { waitUntil: 'networkidle0', timeout: 60000 })
      await page.waitForFunction(() => Boolean(/** @type {any} */ (window).studioReady), { timeout: 30000 })

      const wordmarks = {
        dark: await loadWordmark('dark'),
        light: await loadWordmark('light'),
        'light-ink': await loadWordmark('light-ink')
      }

      for (const key of requested) {
        const shot = ALL_SHOTS[/** @type {keyof typeof ALL_SHOTS} */ (key)]
        if (!shot) throw new Error(`Unknown shot: ${key}`)
        await page.setViewport({ width: shot.width, height: shot.height, deviceScaleFactor: 1 })
        const rawTheme = shot.overlay?.theme
        const theme = rawTheme === 'light-ink' ? 'light-ink' : rawTheme === 'light' ? 'light' : 'dark'
        const info = await page.evaluate(
          (s, d, wm) => /** @type {any} */ (window).renderShot(s, d, wm),
          shot,
          DISCS,
          wordmarks[theme]
        )
        const png = await page.screenshot({ type: 'png' })
        const outPath = 'outPath' in shot && typeof shot.outPath === 'string' ? shot.outPath : join(OUT_DIR, shot.file)
        await mkdir(resolve(outPath, '..'), { recursive: true })
        await sharp(png).jpeg({ quality: 92, mozjpeg: true }).toFile(outPath)
        if (writeShare && key === 'a') {
          await sharp(png).jpeg({ quality: 92, mozjpeg: true }).toFile(join(ROOT, 'web', 'static', 'share.jpg'))
          console.log('web/static/share.jpg (1200x630)')
        }
        if (makeThumbs) {
          await sharp(png).resize(400).jpeg({ quality: 88, mozjpeg: true }).toFile(join(thumbDir, shot.file))
        }
        console.log(`${shot.file} (${shot.width}x${shot.height}) drawn=${info.drawn} samples=${info.video.samples}`)
      }
      await page.close()
    }
    if (renderWeb) await renderWebExtras(browser)
  } finally {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
    browser.process()?.kill()
    server.close()
    server.closeAllConnections()
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {})
  }
}

if (buildSheet || sheetOnly) await makeContactSheet()
if (renderWeb) await makeWebContactSheet()
