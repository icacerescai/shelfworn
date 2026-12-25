// Original made-up cover, spine, flap, and interior page artwork for manga volumes, comics, and companion CDs.
// Zero published works, zero external images, zero marks of others. Deterministic per volume id.
import { seeded, spineColours } from '../art.js'
import { FACES } from '../lettering.js'
import { kindOf, wearOf } from './metrics.js'

/** @typedef {import('./metrics.js').Volume} Volume */
/** @typedef {{ image: HTMLCanvasElement | OffscreenCanvas, width: number, height: number }} PagePicture */

/**
 * Curated original made-up sample volumes for trials and mixed-shelf checks.
 * Covers RTL & LTR manga of varied page counts, thin stapled comics (3-5 mm), and long series volumes.
 * @type {Volume[]}
 */
export const SAMPLE_VOLUMES = [
  { id: 'manga-kiri-01', series: 'KIRI NO MACHI', number: 1, title: 'Lanterns in the Fog', pages: 192, rtl: true, at: 0, author: 'Haruka Sato', kind: 'manga' },
  { id: 'comic-orbital-14', series: 'ORBITAL DRIFT', number: 14, title: 'Perihelion Burn', pages: 32, rtl: false, at: 0, author: 'M. Lindqvist', kind: 'comic' },
  { id: 'manga-solar-07', series: 'SOLAR KILN', number: 7, title: 'Ash & Glaze', pages: 248, rtl: true, at: 44, author: 'Kenji Morita', kind: 'manga' },
  { id: 'comic-canyon-03', series: 'RED CANYON', number: 3, title: 'Noon at Mesa Nine', pages: 48, rtl: false, at: 6, author: 'R. Alvarez', kind: 'comic' },
  { id: 'manga-harbor-03', series: 'PAPER HARBOR', number: 3, title: 'Folded Tide', pages: 160, rtl: false, at: 12, author: 'Elena Cruz', kind: 'manga' },
  { id: 'comic-copper-07', series: 'COPPER MASK', number: 7, title: 'Rain on Pier Four', pages: 28, rtl: false, at: 0, author: 'D. Kowalski', kind: 'comic' },
  { id: 'manga-tram-01', series: 'NIGHT TRAM 9', number: 1, title: 'Last Car South', pages: 312, rtl: true, at: 0, author: 'Daichi Mori', kind: 'manga' },
  { id: 'comic-garden-01', series: 'STATIC GARDEN', number: 1, title: 'Bloom Circuit', pages: 60, rtl: false, at: 2, author: 'S. Okafor', kind: 'comic' },
  { id: 'manga-orchard-05', series: 'GLASS ORCHARD', number: 5, title: 'Winter Prune', pages: 184, rtl: true, at: 18, author: 'Mina Park', kind: 'manga' },
  { id: 'comic-signal-09', series: 'SIGNAL ZERO', number: 9, title: 'Echo Bearing', pages: 36, rtl: false, at: 0, author: 'L. Navarro', kind: 'comic' },
  { id: 'manga-tide-12', series: 'IRON TIDE', number: 12, title: 'Breakwater', pages: 210, rtl: false, at: 90, author: 'Tomas Vega', kind: 'manga' },
  { id: 'manga-kiri-42', series: 'KIRI NO MACHI', number: 42, title: 'Bridge of Bells', pages: 204, rtl: true, at: 63, author: 'Haruka Sato', kind: 'manga' }
]

/** Companion made-up CD albums for mixed-media view tests. */
export const SAMPLE_DISCS = [
  { id: 'cd-late-static', title: 'LATE STATIC', artist: 'NOON WIRE', year: 2024, accent: '#6ec4d8', bg: '#16202a' },
  { id: 'cd-velvet-rail', title: 'VELVET RAIL', artist: 'SORA & THE BAND', year: 2022, accent: '#e46c8e', bg: '#211521' },
  { id: 'cd-sundial', title: 'SUNDIAL', artist: 'KILN QUARTET', year: 2025, accent: '#e6b85c', bg: '#221c14' },
  { id: 'cd-amber-tape', title: 'AMBER TAPE', artist: 'FOUR CORNERS', year: 2021, accent: '#83c987', bg: '#162119' }
]

/** Curated palettes keyed by series so volumes of one series share visual identity. */
/** @type {Record<string, { bg: string, ink: string, accent: string, accent2: string, paper: string, motif: string, jp?: string }>} */
const SERIES_LOOK = {
  'KIRI NO MACHI': { bg: '#19353c', ink: '#f6efe0', accent: '#e8684a', accent2: '#95c5bf', paper: '#efe8d8', motif: 'lantern', jp: '霧の街' },
  'SOLAR KILN': { bg: '#e8dcc6', ink: '#261d17', accent: '#c94a2b', accent2: '#e2a23b', paper: '#f4ebd9', motif: 'sun', jp: '太陽窯' },
  'PAPER HARBOR': { bg: '#f2ede1', ink: '#1d3247', accent: '#3c6e9c', accent2: '#d97856', paper: '#f5f1e6', motif: 'crane' },
  'NIGHT TRAM 9': { bg: '#1f1829', ink: '#f7ecda', accent: '#f0a647', accent2: '#a676c4', paper: '#ebe1d2', motif: 'tram', jp: '夜電九' },
  'GLASS ORCHARD': { bg: '#26382d', ink: '#f4f0e4', accent: '#b7d48c', accent2: '#e59d78', paper: '#eef0e3', motif: 'botanical', jp: '硝子園' },
  'IRON TIDE': { bg: '#1b2838', ink: '#f2ece2', accent: '#e36e56', accent2: '#7ca2c4', paper: '#ece8df', motif: 'lighthouse' },
  'ORBITAL DRIFT': { bg: '#132752', ink: '#fff7e0', accent: '#f5b82e', accent2: '#e6493e', paper: '#f6f2e8', motif: 'starburst' },
  'RED CANYON': { bg: '#cf4e2b', ink: '#1c1410', accent: '#f3d166', accent2: '#2d7d82', paper: '#f5efe0', motif: 'mesa' },
  'COPPER MASK': { bg: '#17171d', ink: '#f5eedf', accent: '#d93d4b', accent2: '#d49a4c', paper: '#ede8de', motif: 'noir' },
  'STATIC GARDEN': { bg: '#1e132c', ink: '#f8f3eb', accent: '#eb4b98', accent2: '#5de2b8', paper: '#f3eff5', motif: 'circuit' },
  'SIGNAL ZERO': { bg: '#f4efe2', ink: '#17191f', accent: '#de3f33', accent2: '#33658a', paper: '#f4efe2', motif: 'radar' }
}

