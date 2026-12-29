// What a cover does not bring is made from it: the disc's print and the worn paper of the spine.
// Everything is drawn in memory and sent to the graphics card. Those seen as the app opens are kept: src/kept.js.
import { drawing } from './frame.js'
import { FACES } from './lettering.js'
import { DOUBLE_SPINE, SPINE_TALL } from './case-display.js'
import { broken, foldsOf, isLong, listLayout, numbersOn, PRINT, ROLL, rollLayout, rollLines, rollSize } from './tracklist.js'

/** @typedef {{ id: string, title: string, artist: string, year: number | null, tracks: number, discs?: number, discTracks?: number[], hasCover: boolean, hasDiscArt?: boolean }} Album `discs`: how many CDs its one case holds, when more than one; `discTracks`: the tracks of each */
/** @typedef {[number, number, number]} Rgb */

/** Repeatable noise for one album, so its scuffs are always the same. @param {string} text */
export function seeded(text) {
  let h = 0x811c9dc5
  for (const c of text) h = Math.imul(h ^ (c.codePointAt(0) ?? 0), 0x01000193) >>> 0
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const luma = (/** @type {Rgb} */ c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255
const css = (/** @type {Rgb} */ c, a = 1) => `rgba(${c.map(Math.round).join(',')},${a})`
/** @type {(a: Rgb, b: Rgb, t: number) => Rgb} */
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const linear = (/** @type {number} */ v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const lightness = (/** @type {Rgb} */ c) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2])
/** How well two tones are told apart, from 1 to 21, as WCAG 2 counts it. */
export const contrast = (/** @type {Rgb} */ a, /** @type {Rgb} */ b) => {
  const [low, high] = [lightness(a), lightness(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}
/** What a spine's ink has against its paper: more than the 4.5 asked for, since the paper is mottled and the ink worn. */
const INKED = 6
/** And what paper has against the far ink, so that a colour can pass on it and still be a colour. */
const PAPER = 11
/** The colour, taken towards black or white until it reads on the paper: it keeps its hue on the way. */
function readable(/** @type {Rgb} */ colour, /** @type {Rgb} */ paper) {
  const end = /** @type {Rgb} */ (contrast(paper, [0, 0, 0]) > contrast(paper, [255, 255, 255]) ? [0, 0, 0] : [255, 255, 255])
  let c = colour
  for (let t = 1; t <= 20 && contrast(c, paper) < INKED; t++) c = mix(colour, end, t / 20)
  return c
}

/**
 * The spine's paper and ink, from the cover's pixels: the paper is the cover's most common tone,
 * faded; the ink is its most vivid colour, darkened or lightened as far as it takes to read on the paper.
 * @param {Uint8ClampedArray} data RGBA
 * @param {boolean} [fresh] just printed, as a book is: that tone as it is, with black or white on it
 * @returns {{ paper: Rgb, ink: Rgb, second: Rgb }}
 */
export function spineColours(data, fresh = false) {
  /** @type {Map<number, [number, number, number, number]>} */
  const bins = new Map()
  for (let i = 0; i < data.length; i += 4) {
    const key = ((data[i] >> 5) << 6) | ((data[i + 1] >> 5) << 3) | (data[i + 2] >> 5)
    const b = bins.get(key) ?? [0, 0, 0, 0]
    b[0] += data[i]
    b[1] += data[i + 1]
    b[2] += data[i + 2]
    b[3]++
    bins.set(key, b)
  }
  const tones = [...bins.values()].map((b) => ({ c: /** @type {Rgb} */ ([b[0] / b[3], b[1] / b[3], b[2] / b[3]]), n: b[3] })).sort((a, b) => b.n - a.n)
  const common = tones[0].c
  const dark = fresh ? contrast(common, [255, 255, 255]) > contrast(common, [0, 0, 0]) : luma(common) < 0.42
  // Old paper is never pure black nor pure white.
  let paper = fresh ? common : dark ? mix(mix(common, [34, 34, 32], 0.6), [60, 58, 54], 0.25) : mix(mix(common, [196, 191, 180], 0.6), [150, 146, 136], 0.15)
  // Middling paper leaves room for black or white only.
  for (let i = 0; i < 20 && !fresh && contrast(paper, dark ? [255, 255, 255] : [0, 0, 0]) < PAPER; i++) paper = mix(paper, dark ? [0, 0, 0] : [255, 255, 255], 0.05)
  const plain = /** @type {Rgb} */ (dark ? [214, 210, 200] : [52, 50, 48])
  const total = data.length / 4
  const vivids = tones
    .filter((x) => x.n > total * 0.004 && Math.max(...x.c) - Math.min(...x.c) > 90)
    .sort((a, b) => (Math.max(...b.c) - Math.min(...b.c)) * Math.log(b.n) - (Math.max(...a.c) - Math.min(...a.c)) * Math.log(a.n))
  // One that already stands apart from the paper keeps most of itself on the way: a yellow on cream would end up brown.
  const vivid = vivids.find((x) => Math.abs(luma(mix(x.c, plain, 0.2)) - luma(paper)) >= 0.3) ?? vivids[0]
  const second = readable(plain, paper)
  return { paper, ink: vivid ? readable(mix(vivid.c, plain, 0.2), paper) : second, second }
}

/** @param {number} w @param {number} h */
function canvas(w, h) {
  const c = new OffscreenCanvas(w, h)
  return { c, g: /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true })) }
}

