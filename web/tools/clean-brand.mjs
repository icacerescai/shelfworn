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

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const OUT_DIR = join(ROOT, 'dist', 'marca', 'clean')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const TAGLINE = 'Your collection, back on the shelf'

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
    title: 'Rain on the Skylight',
    artist: 'Nobody in Particular',
    year: 2026,
    tracks: 3,
    cover: '/covers/rain-skylight.webp'
  },
  'salt-road': {
    id: 'salt-road',
    title: 'Salt Road',
    artist: 'Horizon Four',
    year: 2025,
    tracks: 4,
    cover: '/covers/salt-road.webp'
  },
  'night-bus': {
    id: 'night-bus',
    title: 'Night Bus',
    artist: 'Late Line',
    year: 2024,
    tracks: 4,
    cover: '/covers/night-bus.webp'
  },
  'cliff-road': {
    id: 'cliff-road',
    title: 'Cliff Road',
    artist: 'Coastline',
    year: 2023,
    tracks: 3,
    cover: '/covers/cliff-road.webp'
  },
  tale: {
    id: 'tale',
    title: 'Archway',
    artist: 'Still Room',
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
      tagline: TAGLINE,
      taglineGap: 20,
      taglineSize: 28.5
    }
  },

  // Facebook cover 1640x624 (820x312 @2x): logo and objects comfortably inside mobile 16:9 crop (1109x624, x: 266..1375)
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
      tagline: TAGLINE,
      taglineGap: 18,
      taglineSize: 21.5
    }
  },

  // TikTok cover 1920x960 (2:1): balanced split cleanly inside the central 75% safe box (x: 240..1680, y: 120..840).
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
      tagline: TAGLINE,
      taglineGap: 24,
      taglineSize: 29.5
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

  // Reddit profile banner 1920x384 (5:1): core brand & hero pair inside central mobile-safe third (x: 560..1360)
  // clear of bottom-left avatar overlap, with softly veiled shelf flanks for desktop monitors.
  reddit: {
    file: 'reddit.jpg',
    width: 1920,
    height: 384,
    fov: 26,
    close: 0.36,
    bend: 1.0,
    backdropZ: -210,
    backdropSize: [900, 260],
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.56, 0.50],
      radius: [0.32, 0.75],
      grain: 0.0025,
      shadows: [
        { x: 0.65, y: 0.54, rx: 0.05, ry: 0.34, strength: 0.45 },
        { x: 0.58, y: 0.58, rx: 0.06, ry: 0.26, strength: 0.48 }
      ]
    },
    veil: {
      z: -102,
      size: [720, 220],
      color: [0.0022, 0.0017, 0.0034],
      baseAlpha: 0.74,
      upperLift: 0.70,
      lowerStart: 0.99,
      lowerAlpha: 0.78,
      centerDark: 0.90
    },
    items: [
      // Softly veiled outer flanks for wide desktop monitors (strictly outside central 560..1360 mobile crop)
      { kind: 'volume', id: 'manga-kiri-01', pos: [-116.0, 0.4, -124.0], rot: [-0.06, 0.36, 0.01], wear: 0.30, open: 0 },
      { kind: 'cd', id: 'rain-skylight', pos: [-92.0, -0.6, -120.0], rot: [-0.05, 0.28, 0.02], wear: 0.38, open: 0, spin: 0.16 },
      { kind: 'cd', id: 'salt-road', pos: [92.0, -0.6, -120.0], rot: [-0.05, -0.26, -0.02], wear: 0.38, open: 0, spin: -0.10 },
      { kind: 'volume', id: 'manga-tram-01', pos: [116.0, 0.4, -124.0], rot: [-0.06, -0.34, -0.01], wear: 0.34, open: 0 },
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

  // Vertical video cover 1080x1920 (9:16): hero pair, logo & tagline strictly inside the shared central grid area
  // visible across Reels/TikTok 3:4 (1080x1440, y: 240..1680) and 1:1 (1080x1080, y: 420..1500).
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
      tagline: TAGLINE,
      taglineGap: 24,
      taglineSize: 31
    }
  },

  // --- Six-slide Spanish carousel (1080x1350, 4:5 vertical, for Instagram & TikTok) ---

  // Slide 1: Shelf with CDs and comics (5 words)
  'carousel-1': {
    file: 'carousel-1.jpg',
    width: 1080,
    height: 1350,
    fov: 28,
    wide: 0.8,
    close: 0.36,
    bend: 1.0,
    backdropZ: -185,
    backdropSize: [360, 400],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.50, 0.56],
      radius: [0.76, 0.48],
      grain: 0.003,
      shadows: [
        { x: 0.50, y: 0.62, rx: 0.46, ry: 0.24, strength: 0.42 }
      ]
    },
    items: [
      // Real mixed shelf row angled in 3D depth (CDs, thick manga, and thin stapled comic — all cleanly inside margins)
      { kind: 'volume', id: 'manga-kiri-01', pos: [-16.6, -3.2, -138.0], rot: [-0.08, 0.42, 0.015], wear: 0.34, open: 0 },
      { kind: 'cd', id: 'rain-skylight', pos: [-9.0, -4.6, -126.0], rot: [-0.06, 0.36, 0.02], wear: 0.42, open: 0.0001, spin: 0.14 },
      { kind: 'volume', id: 'manga-solar-07', pos: [-1.0, -2.5, -116.0], rot: [-0.07, 0.30, 0.01], wear: 0.46, open: 0 },
      { kind: 'cd', id: 'take-one-out', pos: [6.0, -4.2, -108.0], rot: [-0.05, 0.26, 0.02], wear: 0.48, open: 0.0001, spin: 0.08 },
      { kind: 'volume', id: 'comic-orbital-14', pos: [14.2, -2.0, -132.0], rot: [-0.08, -0.34, -0.02], wear: 0.36, open: 0 }
    ],
    overlay: {
      theme: 'dark',
      align: 'headline',
      x: 92,
      y: 120,
      headline: 'Discos, cómics y manga juntos.',
      headlineSize: 60,
      maxWidth: 896
    }
  },

  // Slide 2: A volume out, showing its real thickness (6 words)
  'carousel-2': {
    file: 'carousel-2.jpg',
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
      // Thick 312-page manga turned 3/4 so the recessed striated cream page block & jacket overhang lead the eye
      {
        kind: 'volume',
        id: 'manga-tram-01',
        pos: [0.4, -3.2, -62.0],
        rot: [0.16, 0.82, -0.04],
        wear: 0.38,
        open: 0
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'headline',
      x: 92,
      y: 120,
      headline: 'Cada tomo con su grosor real.',
      headlineSize: 60,
      maxWidth: 896
    }
  },

  // Slide 3: Open and being read (5 words)
  'carousel-3': {
    file: 'carousel-3.jpg',
    width: 1080,
    height: 1350,
    fov: 28,
    wide: 0.8,
    close: 0.42,
    bend: 1.0,
    backdropZ: -165,
    backdropSize: [340, 380],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.50, 0.57],
      radius: [0.72, 0.46],
      grain: 0.003,
      shadows: [
        { x: 0.50, y: 0.61, rx: 0.42, ry: 0.26, strength: 0.46 }
      ]
    },
    items: [
      // Real 3D RTL manga opened wide showing its tucked French flap on the inside cover and first inked manga page
      {
        kind: 'volume',
        id: 'manga-kiri-01',
        cacheKey: 'open-flap',
        pos: [-4.6, -3.2, -73.0],
        rot: [-0.07, 0.14, 0.01],
        wear: 0.30,
        open: 2.38,
        flex: 0.05
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'headline',
      x: 92,
      y: 120,
      headline: 'Abrilo y empezá a leer.',
      headlineSize: 60,
      maxWidth: 896
    }
  },

  // Slide 4: Music playing while reading (5 words)
  'carousel-4': {
    file: 'carousel-4.jpg',
    width: 1080,
    height: 1350,
    fov: 28,
    wide: 0.8,
    close: 0.52,
    bend: 1.0,
    backdropZ: -175,
    backdropSize: [360, 400],
    backdrop: {
      center: [0.0105, 0.0082, 0.0160],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.50, 0.57],
      radius: [0.72, 0.50],
      grain: 0.003,
      shadows: [
        { x: 0.52, y: 0.41, rx: 0.36, ry: 0.16, strength: 0.42 },
        { x: 0.50, y: 0.74, rx: 0.38, ry: 0.22, strength: 0.45 }
      ]
    },
    items: [
      // Real open CD jewel case playing track 2 (real trackList ink on open lid + real progress gauge ring around disc)
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [6.4, 5.2, -88.0],
        rot: [-0.06, 0.14, 0.015],
        wear: 0.42,
        open: 0.82,
        spin: 0.36,
        playingTrack: 1,
        tracks: ['Still Life', 'Morning Glass', 'Old Key', 'Last Train'],
        gauge: { track: 0.42, trackShows: 1, volume: 0.72, volumeShows: 0 }
      },
      // Real open full-color stapled comic (inside cover on left + vibrant comic panels on right)
      {
        kind: 'volume',
        id: 'comic-orbital-14',
        cacheKey: 'comic-open',
        pos: [7.6, -15.5, -138.0],
        rot: [-0.08, -0.10, -0.01],
        wear: 0.32,
        open: 2.52,
        flex: 0.04
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'headline',
      x: 92,
      y: 108,
      headline: 'Escuchá un disco mientras leés.',
      headlineSize: 58,
      maxWidth: 896
    }
  },

  // Slide 5: New beside worn (5 words)
  'carousel-5': {
    file: 'carousel-5.jpg',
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
        id: 'manga-kiri-01',
        cacheKey: 'new',
        pos: [-6.5, -2.8, -75.0],
        rot: [-0.04, 0.26, 0.01],
        wear: 0,
        open: 0
      },
      // Right: heavily loved volume showing rubbed corners, fore-edge pale paper fiber, and spine creases (wear: 0.96)
      {
        kind: 'volume',
        id: 'manga-kiri-01',
        cacheKey: 'worn',
        pos: [6.7, -2.8, -75.0],
        rot: [-0.04, 0.26, 0.01],
        wear: 0.96,
        open: 0
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'headline',
      x: 92,
      y: 120,
      headline: 'Se gasta con el uso.',
      headlineSize: 60,
      maxWidth: 896
    }
  },

  // Slide 6: Closing slide — logo, «Tu colección, de vuelta en el estante», «Gratis», shelfworn.dev
  'carousel-6': {
    file: 'carousel-6.jpg',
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
      theme: 'dark',
      align: 'closing',
      x: 540,
      y: 892,
      logoWidth: 486,
      tagline: 'Tu colección, de vuelta en el estante',
      taglineGap: 26,
      taglineSize: 33,
      footer: ['Gratis', 'shelfworn.dev'],
      footerGap: 28,
      footerSize: 28
    }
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
  #stage {
    position: fixed; inset: 0; width: 100%; height: 100%; display: block;
  }
  #overlay {
    position: fixed; inset: 0; pointer-events: none;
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
<div id="overlay"></div>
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
import { SAMPLE_VOLUMES, drawInteriorPage, madeUp } from '/tools/volume/artwork.js'