/** @param {number} w @param {number} h */
function makeCanvas(w, h) {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }))
    return { c, g }
  }
  const c = new OffscreenCanvas(w, h)
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }))
  return { c, g }
}

/** @param {Volume} volume */
function paletteFor(volume) {
  if (SERIES_LOOK[volume.series]) return SERIES_LOOK[volume.series]
  const r = seeded(volume.series || volume.id)
  const h = Math.floor(r() * 360)
  return {
    bg: `hsl(${h} 36% 22%)`,
    ink: '#f6efe4',
    accent: `hsl(${(h + 150) % 360} 74% 58%)`,
    accent2: `hsl(${(h + 40) % 360} 55% 68%)`,
    paper: '#f0eadc',
    motif: ['lantern', 'sun', 'starburst', 'radar'][Math.floor(r() * 4)]
  }
}

/** Draws subtle halftone dots in a rectangle. @param {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D} g @param {number} x @param {number} y @param {number} w @param {number} h @param {string} color @param {number} step @param {number} radius */
function halftone(g, x, y, w, h, color, step, radius) {
  g.save()
  g.fillStyle = color
  for (let yy = y; yy < y + h; yy += step) {
    const shift = ((yy / step) | 0) % 2 ? step * 0.5 : 0
    for (let xx = x + shift; xx < x + w; xx += step) {
      g.beginPath()
      g.arc(xx, yy, radius, 0, Math.PI * 2)
      g.fill()
    }
  }
  g.restore()
}