/** @param {CanvasImageSource} cover */
function coverColours(cover) {
  const { g } = canvas(48, 48)
  g.drawImage(cover, 0, 0, 48, 48)
  return spineColours(g.getImageData(0, 0, 48, 48).data)
}

/** What chance decides about one album's lettering, always the same. @param {string} id */
function chances(id) {
  const random = seeded(id)
  // Read in this order since the first spine was drawn: another order would reprint every spine.
  return {
    random,
    top: random() < 0.62,
    block: 0.15 + random() * 0.1,
    swatch: [random(), random()],
    faces: FACES[Math.floor(random() * FACES.length)],
    artistFirst: random() < 0.7,
    upper: random() < 0.45
  }
}

/** Soft noise between 0 and 1, at any point. @param {() => number} random */
function clouds(random) {
  const coarse = Array.from({ length: 24 * 180 }, random)
  return (/** @type {number} */ u, /** @type {number} */ v) => {
    const i = Math.floor(u)
    const j = Math.floor(v)
    const at = (/** @type {number} */ a, /** @type {number} */ b) => coarse[(b % 180) * 24 + (a % 24)]
    const s = (u - i) ** 2 * (3 - 2 * (u - i))
    const t = (v - j) ** 2 * (3 - 2 * (v - j))
    return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t
  }
}

/**
 * The same noise, for a picture that needs it at every pixel: what a row shares with the one above is not worked out again.
 * @param {() => number} random @returns {(us: number[]) => (v: number) => Float64Array} for where the pixels are across, the noise of the row at `v`
 */
function cloudRows(random) {
  const coarse = Array.from({ length: 24 * 180 }, random)
  return (us) => {
    const across = us.map((u) => {
      const i = Math.floor(u)
      return { a: i % 24, b: (i + 1) % 24, s: (u - i) ** 2 * (3 - 2 * (u - i)) }
    })
    const row = new Float64Array(us.length)
    let [upper, lower] = [new Float64Array(us.length), new Float64Array(us.length)]
    let last = NaN
    const fill = (/** @type {Float64Array} */ to, /** @type {number} */ j) => across.forEach(({ a, b, s }, x) => (to[x] = coarse[(j % 180) * 24 + a] * (1 - s) + coarse[(j % 180) * 24 + b] * s))
    return (v) => {
      const j = Math.floor(v)
      if (j !== last) {
        if (j === last + 1) [upper, lower] = [lower, upper]
        else fill(upper, j)
        fill(lower, j + 1)
        last = j
      }
      const t = (v - j) ** 2 * (3 - 2 * (v - j))
      for (let x = 0; x < row.length; x++) row[x] = upper[x] * (1 - t) + lower[x] * t
      return row
    }
  }
}

/** A cover for an album that has none: its name on a flat tone. @param {Album} album */
export function blankCover(album) {
  const { c, g } = canvas(512, 512)
  const hue = Math.floor(seeded(album.id)() * 360)
  g.fillStyle = `hsl(${hue} 22% 28%)`
  g.fillRect(0, 0, 512, 512)
  g.fillStyle = `hsl(${hue} 30% 82%)`
  g.textAlign = 'center'
  const { faces } = chances(album.id)
  g.font = faces.large.replace('{s}', '44')
  g.fillText(album.title, 256, 120, 440)
  g.font = faces.small.replace('{s}', '30')
  g.fillText(album.artist, 256, 420, 440)
  return c
}