const canvas = document.getElementById('stage')
const overlay = document.getElementById('overlay')

await Promise.all([document.fonts.ready, loadFaces()])
const stage = await createStage(canvas, { light: () => false })
stage.look({ shine: 'full', shadows: 'off', detail: 0 })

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

function getVolume(id, dim = 1, cacheKey = '', spreadPages = null) {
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
  if (spreadPages && spreadPages.length === 2) {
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
      const entry = getVolume(item.id, item.dim ?? 1, item.cacheKey ?? '', item.spreadPages ?? null)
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
  return { drawn: stage.drawn(), video: stage.videoState() }
}

window.studioReady = true
</script>
</body>
</html>`
}

function startServer() {
  const html = buildStudioHtml()
  return createServer(async (req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    if (pathname === '/' || pathname === '/studio') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(html)
      return
    }
    let filePath = ''
    if (pathname.startsWith('/vendor/three/')) filePath = join(ROOT, 'node_modules', 'three', pathname.slice('/vendor/three/'.length))
    else if (pathname.startsWith('/models/') || pathname.startsWith('/font/')) filePath = join(ROOT, 'public', pathname.slice(1))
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

const args = process.argv.slice(2)
const onlyArg = args.find((a) => a.startsWith('--only='))
const writeShare = args.includes('--share')
const buildSheet = args.includes('--sheet')
const sheetOnly = args.includes('--sheet-only')
const requested = sheetOnly
  ? []
  : onlyArg
    ? onlyArg.slice('--only='.length).split(',').filter(Boolean)
    : writeShare
      ? ['a', 'readme']
      : [
          'a', 'b', 'c', 'a-light',
          'x', 'youtube', 'facebook', 'tiktok',
          'github', 'reddit', 'vertical-cover',
          'carousel-1', 'carousel-2', 'carousel-3', 'carousel-4', 'carousel-5', 'carousel-6',
          'readme'
        ]
const makeThumbs = args.includes('--thumbs')
const useGpu = args.includes('--gpu')

/** Builds a clean labeled contact sheet of every rendered image in dist/marca/clean/. */
async function makeContactSheet() {
  const entries = [
    ['a.jpg', 'A · Share (1200x630)'],
    ['b.jpg', 'B · Open Still Life (1200x630)'],
    ['c.jpg', 'C · Warm Light (1200x630)'],
    ['a-light.jpg', 'A-Light · #e6d6ab (1200x630)'],
    ['github.jpg', 'GitHub Preview (1280x640)'],
    ['x.jpg', 'X Header (1500x500)'],
    ['facebook.jpg', 'Facebook Cover (1640x624)'],
    ['tiktok.jpg', 'TikTok Cover (1920x960)'],
    ['youtube.jpg', 'YouTube Banner (2560x1440)'],
    ['reddit.jpg', 'Reddit Banner (1920x384)'],
    ['vertical-cover.jpg', 'Vertical Cover (1080x1920)'],
    ['../docs/readme/comics.jpg', 'README Comics (1200x630)'],
    ['carousel-1.jpg', 'Carousel 1 (1080x1350)'],
    ['carousel-2.jpg', 'Carousel 2 (1080x1350)'],
    ['carousel-3.jpg', 'Carousel 3 (1080x1350)'],
    ['carousel-4.jpg', 'Carousel 4 (1080x1350)'],
    ['carousel-5.jpg', 'Carousel 5 (1080x1350)'],
    ['carousel-6.jpg', 'Carousel 6 (1080x1350)']
  ]
  const cols = 3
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
    `<text x="${pad}" y="44" fill="#f5ebdd" font-family="Arial,sans-serif" font-size="24" font-weight="700">Shelfworn 0.5.0 — Launch Picture Set</text>`
  ]
  for (let i = 0; i < entries.length; i++) {
    const [rel, title] = entries[i]
    const file = rel.startsWith('../') ? join(ROOT, rel.slice(3)) : join(OUT_DIR, rel)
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
    .toFile(join(OUT_DIR, 'contact-sheet.jpg'))
  console.log(`contact-sheet.jpg (${W}x${H})`)
}

await mkdir(OUT_DIR, { recursive: true })
const thumbDir = join(OUT_DIR, '_thumbs')
if (makeThumbs) await mkdir(thumbDir, { recursive: true })

if (requested.length) {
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
      const shot = SHOTS[/** @type {keyof typeof SHOTS} */ (key)]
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
  } finally {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
    browser.process()?.kill()
    server.close()
    server.closeAllConnections()
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {})
  }
}

if (buildSheet || sheetOnly) await makeContactSheet()