/** Draws original geometric/illustrative cover art for a motif. @param {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D} g @param {number} w @param {number} h @param {ReturnType<typeof paletteFor>} look @param {number} num @param {() => number} rand */
function drawMotif(g, w, h, look, num, rand) {
  g.save()
  const cx = w * 0.5
  const cy = h * 0.52

  if (look.motif === 'lantern') {
    // Misty layers + glowing paper lantern + bridge arch
    const grad = g.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, '#10242a')
    grad.addColorStop(0.55, look.bg)
    grad.addColorStop(1, '#0d1b20')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    // Soft mist bands
    for (let i = 0; i < 4; i++) {
      g.fillStyle = `rgba(149,197,191,${0.09 + i * 0.04})`
      g.beginPath()
      g.ellipse(cx + (i % 2 ? -w * 0.14 : w * 0.12), h * (0.42 + i * 0.14), w * 0.65, h * 0.09, 0, 0, Math.PI * 2)
      g.fill()
    }
    // Glowing halo
    const glow = g.createRadialGradient(cx, cy - h * 0.03, w * 0.02, cx, cy - h * 0.03, w * 0.44)
    glow.addColorStop(0, 'rgba(232,104,74,0.85)')
    glow.addColorStop(0.45, 'rgba(232,104,74,0.22)')
    glow.addColorStop(1, 'rgba(232,104,74,0)')
    g.fillStyle = glow
    g.fillRect(0, 0, w, h)
    // Lantern silhouette + ribs
    g.strokeStyle = look.ink
    g.lineWidth = w * 0.012
    g.beginPath()
    g.moveTo(cx, h * 0.16)
    g.lineTo(cx, cy - h * 0.17)
    g.stroke()
    g.fillStyle = look.accent
    g.beginPath()
    g.ellipse(cx, cy - h * 0.03, w * 0.17, h * 0.145, 0, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = '#251513'
    g.lineWidth = w * 0.008
    for (let k = -2; k <= 2; k++) {
      g.beginPath()
      g.ellipse(cx, cy - h * 0.03, w * 0.17 * (1 - Math.abs(k) * 0.14), h * 0.026, 0, 0, Math.PI * 2)
      g.stroke()
    }
    // Silhouette rooftops at bottom
    g.fillStyle = '#0c161a'
    g.beginPath()
    g.moveTo(0, h)
    g.lineTo(0, h * 0.78)
    g.lineTo(w * 0.24, h * 0.72)
    g.lineTo(w * 0.46, h * 0.79)
    g.lineTo(w * 0.72, h * 0.70)
    g.lineTo(w, h * 0.76)
    g.lineTo(w, h)
    g.closePath()
    g.fill()
  } else if (look.motif === 'sun') {
    g.fillStyle = look.bg
    g.fillRect(0, 0, w, h)
    // Large graphic vermilion sun + stepped ceramic kiln arches
    g.fillStyle = look.accent
    g.beginPath()
    g.arc(cx, h * 0.43, w * 0.29, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = look.accent2
    g.beginPath()
    g.arc(cx + w * 0.06, h * 0.41, w * 0.13, 0, Math.PI * 2)
    g.fill()
    // Arches
    for (let i = 0; i < 3; i++) {
      g.fillStyle = i === 0 ? '#3a2a22' : i === 1 ? '#573d30' : '#261d17'
      const top = h * (0.56 + i * 0.09)
      g.fillRect(w * (0.1 + i * 0.08), top, w * (0.8 - i * 0.16), h - top)
      g.fillStyle = look.bg
      g.beginPath()
      g.arc(cx, top + h * 0.08, w * (0.18 - i * 0.04), Math.PI, 0)
      g.fill()
    }
  } else if (look.motif === 'crane') {
    g.fillStyle = look.bg
    g.fillRect(0, 0, w, h)
    // Indigo sea bands
    for (let i = 0; i < 5; i++) {
      g.fillStyle = i % 2 ? '#234466' : '#325b84'
      g.beginPath()
      g.moveTo(0, h * (0.64 + i * 0.07))
      g.quadraticCurveTo(w * 0.35, h * (0.58 + i * 0.07), w * 0.65, h * (0.66 + i * 0.07))
      g.quadraticCurveTo(w * 0.85, h * (0.70 + i * 0.07), w, h * (0.63 + i * 0.07))
      g.lineTo(w, h)
      g.lineTo(0, h)
      g.closePath()
      g.fill()
    }
    // Origami bird facets
    const pts = [
      [[0.5, 0.28], [0.22, 0.42], [0.47, 0.47], look.accent2],
      [[0.5, 0.28], [0.80, 0.39], [0.54, 0.49], '#e78e6b'],
      [[0.47, 0.47], [0.54, 0.49], [0.35, 0.57], '#b9593d'],
      [[0.47, 0.47], [0.5, 0.28], [0.54, 0.49], '#f4b592']
    ]
    for (const [a, b, c, col] of pts) {
      g.fillStyle = /** @type {string} */ (col)
      g.beginPath()
      g.moveTo(/** @type {number[]} */ (a)[0] * w, /** @type {number[]} */ (a)[1] * h)
      g.lineTo(/** @type {number[]} */ (b)[0] * w, /** @type {number[]} */ (b)[1] * h)
      g.lineTo(/** @type {number[]} */ (c)[0] * w, /** @type {number[]} */ (c)[1] * h)
      g.closePath()
      g.fill()
    }
  } else if (look.motif === 'tram') {
    const grad = g.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, '#140f1d')
    grad.addColorStop(1, '#2b1e38')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    // Diagonal rain streaks
    g.strokeStyle = 'rgba(247,236,218,0.16)'
    g.lineWidth = w * 0.004
    for (let i = 0; i < 42; i++) {
      const rx = rand() * w
      const ry = rand() * h
      g.beginPath()
      g.moveTo(rx, ry)
      g.lineTo(rx - w * 0.05, ry + h * 0.11)
      g.stroke()
    }
    // Glowing tram front
    g.fillStyle = '#382a4a'
    g.fillRect(w * 0.22, h * 0.33, w * 0.56, h * 0.42)
    g.fillStyle = look.accent
    g.fillRect(w * 0.27, h * 0.39, w * 0.2, h * 0.17)
    g.fillRect(w * 0.53, h * 0.39, w * 0.2, h * 0.17)
    // Headlight + wet rail reflections
    g.beginPath()
    g.arc(cx, h * 0.65, w * 0.055, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = 'rgba(240,166,71,0.32)'
    g.fillRect(w * 0.29, h * 0.77, w * 0.16, h * 0.22)
    g.fillRect(w * 0.55, h * 0.77, w * 0.16, h * 0.22)
  } else if (look.motif === 'botanical') {
    g.fillStyle = look.bg
    g.fillRect(0, 0, w, h)
    // Glass greenhouse arches + leaves
    g.strokeStyle = 'rgba(244,240,228,0.28)'
    g.lineWidth = w * 0.01
    for (let i = 0; i < 3; i++) {
      g.beginPath()
      g.arc(cx, h * 0.56, w * (0.24 + i * 0.12), Math.PI, 0)
      g.stroke()
    }
    for (let i = 0; i < 7; i++) {
      const a = -0.9 + i * 0.3
      g.save()
      g.translate(cx, h * 0.72)
      g.rotate(a)
      g.fillStyle = i % 2 ? look.accent : look.accent2
      g.beginPath()
      g.ellipse(0, -h * 0.18, w * 0.065, h * 0.16, 0, 0, Math.PI * 2)
      g.fill()
      g.restore()
    }
  } else if (look.motif === 'lighthouse') {
    g.fillStyle = look.bg
    g.fillRect(0, 0, w, h)
    // Light cone
    g.fillStyle = 'rgba(242,236,226,0.22)'
    g.beginPath()
    g.moveTo(w * 0.34, h * 0.36)
    g.lineTo(w, h * 0.18)
    g.lineTo(w, h * 0.56)
    g.closePath()
    g.fill()
    // Tower
    g.fillStyle = look.ink
    g.beginPath()
    g.moveTo(w * 0.26, h * 0.85)
    g.lineTo(w * 0.31, h * 0.35)
    g.lineTo(w * 0.39, h * 0.35)
    g.lineTo(w * 0.44, h * 0.85)
    g.closePath()
    g.fill()
    g.fillStyle = look.accent
    g.fillRect(w * 0.29, h * 0.49, w * 0.12, h * 0.09)
    g.fillRect(w * 0.275, h * 0.67, w * 0.15, h * 0.09)
  } else if (look.motif === 'starburst') {
    // Retro sci-fi comic starburst
    g.fillStyle = look.bg
    g.fillRect(0, 0, w, h)
    halftone(g, 0, h * 0.2, w, h * 0.8, 'rgba(255,247,224,0.1)', Math.round(w * 0.032), w * 0.008)
    g.fillStyle = look.accent
    g.beginPath()
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      const rad = i % 2 ? w * 0.26 : w * 0.54
      const px = cx + Math.cos(a) * rad
      const py = cy + Math.sin(a) * rad * 1.05
      if (i === 0) g.moveTo(px, py)
      else g.lineTo(px, py)
    }
    g.closePath()
    g.fill()
    // Orbital ring + planet
    g.fillStyle = look.accent2
    g.beginPath()
    g.arc(cx, cy, w * 0.2, 0, Math.PI * 2)
    g.fill()
    g.strokeStyle = look.ink
    g.lineWidth = w * 0.025
    g.beginPath()
    g.ellipse(cx, cy, w * 0.42, h * 0.09, -0.32, 0, Math.PI * 2)
    g.stroke()
  } else if (look.motif === 'mesa') {
    const grad = g.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, '#2d7d82')
    grad.addColorStop(0.45, '#e89643')
    grad.addColorStop(1, look.bg)
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    g.fillStyle = look.accent
    g.beginPath()
    g.arc(w * 0.68, h * 0.4, w * 0.19, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#331710'
    g.beginPath()
    g.moveTo(0, h)
    g.lineTo(0, h * 0.64)
    g.lineTo(w * 0.16, h * 0.54)
    g.lineTo(w * 0.46, h * 0.54)
    g.lineTo(w * 0.55, h * 0.68)
    g.lineTo(w * 0.72, h * 0.62)
    g.lineTo(w * 0.9, h * 0.62)
    g.lineTo(w, h * 0.74)
    g.lineTo(w, h)
    g.closePath()
    g.fill()
  } else if (look.motif === 'noir') {
    g.fillStyle = look.bg
    g.fillRect(0, 0, w, h)
    // Dramatic crimson spotlight triangle
    g.fillStyle = look.accent
    g.beginPath()
    g.moveTo(w * 0.15, h * 0.22)
    g.lineTo(w * 0.95, h * 0.56)
    g.lineTo(w * 0.42, h * 0.96)
    g.closePath()
    g.fill()
    // City blocks
    g.fillStyle = '#0d0d12'
    const blocks = [[0.06, 0.58, 0.18], [0.28, 0.46, 0.22], [0.55, 0.54, 0.16], [0.74, 0.42, 0.22]]
    for (const [bx, by, bw] of blocks) g.fillRect(bx * w, by * h, bw * w, h * (1 - by))
    // Mask silhouette
    g.fillStyle = look.accent2
    g.beginPath()
    g.moveTo(w * 0.34, h * 0.46)
    g.lineTo(w * 0.66, h * 0.46)
    g.lineTo(w * 0.6, h * 0.62)
    g.lineTo(w * 0.5, h * 0.57)
    g.lineTo(w * 0.4, h * 0.62)
    g.closePath()
    g.fill()
  } else if (look.motif === 'circuit') {
    g.fillStyle = look.bg
    g.fillRect(0, 0, w, h)
    // Botanical lightning lines
    g.strokeStyle = look.accent2
    g.lineWidth = w * 0.014
    for (let i = 0; i < 6; i++) {
      g.beginPath()
      g.moveTo(cx, h * 0.88)
      const tx = w * (0.14 + i * 0.145)
      g.lineTo(tx, h * 0.52)
      g.lineTo(tx + (i % 2 ? 1 : -1) * w * 0.08, h * 0.34)
      g.stroke()
      g.fillStyle = look.accent
      g.beginPath()
      g.arc(tx + (i % 2 ? 1 : -1) * w * 0.08, h * 0.34, w * 0.055, 0, Math.PI * 2)
      g.fill()
    }
  } else {
    // Radar rings
    g.fillStyle = look.bg
    g.fillRect(0, 0, w, h)
    g.strokeStyle = look.accent2
    g.lineWidth = w * 0.012
    for (let i = 1; i <= 4; i++) {
      g.beginPath()
      g.arc(cx, cy, w * 0.11 * i, 0, Math.PI * 2)
      g.stroke()
    }
    g.fillStyle = look.accent
    g.beginPath()
    g.moveTo(cx, cy)
    g.arc(cx, cy, w * 0.44, -0.7, -0.15)
    g.closePath()
    g.fill()
  }

  // Volume-number specific geometric stamp so every volume in a series looks distinct.
  g.fillStyle = 'rgba(255,255,255,0.08)'
  g.beginPath()
  g.arc(w * (0.2 + ((num * 37) % 60) / 100), h * 0.25, w * 0.08, 0, Math.PI * 2)
  g.fill()
  g.restore()
}