/** The square of a cover that covers the whole disc: the largest in the middle of its drawing. @param {CanvasImageSource & { width: number, height: number }} cover */
function onDisc(cover) {
  const { g } = canvas(LOOKED_AT, LOOKED_AT)
  g.drawImage(cover, 0, 0, LOOKED_AT, LOOKED_AT)
  const { left, top, right, bottom } = drawing(g.getImageData(0, 0, LOOKED_AT, LOOKED_AT))
  const [x0, x1, y0, y1] = [left * cover.width, right * cover.width, top * cover.height, bottom * cover.height]
  const side = Math.min(x1 - x0, y1 - y0)
  return { x: (x0 + x1 - side) / 2, y: (y0 + y1 - side) / 2, side }
}
const LOOKED_AT = 400

// The sizes are against TINY, the finest print of a pressed disc, which on a telephone comes to some 4 pixels and cannot
// be read in any face: on a silver disc, which has nothing else to look at, what says which record it is goes at 2.4 of it,
// and the rest of the small print at 1.7.
const TINY = 0.0118
const NAMED = 2.4
const SMALL = 1.7
/** How far from the middle a silver disc's rim print goes, against the disc's width: far enough in that its letters stay on it. */
const RIM = 0.462

/**
 * The disc's printed side: the cover, cut to a circle by the mesh, plus the line of tiny print every disc carries round
 * its edge. The line is there to be seen and not to be read: the disc is the cover's, and the spine says the names.
 * tools/rim.mjs keeps it as it was in 0.3.2.
 * @param {CanvasImageSource & { width: number, height: number }} cover @param {Album} album @param {number} size
 * @param {{ number: number, tracks: number }} [part] which CD of a double case it is, and how many tracks it has
 */
export function discPrint(cover, album, size, part) {
  const { c, g } = canvas(size, size)
  const { x, y, side } = onDisc(cover)
  g.imageSmoothingQuality = 'high'
  g.drawImage(cover, x, y, side, side, 0, 0, size, size)
  const tracks = part?.tracks ?? album.tracks
  const line = `${album.artist} · ${album.title}${part ? ` · CD ${part.number}` : ''}${album.year ? ` · ${album.year}` : ''} · ${tracks} ${tracks === 1 ? 'track' : 'tracks'} · Compact Disc Digital Audio`.toUpperCase()
  const d = g.getImageData(Math.floor(size * 0.03), Math.floor(size * 0.35), Math.floor(size * 0.05), Math.floor(size * 0.3)).data
  let sum = 0
  for (let i = 0; i < d.length; i += 4) sum += luma([d[i], d[i + 1], d[i + 2]])
  const ink = sum / (d.length / 4) > 0.5 ? 'rgba(20,20,20,.5)' : 'rgba(255,255,255,.5)'
  printAround(g, size, line, size * 0.474, { face: '600 {s}px "Segoe UI", sans-serif', ink, gap: 0.22, drop: 0 })
  return c
}

/**
 * Print round a disc's rim, whole however long the line is, in the middle of its run.
 * @param {OffscreenCanvasRenderingContext2D} g @param {number} size @param {string} line @param {number} r
 * @param {{ face: string, ink: string, from?: number, scale?: number, flip?: boolean, most?: number, gap?: number, drop?: number }} how `face`: the lettering; `ink`: its colour; `from`: where its middle is, in radians; `scale`: the size of the letters, against TINY; `most`: the share of the way round it may take; `gap`: the room between two letters, and `drop`: how far in from the circle they stand, both against their size: by itself the middle of a capital is on the circle, along the top and along the bottom alike
 */
function printAround(g, size, line, r, { face, ink, from = -Math.PI / 2, scale = 1, flip = false, most = 0.94, gap = 0.16, drop = 0.35 }) {
  g.textAlign = 'center'
  const spread = (/** @type {number} */ px) => {
    g.font = face.replace('{s}', String(px))
    return [...line].map((ch) => (g.measureText(ch).width + px * gap) / r)
  }
  const natural = size * TINY * scale
  const turns = spread(natural).reduce((a, b) => a + b, 0)
  const px = natural * Math.min(1, (Math.PI * 2 * most) / turns)
  const steps = spread(px)
  const arc = steps.reduce((a, b) => a + b, 0)
  g.fillStyle = ink
  // `flip`: along the bottom, where upright letters run the other way round.
  const way = flip ? -1 : 1
  let a = from - way * (arc / 2)
  ;[...line].forEach((ch, i) => {
    a += (way * steps[i]) / 2
    g.save()
    g.translate(size / 2 + r * Math.cos(a), size / 2 + r * Math.sin(a))
    g.rotate(a + (flip ? -Math.PI / 2 : Math.PI / 2))
    g.fillText(ch, 0, px * drop)
    g.restore()
    a += (way * steps[i]) / 2
  })
}

