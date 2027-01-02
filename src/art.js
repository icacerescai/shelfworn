// What a cover does not bring is made from it: the disc's print and the worn paper of the spine.
// Everything is drawn in memory and sent to the graphics card. Those seen as the app opens are kept: src/kept.js.
import { drawing } from './frame.js'
import { FACES, listFont } from './lettering.js'
import { spineInks } from './inks.js'
import { DOUBLE_SPINE, SIDE_SPINE, SPINE_TALL } from './case-display.js'
import { broken, foldsOf, listLayout, LONGEST, numbersOn, PRINT, ROLL, TITLE } from './tracklist.js'

/** @typedef {{ id: string, title: string, artist: string, year: number | null, tracks: number, discs?: number, discTracks?: number[], hasCover: boolean, hasDiscArt?: boolean, was?: string }} Album `was`: its id until its songs were read, where that is another; `discs`: how many CDs its one case holds, when more than one; `discTracks`: the tracks of each */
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

/** What chance decides about one album's lettering, always the same. @param {string} id */
function chances(id) {
  const random = seeded(id)
  // The face is the fifth it says, since the first disc was printed: another would reprint every disc.
  for (let i = 0; i < 4; i++) random()
  return {
    faces: FACES[Math.floor(random() * FACES.length)]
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
  const { c, g } = canvas(LOOKED_AT, LOOKED_AT)
  g.drawImage(cover, 0, 0, LOOKED_AT, LOOKED_AT)
  const { left, top, right, bottom } = drawing(g.getImageData(0, 0, LOOKED_AT, LOOKED_AT))
  c.width = c.height = 0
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

/** What of a cover is seen in a square: all of its height or of its width, from its middle, and never stretched. @param {number} width @param {number} height */
export const squareOf = (width, height) => {
  const side = Math.min(width, height)
  return { x: (width - side) / 2, y: (height - side) / 2, side }
}

/**
 * What the colour of a record is taken from, for its spine and for its sheet: the part of the cover that is seen on the spine, and
 * nothing of what is left out. @param {CanvasImageSource & { width: number, height: number }} cover
 */
export function coloursOf(cover) {
  const { x, y, side } = squareOf(cover.width, cover.height)
  const { g } = canvas(48, 48)
  g.imageSmoothingQuality = 'high'
  g.drawImage(cover, x, y, side, side, 0, 0, 48, 48)
  return g.getImageData(0, 0, 48, 48).data
}

/** In widths of the side of a case of one disc: the letters in one line, the smallest that a line may be before each name has its own, and those. */
const SPINE = { line: 0.62, full: 0.76, least: 0.43, two: 0.9, twoOnTwo: 1.1, small: 0.33, ends: 0.3, between: 0.42 }
/**
 * The spine's strip of paper, upright: the cover, small and whole across, and down the rest the title and the artist, always in that
 * order, as on the sheet inside. The paper and the inks are of the colours of the cover. It is worn at its ends and at its torn
 * border, which is transparent, and never where the words are.
 * @param {CanvasImageSource & { width: number, height: number }} cover @param {Album} album
 */
export function spineLabel(cover, album, asked = 128) {
  const w = Math.min(asked, Math.floor(LONGEST / SPINE_TALL))
  const k = w / 128 // the same wear at any size
  const h = Math.round(w * SPINE_TALL)
  const full = album.discs === 2 ? Math.round(w * DOUBLE_SPINE) : w // the lettering is as large on both
  const { x, y, side: seen } = squareOf(cover.width, cover.height)
  const { paper, title, artist } = spineInks(coloursOf(cover))
  const { c, g } = canvas(full, h)
  g.fillStyle = css(paper)
  g.fillRect(0, 0, full, h)
  // A record with no cover has no picture either: one made up would only be its name again.
  const art = album.hasCover ? full : 0
  if (art) {
    g.imageSmoothingQuality = 'high'
    g.drawImage(cover, x, y, seen, seen, 0, 0, art, art)
  }

  // The lettering runs down the spine, as on a disc made for shelves read with the head tilted right.
  const names = [{ text: album.title, weight: 750, ink: title }, { text: album.artist, weight: 600, ink: artist }]
  const wide = (/** @type {string} */ text, /** @type {number} */ weight, /** @type {number} */ px) => {
    g.font = listFont(weight).replace('{s}', String(px))
    return g.measureText(text).width
  }
  const side = w * SIDE_SPINE
  const from = art + side * SPINE.ends
  const room = h - from - side * SPINE.ends
  const between = side * SPINE.between
  const long = names.map(({ text, weight }) => wide(text, weight, 100) / 100)
  g.save()
  g.translate(full / 2, 0)
  g.rotate(Math.PI / 2)
  g.textBaseline = 'alphabetic'
  // Japanese, Chinese and Korean have fine strokes and nothing that hangs: there is room for them larger.
  const largest = names.every(({ text }) => FULL.test(text)) ? SPINE.full : SPINE.line
  const line = Math.min(side * largest, (room - between) / (long[0] + long[1]))
  if (line >= side * SPINE.least) {
    let x = from
    for (const { text, weight, ink } of names) {
      const own = wide(text, weight, line)
      g.fillStyle = css(ink)
      g.fillText(text, x, line * 0.35)
      x += own + between
    }
  } else {
    // One over the other, each as large as its length lets it be: what a long one leaves, the short one takes.
    const both = side * (full > w ? SPINE.twoOnTwo : SPINE.two)
    const most = long.map((l) => Math.max(side * SPINE.small, Math.min(both * 0.58, room / l)))
    const over = Math.max(0, most[0] + most[1] - both)
    const spare = most.map((px) => Math.max(0, px - both / 2))
    const px = most.map((v, i) => v - (over && over * spare[i] / (spare[0] + spare[1])))
    // The capitals of the first and what hangs from the second are as far from each edge.
    const top = -(px[0] * 0.95 + px[1] * 0.97) / 2
    names.forEach(({ text, weight, ink }, i) => {
      const says = fitted(text, (s) => wide(s, weight, px[i]) <= room)
      wide(says, weight, px[i])
      g.fillStyle = css(ink)
      g.fillText(says, from, top + px[0] * 0.73 + (i ? px[0] * 0.22 + px[1] * 0.75 : 0))
    })
  }
  g.restore()

  // Wear is the paper's own: a rubbed end, and a border that is torn.
  const random = seeded(`${album.id} spine`)
  const img = g.getImageData(0, 0, full, h)
  const px8 = img.data
  const cloud = cloudRows(random)
  const us = Array.from({ length: full }, (_, x) => x / k)
  const [rubbed, ragged] = [cloud(us.map((u) => u / 11 + 3)), cloud(us.map((u) => u / 4))]
  for (let y = 0; y < h; y++) {
    const v = y / k
    const end = Math.min(v, (h - 1) / k - v)
    const [rubs, tears] = [rubbed(v / 30 + 11), ragged(v / 5)]
    for (let x = 0; x < full; x++) {
      const i = (y * full + x) * 4
      const edge = Math.min(us[x], (full - 1) / k - us[x])
      // The strip that is folded takes its colour from just inside the edge: there it is not rubbed.
      const fade = 0.5 * Math.max(0, 1 - end / (1.5 + 9 * rubs[x] ** 2), 1 - edge / 1.4)
      if (fade) for (let n = 0; n < 3; n++) px8[i + n] = px8[i + n] * (1 - fade) + RUBBED[n] * fade
      px8[i + 3] = 255 * Math.max(0, Math.min(1, (end - 1.5 - 3 * tears[x]) / 1.5, (edge - 0.5 * tears[x] + 0.6) / 1.2))
    }
  }
  g.putImageData(img, 0, 0)
  return c
}
/** With none but characters that fill their whole square. */
const FULL = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\s\p{P}ー]+$/u
/** What is under the ink of a spine. */
const RUBBED = [196, 190, 178]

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

/** How heavy the letters of the list are: a song, its number, which is smaller, the one that plays, and the title. */
const WEIGHT = { song: 500, number: 600, plays: 800, title: 750 }
/** Against the letters' size: the numbers and the lengths of the songs, and what is free between a title and its length. */
const FIGURES = 0.82
const APART = 0.7

/**
 * What is printed on the sheet inside the lid: the title, the artist and the songs. Not a picture but three masks, for their colours
 * are the shader's: the ink in red, the same songs in heavier letters in green, for the one that plays, and in blue which of the ink is numbers.
 * @param {Album} album @param {string[]} titles @param {number} [w] @param {number[]} [quiet] the ones that cannot sound: paler, and struck out
 * @param {number[]} [discs] how many tracks each CD of a double case has: each goes under its name, and its tracks are numbered from 1 @param {boolean} [touch] spread for a finger
 * @param {string[]} [times] how long each song is, as it is read; empty where nobody knows
 * @returns {{ list: OffscreenCanvas, lengths: number[], layout: import('./tracklist.js').Layout, folds: import('./tracklist.js').Folds, told: { x: number, y: number } | null }} how far each line reaches, and `told`: from the corner of its line, in centimetres, the middle of the mark that takes its number's place
 */
export function trackList(album, titles, w = 1408, quiet = [], discs = [titles.length], touch = false, times = []) {
  const numbers = numbersOn(titles.length, discs)
  // One strip at a time.
  const { c, g } = canvas(1, 1)
  // Measured always as large, so that a finer one breaks at the same words.
  let cm = 1408 / PRINT.width
  const fontAt = (/** @type {number} */ cmHigh, /** @type {number} */ weight) => (g.font = listFont(weight).replace('{s}', (cmHigh * cm).toFixed(1)))
  const wide = (/** @type {string} */ t) => g.measureText(t).width
  /** Between a song's left and its title: never less than two figures, for the bars are as wide. @param {number} size */
  const marginOf = (size) => {
    if (titles.length < 2) return 0
    fontAt(size * FIGURES, WEIGHT.number)
    return wide('0'.repeat(Math.max(2, String(Math.max(...numbers)).length))) + size * 0.5 * cm
  }
  /** How long the songs are, in smaller letters and with every figure as wide as the widest, so that they stand one under the other. @param {number} size */
  const timesOf = (size) => {
    fontAt(size * FIGURES, WEIGHT.number)
    const figure = Math.max(...Array.from('0123456789', wide))
    const each = (/** @type {string} */ sign) => (sign === ':' ? wide(sign) : figure)
    return { each, widths: titles.map((_, i) => Array.from(times[i] ?? '').reduce((all, sign) => all + each(sign), 0)) }
  }
  // Nothing is cut: what is longer than its line goes on in the next. A song is measured as heavy as it gets, so that it breaks at the same words when it plays.
  const { size } = listLayout([], discs, touch)
  const across = (PRINT.width - ROLL.left - ROLL.right) * cm
  // The titles end before the lengths begin, in every song: they are a column. With none known it takes no room.
  const column = Math.max(0, ...timesOf(size).widths)
  const room = across - marginOf(size) - (column && column + size * APART * cm)
  fontAt(size, WEIGHT.plays)
  const songs = titles.map((title) => broken(title, wide, room))
  fontAt(size, WEIGHT.song)
  const artist = broken(album.artist, wide, across)
  fontAt(size * TITLE, WEIGHT.title)
  const title = broken(album.title, wide, across)
  const plan = listLayout(songs.map((lines) => lines.length), discs, touch, { title: title.length, artist: artist.length })
  const { rows, heads, first, more } = plan
  const folds = foldsOf(plan.high, w, touch)
  cm = folds.width / PRINT.width
  const margin = marginOf(size)
  const { each, widths } = timesOf(size)
  const layout = { ...plan, times: widths.map((width) => width / cm) }
  Object.assign(c, { width: folds.width, height: folds.height })
  Object.assign(g, { textBaseline: 'middle', textAlign: 'left' })
  /** @type {number[]} */
  const lengths = []
  /** @param {string[]} lines @param {number} x @param {number} y where the middle of the first is @param {number} step */
  const write = (lines, x, y, step) => lines.forEach((text, n) => g.fillText(text, x * cm, (y + n * step) * cm))
  const song = (/** @type {number} */ i, /** @type {number} */ weight) => {
    const x = rows[i].x + margin / cm
    fontAt(size, weight)
    g.fillStyle = quiet.includes(i) ? '#b00' : '#f00'
    write(songs[i], x, rows[i].y + first / 2, more)
    if (quiet.includes(i)) songs[i].forEach((text, n) => g.fillRect(x * cm, (rows[i].y + first / 2 + n * more - size * 0.02) * cm, wide(text), Math.max(1.5, size * cm * 0.05)))
    if (weight === WEIGHT.plays) lengths[i] = x - rows[i].x + Math.max(...songs[i].map(wide)) / cm
  }
  const { c: all, g: whole } = canvas(folds.width * folds.n, folds.height)
  for (let fold = 0; fold < folds.n; fold++) {
    const [from, to] = [fold * folds.tall - folds.pad, (fold + 1) * folds.tall + folds.pad]
    const isIn = (/** @type {import('./tracklist.js').Row} */ r) => folds.n === 1 || (r.y < to && r.y + r.height > from)
    /** @param {() => void} draw */
    const strip = (draw) => {
      g.fillStyle = '#000'
      g.fillRect(0, 0, c.width, c.height)
      g.save()
      g.translate(0, -from * cm)
      draw()
      g.restore()
      return g.getImageData(0, 0, c.width, c.height)
    }
    const heavy = strip(() => rows.forEach((row, i) => void (isIn(row) && song(i, WEIGHT.plays)))).data
    const strips = strip(() => {
      g.fillStyle = '#f00'
      fontAt(size * TITLE, WEIGHT.title)
      if (isIn(layout.title)) write(title, layout.title.x, layout.title.y + (more * TITLE) / 2, more * TITLE)
      fontAt(size, WEIGHT.song)
      if (isIn(layout.artist)) write(artist, layout.artist.x, layout.artist.y + more / 2, more)
      rows.forEach((row, i) => {
        if (!isIn(row)) return
        song(i, WEIGHT.song)
        fontAt(size * FIGURES, WEIGHT.number)
        g.fillStyle = quiet.includes(i) ? '#b0b' : '#f0f'
        let x = (row.x + row.width) * cm - widths[i]
        for (const sign of times[i] ?? '') {
          g.fillText(sign, x + (each(sign) - wide(sign)) / 2, (row.y + first / 2) * cm)
          x += each(sign)
        }
        if (!margin) return
        g.fillStyle = '#f0f'
        write([String(numbers[i] ?? i + 1)], row.x, row.y + first / 2, 0)
      })
      // The name of each CD over its songs, in the ink of the numbers.
      g.fillStyle = '#f0f'
      fontAt(size, WEIGHT.plays)
      heads.forEach((head, d) => void (isIn(head) && write([`CD ${d + 1}`], head.x, head.y + head.height * 0.55, 0)))
    })
    const d = strips.data
    for (let i = 0; i < d.length; i += 4) {
      // Letters have no green. A symbol brings colours of its own, and its ink is the strongest of them.
      if (d[i + 1]) [d[i], d[i + 2]] = [Math.max(d[i], d[i + 1], d[i + 2]), 0]
      d[i + 1] = Math.max(heavy[i], heavy[i + 1], heavy[i + 2])
    }
    whole.putImageData(strips, fold * folds.width, 0)
  }
  return { list: all, lengths, layout, folds, told: margin ? { x: size * 0.36, y: first / 2 } : null }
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