/**
 * Draws the front cover artwork for a manga volume or comic, with deterministic subtle edge wear.
 * @param {Volume} volume
 * @param {number} [width]
 */
export function drawFrontCover(volume, width = 512) {
  const kind = kindOf(volume)
  const height = Math.round(width * (kind === 'comic' ? 26 / 17 : 17.5 / 11.5))
  const { c, g } = makeCanvas(width, height)
  const look = paletteFor(volume)
  const wear = wearOf(volume.id)
  const rand = seeded(`${volume.id}:front`)
  const face = FACES[Math.floor(rand() * FACES.length)]

  drawMotif(g, width, height, look, volume.number ?? 1, rand)

  if (kind === 'comic') {
    // Classic comic masthead banner across top + issue corner box
    const mastH = Math.round(height * 0.175)
    g.fillStyle = 'rgba(12,12,16,0.82)'
    g.fillRect(0, 0, width, mastH)
    // Corner issue box on spine side
    const boxW = Math.round(width * 0.2)
    const boxX = volume.rtl ? width - boxW - width * 0.035 : width * 0.035
    g.fillStyle = look.paper
    g.fillRect(boxX, height * 0.024, boxW, mastH * 0.74)
    g.strokeStyle = '#141418'
    g.lineWidth = Math.max(2, width * 0.006)
    g.strokeRect(boxX, height * 0.024, boxW, mastH * 0.74)
    g.fillStyle = '#141418'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = face.small.replace('{s}', String(Math.round(width * 0.038)))
    g.fillText('ISSUE', boxX + boxW / 2, height * 0.052)
    g.font = face.large.replace('{s}', String(Math.round(width * 0.09)))
    g.fillText(`#${volume.number}`, boxX + boxW / 2, height * 0.105)

    // Bold masthead series title
    const titleX = volume.rtl ? width * 0.05 : boxX + boxW + width * 0.035
    const titleW = width - boxW - width * 0.12
    g.fillStyle = look.accent
    g.textAlign = 'left'
    g.font = face.large.replace('{s}', String(Math.round(width * 0.115)))
    g.fillText(volume.series, titleX, height * 0.095, titleW)

    // Bottom issue title strip
    g.fillStyle = 'rgba(14,14,18,0.84)'
    g.fillRect(width * 0.04, height * 0.875, width * 0.92, height * 0.088)
    g.fillStyle = '#f8f2e6'
    g.textAlign = 'center'
    g.font = face.small.replace('{s}', String(Math.round(width * 0.048)))
    g.fillText(volume.title.toUpperCase(), width * 0.5, height * 0.919, width * 0.84)

    // Subtle spine ticks & color-breaking along stapled edge
    const edgeX = volume.rtl ? width : 0
    const dir = volume.rtl ? -1 : 1
    for (let i = 0; i < 9; i++) {
      const ty = height * (0.12 + rand() * 0.76)
      const len = width * (0.015 + rand() * 0.032) * (0.5 + wear.edgeWear)
      g.strokeStyle = `rgba(248,242,230,${0.18 + wear.spineRub * 0.45})`
      g.lineWidth = Math.max(1.2, width * 0.004)
      g.beginPath()
      g.moveTo(edgeX, ty)
      g.lineTo(edgeX + dir * len, ty + (rand() - 0.5) * width * 0.015)
      g.stroke()
    }
  } else {
    // Manga tankōbon jacket layout: clean editorial title block + volume badge + author
    const pad = width * 0.075
    // Subtle top editorial bar
    g.fillStyle = look.ink
    g.textAlign = 'left'
    g.textBaseline = 'top'
    g.font = face.large.replace('{s}', String(Math.round(width * 0.102)))
    g.fillText(volume.series, pad, height * 0.055, width * 0.61)

    if (look.jp) {
      g.fillStyle = look.accent
      g.font = `700 ${Math.round(width * 0.068)}px "Yu Gothic UI", "Meiryo", sans-serif`
      g.fillText(look.jp, pad, height * 0.145)
    }

    // Crisp volume number square pill
    const pill = width * 0.17
    const px = width - pad - pill
    g.fillStyle = look.accent
    g.fillRect(px, height * 0.052, pill, pill)
    g.fillStyle = '#151218'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = face.large.replace('{s}', String(Math.round(width * 0.095)))
    g.fillText(String(volume.number), px + pill / 2, height * 0.052 + pill / 2 + 1)

    // Optional Japanese-style paper obi wrap near bottom on some volumes
    if (wear.hasObi) {
      const obiY = height * 0.75
      const obiH = height * 0.175
      g.fillStyle = look.paper
      g.fillRect(0, obiY, width, obiH)
      g.fillStyle = look.accent
      g.fillRect(0, obiY, width, height * 0.01)
      g.fillStyle = '#1d1920'
      g.textAlign = 'left'
      g.textBaseline = 'middle'
      g.font = face.small.replace('{s}', String(Math.round(width * 0.044)))
      g.fillText(volume.title, pad, obiY + obiH * 0.38, width - pad * 2)
      if (volume.author) {
        g.fillStyle = '#5c524a'
        g.font = face.small.replace('{s}', String(Math.round(width * 0.036)))
        g.fillText(volume.author.toUpperCase(), pad, obiY + obiH * 0.72, width - pad * 2)
      }
    } else {
      // Clean bottom title & author footer
      g.fillStyle = 'rgba(14,14,18,0.68)'
      g.fillRect(0, height * 0.855, width, height * 0.145)
      g.fillStyle = '#f6efe2'
      g.textAlign = 'left'
      g.textBaseline = 'middle'
      g.font = face.small.replace('{s}', String(Math.round(width * 0.045)))
      g.fillText(volume.title, pad, height * 0.905, width - pad * 2)
      if (volume.author) {
        g.fillStyle = 'rgba(246,239,226,0.72)'
        g.font = face.small.replace('{s}', String(Math.round(width * 0.035)))
        g.fillText(volume.author, pad, height * 0.955, width - pad * 2)
      }
    }

    // Subtle vertical hinge crease shadow near spine
    const hx = volume.rtl ? width * 0.955 : width * 0.045
    const crease = g.createLinearGradient(hx - width * 0.018, 0, hx + width * 0.018, 0)
    crease.addColorStop(0, 'rgba(0,0,0,0)')
    crease.addColorStop(0.5, 'rgba(0,0,0,0.22)')
    crease.addColorStop(1, 'rgba(255,255,255,0.08)')
    g.fillStyle = crease
    g.fillRect(hx - width * 0.018, 0, width * 0.036, height)
  }

  // Deterministic subtle corner & edge wear (small, believable, never grungy)
  const edgeAlpha = 0.06 + wear.edgeWear * 0.14
  g.strokeStyle = `rgba(245,238,224,${edgeAlpha})`
  g.lineWidth = Math.max(2, width * 0.008)
  g.strokeRect(1, 1, width - 2, height - 2)
  // Softly rubbed corners
  for (const [cx, cy] of [[0, 0], [width, 0], [0, height], [width, height]]) {
    const rad = width * (0.025 + rand() * 0.03) * (0.5 + wear.edgeWear)
    const cg = g.createRadialGradient(cx, cy, 0, cx, cy, rad)
    cg.addColorStop(0, `rgba(238,230,214,${0.26 + wear.edgeWear * 0.35})`)
    cg.addColorStop(1, 'rgba(238,230,214,0)')
    g.fillStyle = cg
    g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2)
  }

  return c
}