/** The booklet's front: the cover, the largest square of it that there is, in the middle. @param {CanvasImageSource & { width: number, height: number }} cover @param {number} size */
export function frontPrint(cover, size) {
  const { c, g } = canvas(size, size)
  const side = Math.min(cover.width, cover.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(cover, (cover.width - side) / 2, (cover.height - side) / 2, side, side, 0, 0, size, size)
  return c
}

/** A cover seen from afar, in pixels, and its spine. */
const GLIMPSE = { cover: 128, spine: 24 }
/** An album as it is worn until its own print is made: the cover as each look shows it, and the spine. @param {CanvasImageSource & { width: number, height: number }} cover @param {Album} album */
export function glimpseOf(cover, album) {
  const { c: disc, g } = canvas(GLIMPSE.cover, GLIMPSE.cover)
  const { x, y, side } = onDisc(cover)
  g.imageSmoothingQuality = 'high'
  g.drawImage(cover, x, y, side, side, 0, 0, GLIMPSE.cover, GLIMPSE.cover)
  return { disc, front: frontPrint(cover, GLIMPSE.cover), spine: spineLabel(cover, album, GLIMPSE.spine) }
}

/**
 * Where a picture of a disc has the disc: a scan has the paper round it, and the paper is the colour of its corners.
 * The square that holds what is not paper, from 0 to 1 of the picture. Pure, so node --test can check it.
 * @param {{ data: ArrayLike<number>, width: number, height: number }} picture @returns {{ x: number, y: number, side: number }}
 */
export function discIn({ data, width, height }) {
  const reach = Math.min(width, height, Math.max(2, Math.round(Math.min(width, height) * 0.03)))
  const at = (/** @type {number} */ x, /** @type {number} */ y) => (y * width + x) * 4
  const margin = Math.min(Math.floor(Math.min(width, height) * 0.01), Math.max(0, Math.min(width, height) - reach))
  const corners = [[margin, margin], [width - reach - margin, margin], [margin, height - reach - margin], [width - reach - margin, height - reach - margin]]
  const paper = [0, 1, 2, 3].map((k) => {
    const samples = corners.map(([cx, cy]) => {
      let sum = 0
      for (let y = cy; y < cy + reach; y++) for (let x = cx; x < cx + reach; x++) sum += data[at(x, y) + k]
      return sum / (reach * reach)
    }).sort((a, b) => a - b)
    return (samples[1] + samples[2]) / 2
  })
  const cols = new Uint32Array(width), rows = new Uint32Array(height)
  let [x0, y0, x1, y1] = [width, height, -1, -1]
  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) {
      const i = at(x, y)
      const off = Math.abs(data[i + 3] - paper[3]) > 40 || Math.max(Math.abs(data[i] - paper[0]), Math.abs(data[i + 1] - paper[1]), Math.abs(data[i + 2] - paper[2])) > 36
      if (!off) continue
      cols[x]++
      rows[y]++
    }
  }
  for (let x = 0; x < width; x++) if (cols[x] >= Math.max(2, height * 0.01)) { x0 = Math.min(x0, x); x1 = x }
  for (let y = 0; y < height; y++) if (rows[y] >= Math.max(2, width * 0.01)) { y0 = Math.min(y0, y); y1 = y }
  const side = Math.max(x1 - x0, y1 - y0) + 1
  // Nothing but paper, or hardly a disc: the whole picture.
  if (x1 < 0 || side < Math.min(width, height) * 0.4 || side > Math.min(width, height)) return { x: (width - Math.min(width, height)) / 2, y: (height - Math.min(width, height)) / 2, side: Math.min(width, height) }
  return { x: Math.max(0, Math.min(width - side, (x0 + x1 + 1 - side) / 2)), y: Math.max(0, Math.min(height - side, (y0 + y1 + 1 - side) / 2)), side: Math.min(side, width, height) }
}