/**
 * Draws the back cover of a volume (matching palette, synopsis lines, and colophon).
 * @param {Volume} volume
 * @param {number} [width]
 */
export function drawBackCover(volume, width = 384) {
  const kind = kindOf(volume)
  const height = Math.round(width * (kind === 'comic' ? 26 / 17 : 17.5 / 11.5))
  const { c, g } = makeCanvas(width, height)
  const look = paletteFor(volume)
  const wear = wearOf(volume.id)

  g.fillStyle = look.bg
  g.fillRect(0, 0, width, height)
  // Quiet editorial panel
  const pad = width * 0.1
  g.fillStyle = 'rgba(255,255,255,0.06)'
  g.fillRect(pad, height * 0.12, width - pad * 2, height * 0.42)
  g.fillStyle = look.ink
  g.textAlign = 'left'
  g.textBaseline = 'top'
  g.font = `700 ${Math.round(width * 0.052)}px "Schibsted Grotesk", sans-serif`
  g.fillText(`${volume.series} · ${volume.number}`, pad * 1.25, height * 0.16, width - pad * 2.5)
  g.fillStyle = 'rgba(245,238,224,0.65)'
  for (let i = 0; i < 5; i++) {
    const lw = (width - pad * 2.6) * (i === 4 ? 0.55 : 0.92 - (i % 2) * 0.08)
    g.fillRect(pad * 1.25, height * (0.24 + i * 0.042), lw, height * 0.014)
  }
  // Small graphic colophon square at bottom
  g.fillStyle = look.accent
  g.fillRect(pad, height * 0.82, width * 0.14, width * 0.14)
  g.fillStyle = look.paper
  g.fillRect(width - pad - width * 0.24, height * 0.82, width * 0.24, height * 0.085)
  g.strokeStyle = `rgba(245,238,224,${0.08 + wear.edgeWear * 0.14})`
  g.lineWidth = Math.max(2, width * 0.008)
  g.strokeRect(1, 1, width - 2, height - 2)
  return c
}