/** The real disc art, cut to the disc: what the mesh turns into the print. @param {CanvasImageSource & { width: number, height: number }} art @param {number} size */
export function discArtPrint(art, size) {
  const { c, g } = canvas(size, size)
  const k = Math.max(art.width, art.height) / Math.min(LOOKED_AT, Math.max(art.width, art.height))
  const seen = canvas(Math.max(1, Math.round(art.width / k)), Math.max(1, Math.round(art.height / k)))
  seen.g.drawImage(art, 0, 0, art.width, art.height, 0, 0, seen.c.width, seen.c.height)
  const part = discIn(seen.g.getImageData(0, 0, seen.c.width, seen.c.height))
  g.imageSmoothingQuality = 'high'
  g.drawImage(art, part.x * art.width / seen.c.width, part.y * art.height / seen.c.height, part.side * art.width / seen.c.width, part.side * art.height / seen.c.height, 0, 0, size, size)
  return c
}

/**
 * A disc with no art of its own: plain silver, and only its title printed on it, round the top, and the artist under.
 * Never the cover, which is on the case.
 * @param {Album} album @param {number} size @param {number} [number] which CD of a double case it is
 */
export function silverDisc(album, size, number = 0) {
  const { c, g } = canvas(size, size)
  const half = size / 2
  const base = g.createRadialGradient(half, half, size * 0.1, half, half, half)
  base.addColorStop(0, '#eceef1')
  base.addColorStop(0.7, '#d3d6db')
  base.addColorStop(1, '#bfc3ca')
  g.fillStyle = base
  g.fillRect(0, 0, size, size)
  // The soft wedges of light a brushed silver face holds.
  if (typeof g.createConicGradient === 'function') {
    const sheen = g.createConicGradient(0.5, half, half)
    for (let i = 0; i <= 8; i++) sheen.addColorStop(i / 8, i % 2 ? 'rgba(255,255,255,.16)' : 'rgba(110,116,128,.12)')
    g.fillStyle = sheen
    g.fillRect(0, 0, size, size)
  }
  const { faces } = chances(album.id)
  const how = { face: faces.small, ink: 'rgba(28,30,34,.88)' }
  printAround(g, size, album.title.toUpperCase(), size * 0.375, { ...how, face: faces.large, scale: 3.4, most: 0.55 })
  printAround(g, size, `${album.artist}${number ? ` · CD ${number}` : ''}`.toUpperCase(), size * 0.375, { ...how, scale: NAMED, from: Math.PI / 2, flip: true, most: 0.55 })
  printAround(g, size, 'COMPACT DISC DIGITAL AUDIO', size * RIM, { ...how, scale: SMALL, from: 0 })
  return c
}

/**
 * The spine's strip of paper, upright: a swatch of the cover, the artist and the title down its
 * length, then the years. Fibres, faded ink, scuffed edges, creases and the odd stain; the torn
 * border is transparent.
 * @param {CanvasImageSource & { width: number, height: number }} cover @param {Album} album
 */
export function spineLabel(cover, album, w = 128) {
  const k = w / 128 // the same wear at any size
  const h = Math.round(w * SPINE_TALL)
  const full = album.discs === 2 ? Math.round(w * DOUBLE_SPINE) : w // the lettering is as large on both
  const { random, top, block: share, swatch: [acrossCover, downCover], faces: { small: face }, artistFirst, upper } = chances(album.id)
  const { paper, ink, second } = coverColours(cover)
  const { c, g } = canvas(full, h)
  g.fillStyle = css(paper)
  g.fillRect(0, 0, full, h)

  const block = Math.round(h * share)
  const swatch = () => {
    const sh = Math.min(cover.height, (cover.width * block) / full)
    const sw = (sh * full) / block
    g.save()
    g.globalAlpha = 0.9
    g.drawImage(cover, acrossCover * (cover.width - sw), downCover * (cover.height - sh), sw, sh, 0, top ? 0 : h - block, full, block)
    g.restore()
  }
  swatch()

  // The lettering runs down the spine, as on a disc made for shelves read with the head tilted right.
  g.save()
  g.translate(full / 2, 0)
  g.rotate(Math.PI / 2)
  g.textBaseline = 'middle'
  const from = (top ? block : 0) + h * 0.035
  const room = h - block - h * 0.07
  const words = artistFirst ? [album.artist, album.title] : [album.title, album.artist]
  const text = words.map((t) => (upper ? t.toUpperCase() : t))
  let px = w * 0.56
  const width = () => text.reduce((sum, t, i) => ((g.font = face.replace('{s}', String(px * (i ? 0.84 : 1)))), sum + g.measureText(t).width), px * 0.6)
  while (width() > room && px > w * 0.2) px *= 0.94
  if (width() > room) {
    const available = Math.max(0, room - px * 0.6)
    const widths = text.map((t, i) => { g.font = face.replace('{s}', String(px * (i ? 0.84 : 1))); return g.measureText(t).width })
    const first = Math.min(widths[0], Math.max(available / 2, available - widths[1]))
    const budgets = [first, available - first]
    text.forEach((t, i) => {
      g.font = face.replace('{s}', String(px * (i ? 0.84 : 1)))
      text[i] = fitted(t, (s) => g.measureText(s).width <= budgets[i])
    })
  }
  g.beginPath()
  g.rect(from, -w / 2, room, w)
  g.clip()
  const start = from + Math.max(0, room - width()) * (random() < 0.5 ? 0.12 : 0.4)
  let x = start
  text.forEach((t, i) => {
    g.font = face.replace('{s}', String(px * (i ? 0.84 : 1)))
    g.fillStyle = css(i ? second : ink)
    g.fillText(t, x, 0)
    x += g.measureText(t).width + px * 0.6
  })
  g.restore()
  // Where the words are, down the spine and across it: there the paper is calmer and the ink has not flaked.
  const near = (/** @type {number} */ v, /** @type {number} */ low, /** @type {number} */ high, /** @type {number} */ soft) => {
    const t = Math.max(0, Math.min(1, 1 - Math.max(low - v, v - high) / (soft * k)))
    return t * t * (3 - 2 * t)
  }
  const lettered = Float64Array.from({ length: full }, (_, xx) => near(xx, full / 2 - px * 0.6, full / 2 + px * 0.6, 20))

  // Wear, as a change of each pixel: fibres, ink that flaked off, and grey, rubbed edges.
  const img = g.getImageData(0, 0, full, h)
  const px8 = img.data
  const cloud = cloudRows(random)
  const fibre = seeded(`${album.id} fibre`)
  const torn = Array.from({ length: 4 }, () => random() * 20)
  const light = luma(paper) > 0.42
  const worn = /** @type {Rgb} */ (light ? [226, 220, 206] : [138, 130, 117])
  const us = Array.from({ length: full }, (_, x) => x / k)
  const [wide, small, rubbed, broad, ragged] = [(/** @type {number} */ u) => u / 9, (/** @type {number} */ u) => u / 3.2 + 7, (/** @type {number} */ u) => u / 11 + 3, (/** @type {number} */ u) => u / 30 + 2, (/** @type {number} */ u) => torn[0] + u / 4].map((at) => cloud(us.map(at)))
  for (let y = 0; y < h; y++) {
    const v = y / k
    const along = near(y, start, x - px * 0.6, 90)
    const [wides, smalls, rubs, broads, tears] = [wide(v / 9), small(v / 3.2), rubbed(v / 34 + 11), broad(v / 46 + 5), ragged(torn[1] + v / 5)]
    for (let xx = 0; xx < full; xx++) {
      const i = (y * full + xx) * 4
      const fine = fibre() - 0.5
      const u = us[xx]
      const blot = wides[xx] * 0.6 + smalls[xx] * 0.4
      const edge = Math.min(u, (full - 1) / k - u, v * 1.2, ((h - 1) / k - v) * 1.2)
      const rub = Math.max(0, 1 - edge / (2 + 20 * rubs[xx] ** 2))
      const flake = Math.max(0, blot - 0.74) * 2.2
      const calm = 1 - 0.8 * along * lettered[xx]
      const fade = calm * Math.min(0.85, rub * 0.75 + flake)
      const grain = 1 + calm * (fine * 0.16 + (blot - 0.5) * 0.3 + (broads[xx] - 0.5) * 0.6)
      for (let k = 0; k < 3; k++) px8[i + k] = (px8[i + k] * (1 - fade) + worn[k] * fade) * grain
      const tear = 1.2 + 3.4 * tears[xx]
      px8[i + 3] = Math.max(0, Math.min(1, (Math.min(v, (h - 1) / k - v) - tear * 1.6) / 1.5, (Math.min(u, (full - 1) / k - u) - tear * 0.35 + 0.8) / 1.2)) * 255
    }
  }
  g.putImageData(img, 0, 0)
  g.globalCompositeOperation = 'source-atop'
  for (let crease = 0; crease < 13; crease++) {
    g.strokeStyle = `rgba(${light ? '90,84,74' : '190,186,176'},${0.06 + random() * 0.12})`
    g.lineWidth = (0.6 + random()) * k
    const y = random() * h
    const xx = random() < 0.5 ? 0 : full
    g.beginPath()
    g.moveTo(xx, y)
    g.quadraticCurveTo(full / 2, y + (random() * 24 - 12) * k, xx ? full * random() * 0.6 : full * (0.4 + random() * 0.6), y + (random() * 50 - 25) * k)
    g.stroke()
  }
  return c
}