/**
 * Draws the manga or comic spine texture: series name, volume number, author, swatch, and deterministic spine wear.
 * @param {Volume} volume
 * @param {HTMLCanvasElement | OffscreenCanvas} frontCover
 * @param {number} [width]
 */
export function drawSpine(volume, frontCover, width = 128) {
  const kind = kindOf(volume)
  const height = Math.round(width * (kind === 'comic' ? 14 : 9.6))
  const { c, g } = makeCanvas(width, height)
  const look = paletteFor(volume)
  const wear = wearOf(volume.id)
  const rand = seeded(`${volume.id}:spine`)

  // Sample cover pixels for harmonious contrast, just like src/art.js
  const sample = makeCanvas(32, 32)
  sample.g.drawImage(frontCover, 0, 0, 32, 32)
  const sampled = spineColours(sample.g.getImageData(0, 0, 32, 32).data)

  g.fillStyle = kind === 'comic' ? look.bg : look.paper
  g.fillRect(0, 0, width, height)

  if (kind === 'comic') {
    // Thin stapled comic spine: color continuation + tiny issue number + wear line
    g.fillStyle = look.accent
    g.fillRect(0, 0, width, height * 0.16)
    g.fillStyle = '#161418'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 ${Math.round(width * 0.42)}px "Schibsted Grotesk", sans-serif`
    g.fillText(`#${volume.number}`, width * 0.5, height * 0.08)

    g.save()
    g.translate(width * 0.5, height * 0.55)
    g.rotate(Math.PI / 2)
    g.fillStyle = look.ink
    g.font = `700 ${Math.round(width * 0.44)}px "Schibsted Grotesk", sans-serif`
    g.fillText(`${volume.series}  ·  ${volume.title}`, 0, 0, height * 0.68)
    g.restore()
  } else {
    // Classic Japanese tankōbon spine: top publisher/accent mark, series title vertical/rotated, volume badge, cover swatch, author
    const bandH = height * 0.055
    g.fillStyle = look.accent
    g.fillRect(0, 0, width, bandH)

    // Volume number badge near top-middle or lower-middle
    const numY = height * 0.105
    const numH = height * 0.072
    g.fillStyle = look.bg
    g.fillRect(width * 0.1, numY, width * 0.8, numH)
    g.fillStyle = look.ink
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 ${Math.round(width * 0.58)}px "Schibsted Grotesk", sans-serif`
    g.fillText(String(volume.number), width * 0.5, numY + numH * 0.52)

    // Series title along spine length
    g.save()
    g.translate(width * 0.5, height * 0.44)
    g.rotate(Math.PI / 2)
    g.fillStyle = '#1b181d'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `800 ${Math.round(width * 0.46)}px "Schibsted Grotesk", sans-serif`
    g.fillText(volume.series, 0, 0, height * 0.44)
    g.restore()

    // Small cropped cover-art thumbnail window on the spine (iconic manga shelf detail!)
    const thumbY = height * 0.695
    const thumbH = height * 0.105
    g.drawImage(frontCover, frontCover.width * 0.15, frontCover.height * 0.22, frontCover.width * 0.7, frontCover.height * 0.5, width * 0.1, thumbY, width * 0.8, thumbH)
    g.strokeStyle = 'rgba(20,18,22,0.28)'
    g.lineWidth = Math.max(1.5, width * 0.02)
    g.strokeRect(width * 0.1, thumbY, width * 0.8, thumbH)

    // Author name along lower spine
    if (volume.author) {
      g.save()
      g.translate(width * 0.5, height * 0.885)
      g.rotate(Math.PI / 2)
      g.fillStyle = `rgb(${sampled.second.map(Math.round).join(',')})`
      g.fillStyle = '#3d3632'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.font = `600 ${Math.round(width * 0.28)}px "Atkinson Hyperlegible", sans-serif`
      g.fillText(volume.author, 0, 0, height * 0.14)
      g.restore()
    }

    // Bottom wrap band if obi is present
    if (wear.hasObi) {
      g.fillStyle = look.accent
      g.fillRect(0, height * 0.945, width, height * 0.055)
    }
  }

  // Deterministic head & tail spine rubbing + subtle paper creases
  for (const edgeY of [0, height]) {
    const gr = g.createLinearGradient(0, edgeY, 0, edgeY === 0 ? height * 0.06 : height * 0.94)
    gr.addColorStop(0, `rgba(232,224,208,${0.25 + wear.spineRub * 0.4})`)
    gr.addColorStop(1, 'rgba(232,224,208,0)')
    g.fillStyle = gr
    g.fillRect(0, edgeY === 0 ? 0 : height * 0.94, width, height * 0.06)
  }
  for (let i = 0; i < 6; i++) {
    const y = rand() * height
    g.strokeStyle = `rgba(90,82,72,${0.05 + wear.spineRub * 0.12})`
    g.lineWidth = Math.max(1, width * 0.015)
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(width, y + (rand() - 0.5) * width * 0.25)
    g.stroke()
  }
  return c
}

/**
 * Draws the inside dust-jacket flap texture (visible when opening a manga volume),
 * with a crisp fold shadow along its inner edge so the layered paper overlap reads immediately.
 * @param {Volume} volume
 */
export function drawFlap(volume) {
  const { c, g } = makeCanvas(192, 512)
  const look = paletteFor(volume)
  g.fillStyle = look.paper
  g.fillRect(0, 0, 192, 512)
  // Soft cast-shadow line along inner tucked edge so the folded flap steps visibly off the inner board
  const edge = g.createLinearGradient(0, 0, 16, 0)
  edge.addColorStop(0, 'rgba(24,20,18,0.28)')
  edge.addColorStop(1, 'rgba(24,20,18,0)')
  g.fillStyle = edge
  g.fillRect(0, 0, 16, 512)
  // Accent side rule
  g.fillStyle = look.accent
  g.fillRect(22, 28, 148, 8)
  // Author portrait block + bio text lines
  g.fillStyle = look.bg
  g.fillRect(28, 56, 68, 68)
  g.fillStyle = look.accent2
  g.beginPath()
  g.arc(62, 86, 18, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#242024'
  g.font = '700 16px "Schibsted Grotesk", sans-serif'
  g.fillText(volume.author ?? volume.series, 28, 152, 136)
  g.fillStyle = 'rgba(36,32,36,0.45)'
  for (let i = 0; i < 11; i++) {
    g.fillRect(28, 174 + i * 20, 134 * (i === 10 ? 0.58 : 0.85 + ((i * 19) % 15) / 100), 6)
  }
  return c
}

/**
 * Draws an authentic comic inside-front-cover page (subtle matte paper stock, editorial credits/indicia box,
 * and centerfold staple crease marks near the spine).
 * @param {Volume} volume
 */
export function drawComicInsideCover(volume) {
  const { c, g } = makeCanvas(384, 588)
  const look = paletteFor(volume)
  g.fillStyle = '#f3eee2'
  g.fillRect(0, 0, 384, 588)
  // Subtle framed editorial title & credits layout
  g.strokeStyle = 'rgba(26,24,28,0.16)'
  g.lineWidth = 2
  g.strokeRect(28, 28, 328, 532)
  g.fillStyle = look.bg
  g.fillRect(46, 54, 292, 18)
  g.fillStyle = '#221f26'
  g.textAlign = 'left'
  g.font = '800 22px "Schibsted Grotesk", sans-serif'
  g.fillText(`${volume.series}  #${volume.number}`, 46, 108, 292)
  g.fillStyle = '#5c5550'
  g.font = '600 14px "Atkinson Hyperlegible", sans-serif'
  g.fillText(volume.title.toUpperCase(), 46, 134, 292)
  if (volume.author) {
    g.fillText(`WRITTEN & DRAWN BY ${volume.author.toUpperCase()}`, 46, 158, 292)
  }
  // Subtle graphic story recap emblem
  g.fillStyle = look.accent
  g.globalAlpha = 0.18
  g.beginPath()
  g.arc(192, 310, 74, 0, Math.PI * 2)
  g.fill()
  g.globalAlpha = 1
  // Indicia fine lines at bottom
  g.fillStyle = 'rgba(34,31,38,0.34)'
  for (let i = 0; i < 4; i++) {
    g.fillRect(46, 480 + i * 14, 292 * (i === 3 ? 0.62 : 0.94), 4)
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
  const { c, g } = makeCanvas(w, h)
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

/**
 * Draws an original made-up interior page (B&W inked manga page or full-color comic page)
 * fulfilling the shared PageSource contract `{ image, width, height }`.
 * @param {Volume} volume
 * @param {number} pageIndex
 * @param {number} [width]
 * @returns {PagePicture}
 */
export function drawInteriorPage(volume, pageIndex, width = 512) {
  const kind = kindOf(volume)
  const height = Math.round(width * (kind === 'comic' ? 26 / 17 : 17.5 / 11.5))
  const { c, g } = makeCanvas(width, height)
  const look = paletteFor(volume)
  const wear = wearOf(volume.id)
  const rand = seeded(`${volume.id}:p:${pageIndex}`)

  // Paper tone (slightly warm off-white for manga, bright matte for comic)
  g.fillStyle = kind === 'manga' ? `rgb(${248 - Math.round(wear.yellowing * 12)},${243 - Math.round(wear.yellowing * 16)},${232 - Math.round(wear.yellowing * 26)})` : '#faf8f2'
  g.fillRect(0, 0, width, height)

  const m = Math.round(width * 0.065)
  const gw = width - m * 2
  const gh = height - m * 2
  const gut = Math.round(width * 0.025)

  // Three-row dynamic panel layout
  const panels = [
    [m, m, gw * 0.56 - gut * 0.5, gh * 0.34 - gut * 0.5],
    [m + gw * 0.56 + gut * 0.5, m, gw * 0.44 - gut * 0.5, gh * 0.34 - gut * 0.5],
    [m, m + gh * 0.34 + gut * 0.5, gw, gh * 0.32 - gut],
    [m, m + gh * 0.66 + gut * 0.5, gw * 0.42 - gut * 0.5, gh * 0.34 - gut * 0.5],
    [m + gw * 0.42 + gut * 0.5, m + gh * 0.66 + gut * 0.5, gw * 0.58 - gut * 0.5, gh * 0.34 - gut * 0.5]
  ]

  panels.forEach(([x, y, w, h], idx) => {
    g.save()
    g.beginPath()
    g.rect(x, y, w, h)
    g.clip()

    if (kind === 'manga') {
      // Crisp B&W ink + screentone manga art
      g.fillStyle = idx === 2 ? '#1e1d21' : idx % 2 === 0 ? '#ede8de' : '#f7f4ec'
      g.fillRect(x, y, w, h)
      if (idx === 0 || idx === 3) halftone(g, x, y, w, h, 'rgba(30,28,32,0.16)', 8, 1.8)
      if (idx === 2) {
        // Dramatic horizontal wide establishing shot with speedlines & silhouette
        g.strokeStyle = 'rgba(248,244,235,0.4)'
        g.lineWidth = 1.5
        for (let k = 0; k < 22; k++) {
          const yy = y + (k / 22) * h
          g.beginPath()
          g.moveTo(x, yy)
          g.lineTo(x + w * (0.25 + rand() * 0.35), yy)
          g.stroke()
        }
        g.fillStyle = '#f6f2e8'
        g.beginPath()
        g.arc(x + w * 0.72, y + h * 0.46, h * 0.34, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = '#19181c'
        g.beginPath()
        g.moveTo(x + w * 0.46, y + h)
        g.lineTo(x + w * 0.66, y + h * 0.45)
        g.lineTo(x + w * 0.88, y + h)
        g.closePath()
        g.fill()
      } else {
        // Stylized ink horizon + figure/object
        g.fillStyle = '#232227'
        g.fillRect(x, y + h * 0.72, w, h * 0.28)
        g.beginPath()
        g.arc(x + w * 0.42, y + h * 0.48, Math.min(w, h) * 0.16, 0, Math.PI * 2)
        g.fill()
      }
      // Speech bubble in panels 1 and 4
      if (idx === 1 || idx === 4) {
        g.fillStyle = '#ffffff'
        g.strokeStyle = '#18171a'
        g.lineWidth = 2.2
        g.beginPath()
        g.ellipse(x + w * 0.56, y + h * 0.34, w * 0.34, h * 0.22, 0, 0, Math.PI * 2)
        g.fill()
        g.stroke()
        g.fillStyle = '#18171a'
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.font = `700 ${Math.round(width * 0.026)}px "Schibsted Grotesk", sans-serif`
        g.fillText(idx === 1 ? 'THE LAST TRAIN.' : 'WE LEAVE AT DUSK.', x + w * 0.56, y + h * 0.34, w * 0.56)
      }
    } else {
      // Vibrant full-color comic panels
      const bgColors = [look.bg, look.accent2, '#1d2230', look.accent, '#273447']
      g.fillStyle = bgColors[idx % bgColors.length]
      g.fillRect(x, y, w, h)
      halftone(g, x, y, w, h, 'rgba(255,255,255,0.12)', 10, 1.7)
      // Graphic foreground shapes
      g.fillStyle = idx % 2 === 0 ? look.accent : look.paper
      g.beginPath()
      g.arc(x + w * 0.55, y + h * 0.54, Math.min(w, h) * 0.28, 0, Math.PI * 2)
      g.fill()
      if (idx === 0) {
        // Yellow narrative caption box
        g.fillStyle = '#f6df7b'
        g.fillRect(x + 10, y + 10, w * 0.72, h * 0.26)
        g.strokeStyle = '#141418'
        g.lineWidth = 2
        g.strokeRect(x + 10, y + 10, w * 0.72, h * 0.26)
        g.fillStyle = '#141418'
        g.font = `700 ${Math.round(width * 0.024)}px "Schibsted Grotesk", sans-serif`
        g.fillText(`${volume.series} #${volume.number}`, x + 18, y + 10 + h * 0.16, w * 0.64)
      }
    }
    g.restore()

    // Crisp black panel border
    g.strokeStyle = '#161519'
    g.lineWidth = Math.max(2, width * 0.0055)
    g.strokeRect(x, y, w, h)
  })

  // Page number footer
  g.fillStyle = 'rgba(24,22,26,0.55)'
  g.textAlign = 'center'
  g.font = `600 ${Math.round(width * 0.026)}px "Schibsted Grotesk", sans-serif`
  g.fillText(String(pageIndex + 1), width * 0.5, height - m * 0.42)

  return { image: c, width, height }
}

/**
 * Creates a PageSource conforming to the shared contract `(id, page) => { image, width, height }`.
 * @param {Volume[]} volumes
 */
export function createMockPageSource(volumes) {
  const byId = new Map(volumes.map((v) => [v.id, v]))
  /** @param {string} id @param {number} page @returns {PagePicture} */
  return (id, page) => {
    const v = byId.get(id) ?? SAMPLE_VOLUMES[0]
    return drawInteriorPage(v, page)
  }
}

/**
 * Draws an original made-up square CD cover for mixed-media shelf views.
 * @param {{ id: string, title: string, artist: string, accent: string, bg: string }} disc
 * @param {number} [size]
 */
export function drawDiscCover(disc, size = 384) {
  const { c, g } = makeCanvas(size, size)
  g.fillStyle = disc.bg
  g.fillRect(0, 0, size, size)
  g.fillStyle = disc.accent
  g.beginPath()
  g.arc(size * 0.5, size * 0.48, size * 0.3, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = disc.bg
  g.beginPath()
  g.arc(size * 0.5, size * 0.48, size * 0.1, 0, Math.PI * 2)
  g.fill()
  g.fillStyle = '#f5eee2'
  g.textAlign = 'center'
  g.font = `700 ${Math.round(size * 0.072)}px "Schibsted Grotesk", sans-serif`
  g.fillText(disc.title, size * 0.5, size * 0.87, size * 0.86)
  g.fillStyle = 'rgba(245,238,226,0.68)'
  g.font = `600 ${Math.round(size * 0.044)}px "Atkinson Hyperlegible", sans-serif`
  g.fillText(disc.artist, size * 0.5, size * 0.94, size * 0.86)
  return c
}