/** A title cut to fit. What closes it, «(… remix)», is what tells two versions apart, so it stays. @param {string} title @param {(text: string) => boolean} fits */
export function fitted(title, fits) {
  if (fits(title)) return title
  const end = title.lastIndexOf(' (')
  const tail = end > 0 && fits(`${title.slice(0, 5)}…${title.slice(end)}`) ? title.slice(end) : ''
  if (!fits(`…${tail}`)) return ''
  const chars = Array.from(title.slice(0, tail ? end : undefined))
  let lo = 0, hi = chars.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (fits(`${chars.slice(0, mid).join('').trimEnd()}…${tail}`)) lo = mid
    else hi = mid - 1
  }
  return `${chars.slice(0, lo).join('').trimEnd()}…${tail}`
}

/**
 * The track list, as ink on the inside of the lid, in the spine's own lettering. Not a picture but
 * three masks: the ink as new in red, the ink that is left in green, the numbers in blue.
 * @param {CanvasImageSource} cover @param {Album} album @param {string[]} titles @param {number} [w] @param {number[]} [quiet] the ones that cannot sound: paler, and struck out
 * @param {number[]} [discs] how many tracks each CD of a double case has: each goes under its name, and its tracks are numbered from 1 @param {boolean} [touch] spread for a finger
 * @returns {{ list: OffscreenCanvas, lengths: number[], vivid: Rgb, layout: import('./tracklist.js').Layout, folds: import('./tracklist.js').Folds }} how far each line reaches, and the ink of the one that sounds
 */
export function trackList(cover, album, titles, w = 1408, quiet = [], discs = [titles.length], touch = false) {
  const long = isLong(titles.length, discs, touch)
  const numbers = numbersOn(titles.length, discs)
  const { random, faces: { small: face } } = chances(album.id)
  const { c, g } = canvas(1, 1)
  let cm = w / PRINT.width
  const fontAt = (/** @type {number} */ cmHigh) => (g.font = face.replace('{s}', (cmHigh * cm).toFixed(1)))
  const wide = (/** @type {string} */ t) => g.measureText(t).width
  /** Between a song's left and its title. @param {number} size */
  const marginOf = (size) => {
    if (titles.length < 2) return 0
    fontAt(size * 0.8)
    return wide('0'.repeat(String(Math.max(...numbers, 1)).length)) + size * 0.62 * cm
  }
  /** Each title's lines, when they are more than one. @type {string[][] | null} */
  let whole = null
  if (long) {
    const size = rollSize(touch)
    const room = (PRINT.width - ROLL.left - ROLL.right) * cm - marginOf(size)
    fontAt(size)
    whole = titles.map((title) => broken(title, (t) => wide(t) <= room))
  }
  const layout = whole ? rollLayout(whole.map((lines) => lines.length), discs, touch) : listLayout(titles.length, discs, touch)
  const { rows, size, heads } = layout
  const folds = foldsOf(layout.high, w, touch)
  cm = folds.width / PRINT.width
  Object.assign(c, { width: folds.width * folds.n, height: folds.height })
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  g.textBaseline = 'middle'
  const { first, more } = long ? rollLines(size) : { first: rows[0]?.height ?? 0, more: 0 }
  const margin = marginOf(size)
  const lengths = rows.map(() => 0)
  /** @param {number} i a song */
  const write = (i) => {
    const row = rows[i]
    const y = (row.y + first / 2) * cm
    fontAt(size * 0.8)
    g.fillStyle = '#f0f'
    g.textAlign = 'right'
    if (margin) g.fillText(String(numbers[i] ?? i + 1), row.x * cm + margin - size * 0.62 * cm, y)
    g.textAlign = 'left'
    g.fillStyle = quiet.includes(i) ? '#800' : '#f00'
    const room = row.width * cm - margin
    fontAt(size)
    // Narrower letters before losing any. Those of a list that slides have lines enough.
    const squeeze = whole ? 1 : Math.min(1, Math.max(0.8, room / wide(titles[i])))
    const lines = whole?.[i] ?? [fitted(titles[i], (t) => wide(t) * squeeze <= room)]
    lines.forEach((text, n) => {
      g.save()
      g.translate(row.x * cm + margin, y + n * more * cm)
      g.scale(squeeze, 1)
      g.fillText(text, 0, 0)
      if (size < 0.42) {
        // Small letters lose their thin strokes on the way to the screen.
        g.strokeStyle = '#f00'
        g.lineWidth = size * cm * 0.035
        if (!quiet.includes(i)) g.strokeText(text, 0, 0)
      }
      if (quiet.includes(i)) g.fillRect(0, -size * cm * 0.02, wide(text), Math.max(1.5, size * cm * 0.05))
      g.restore()
    })
    lengths[i] = (margin + Math.max(...lines.map(wide)) * squeeze) / cm
  }
  for (let fold = 0; fold < folds.n; fold++) {
    const [from, to] = [fold * folds.tall - folds.pad, (fold + 1) * folds.tall + folds.pad]
    const isIn = (/** @type {import('./tracklist.js').Row} */ r) => folds.n === 1 || (r.y < to && r.y + r.height > from)
    g.save()
    g.beginPath()
    g.rect(fold * folds.width, 0, folds.width, folds.height)
    g.clip()
    g.translate(fold * folds.width, -from * cm)
    rows.forEach((row, i) => void (isIn(row) && write(i)))
    // The name of each CD over its songs, in the ink of the numbers.
    g.fillStyle = '#f0f'
    g.textAlign = 'left'
    fontAt(size * 1.05)
    heads.forEach((head, d) => void (isIn(head) && g.fillText(`CD ${d + 1}`, head.x * cm, (head.y + head.height * 0.55) * cm)))
    g.restore()
  }

  const cloud = clouds(random)
  const wear = size < 0.42 ? 0.5 : 1 // small letters have little to lose
  const img = g.getImageData(0, 0, c.width, c.height)
  const d = img.data
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4
      // Letters have no green yet. A symbol brings colours of its own, and its ink is the strongest of them.
      if (d[i + 1]) [d[i], d[i + 2]] = [Math.max(d[i], d[i + 1], d[i + 2]), 0]
      if (!d[i]) continue
      // By its place in the list: a strip ends as the next one begins.
      const fold = Math.floor(x / folds.width)
      const [u, v] = [((x - fold * folds.width) * 1408) / folds.width, (Math.max(0, y + (fold * folds.tall - folds.pad) * cm) * 1408) / folds.width]
      const blot = cloud(u / 7, v / 7) * 0.5 + cloud(u / 2.6 + 5, v / 2.6) * 0.5
      const flake = Math.max(0, blot - 0.62) * 4.2 * wear
      const thin = 1 - 0.32 * wear * cloud(u / 80 + 3, v / 55 + 9)
      // Worn ink is paler, never gone: a hole in a small letter is more to look at than the letter.
      d[i + 1] = d[i] * Math.max(0.62, thin - flake)
    }
  }
  g.putImageData(img, 0, 0)

  const { ink } = coverColours(cover)
  const colourful = Math.max(...ink) - Math.min(...ink) > 60
  // On black plastic, so light enough to read whatever the cover is.
  let vivid = /** @type {Rgb} */ (colourful ? ink : [255, 226, 178])
  while (luma(vivid) < 0.76) vivid = mix(vivid, [255, 255, 255], 0.08)
  return { list: c, lengths, vivid, layout, folds }
}

/** Fine hairlines for the plastic: direction in red and green, depth in blue. */
export function hairlines(size = 1024) {
  const random = seeded('hairlines')
  const { c, g } = canvas(size, size)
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
    g.quadraticCurveTo(x + (Math.cos(a) * len) / 2 - Math.sin(a) * bend, y + (Math.sin(a) * len) / 2 + Math.cos(a) * bend, x + Math.cos(a) * len, y + Math.sin(a) * len)
    g.stroke()
  }
  for (let k = 0; k < 240; k++) {
    g.fillStyle = `rgba(128,128,255,${random() * 0.8})`
    g.fillRect(random() * size, random() * size, 1 + random(), 1 + random())
  }
  return c
}
