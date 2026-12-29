// The colours of the sheet inside the lid: dark paper with a touch of the disc's colour, and inks of that same hue. How light each
// ink is is not picked but worked out against the paper, so that a list reads on every record. Pure: node --test checks it.

/** @typedef {[number, number, number]} Rgb */
/** @typedef {{ paper: Rgb, ink: Rgb, on: Rgb, soft: Rgb }} Inks `ink`: the songs and the artist; `on`: the title, and the song that plays; `soft`: the numbers */

/** What each ink has against the paper where the light falls on it most, to 1: more than the 7 and the 4.5 that are asked for, since on a screen the edges of a fine stroke lose some. */
const AGAINST = { ink: 8.7, on: 12.2, soft: 6.3 }
/** How much lighter than its own colour the paper is there: the shader of the paper has it too. */
export const LIT = 1.35
const PAPER = 0.235

const toLinear = (/** @type {number} */ v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toFile = (/** @type {number} */ v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)

/** Oklab, whose lightness and hue are as the eye takes them. @param {number[]} rgb from 0 to 255 @returns {Rgb} */
function toLab(rgb) {
  const [r, g, b] = rgb.map(toLinear)
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
/** The way back, as light and not yet as a colour of a file: one the screen has not is outside of 0 to 1. @param {number} light @param {number} chroma @param {number} hue @returns {Rgb} */
function fromLab(light, chroma, hue) {
  const [a, b] = [chroma * Math.cos(hue), chroma * Math.sin(hue)]
  const [l, m, s] = [light + 0.3963377774 * a + 0.2158037573 * b, light - 0.1055613458 * a - 0.0638541728 * b, light - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3)
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s]
}
/** Of that lightness and hue, as much colour as the screen has. @param {number} light @param {number} chroma @param {number} hue @returns {Rgb} */
function shown(light, chroma, hue) {
  for (let c = chroma; ; c -= 0.004) {
    const rgb = fromLab(light, Math.max(0, c), hue)
    if (c <= 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return /** @type {Rgb} */ (rgb.map((v) => Math.min(1, Math.max(0, v))))
  }
}
const lightOf = (/** @type {number[]} */ [r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** Less than this is a grey: what a scan or a JPEG gives to one. */
const GREY = 0.025
const WAYS = 36
/** A mark of colour on a grey record is less than this much of it. */
const LEAST = 0.015
/** @typedef {{ hue: number, chroma: number }} Colour */
/** Another colour of a picture is at least this far round from the one it has most of, and has this much of the weight of that one. */
const APART = 0.9
const BESIDE = 0.06
/**
 * The hues most of a picture's colour is in, and how strong it is there: the first, and another if it has one. None for a grey one.
 * @param {ArrayLike<number>} data RGBA @returns {Colour[]}
 */
export function huesOf(data) {
  const ways = Array.from({ length: WAYS }, () => ({ n: 0, a: 0, b: 0, c: 0 }))
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue
    const [, a, b] = toLab([data[i], data[i + 1], data[i + 2]])
    const c = Math.hypot(a, b)
    if (c < GREY) continue
    const way = ways[Math.floor((Math.atan2(b, a) / (Math.PI * 2) + 1) * WAYS) % WAYS]
    way.n++
    way.a += a * c
    way.b += b * c
    way.c += c
  }
  // With its two neighbours: one colour of a picture is seldom all in one.
  const all = ways.map((_, i) => [-1, 0, 1].map((by) => ways[(i + by + WAYS) % WAYS]).reduce((p, q) => ({ n: p.n + q.n, a: p.a + q.a, b: p.b + q.b, c: p.c + q.c })))
    .filter(({ n }) => n >= (data.length / 4) * LEAST).sort((p, q) => q.c - p.c)
    .map(({ a, b, c }) => ({ hue: Math.atan2(b, a), chroma: Math.hypot(a, b) / c, c }))
  const [first] = all
  const other = first && all.find(({ hue, c }) => Math.abs(Math.atan2(Math.sin(hue - first.hue), Math.cos(hue - first.hue))) > APART && c > first.c * BESIDE)
  return [first, other].flatMap((one) => (one ? [{ hue: one.hue, chroma: one.chroma }] : []))
}
/** The one it has most of. @param {ArrayLike<number>} data RGBA @returns {Colour | null} */
export const hueOf = (data) => huesOf(data)[0] ?? null

/** The least light of a hue with that much against a paper. @param {Rgb} paper as light @param {number} against @param {number} strong @param {number} hue @returns {Rgb} */
function inkOn(paper, against, strong, hue) {
  const lit = lightOf(paper)
  let [lo, hi] = [PAPER, 1]
  for (let n = 0; n < 20; n++) {
    const mid = (lo + hi) / 2
    if ((lightOf(shown(mid, strong, hue)) + 0.05) / (lit + 0.05) < against) lo = mid
    else hi = mid
  }
  return shown(hi, strong, hue)
}
const file = (/** @type {Rgb} */ c) => /** @type {Rgb} */ (c.map(toFile))

/** The paper and the inks for a record of that colour; with none they are greys. @param {Colour | null} colour @returns {Inks} */
export function inksOf(colour) {
  const { hue, chroma } = colour ?? { hue: 0, chroma: 0 }
  const paper = shown(PAPER, Math.min(0.02, chroma * 0.18), hue)
  const lit = /** @type {Rgb} */ (paper.map((v) => v * LIT))
  const ink = (/** @type {number} */ against, /** @type {number} */ strong) => file(inkOn(lit, against, strong, hue))
  return { paper: file(paper), ink: ink(AGAINST.ink, Math.min(0.12, chroma * 0.95)), on: ink(AGAINST.on, Math.min(0.1, chroma * 0.75)), soft: ink(AGAINST.soft, Math.min(0.1, chroma * 0.8)) }
}

/** What the title and the artist have against the paper of a spine: on a shelf they are small, and seen through more plastic than the sheet. */
const ON_SPINE = { title: 12.8, artist: 10.8 }
/**
 * The spine, from the pixels of its cover. It is seen among others, so its dark paper has more of the colour than the sheet has, and
 * is a little lighter for a light cover; the artist is in another colour of the cover, if it has one. A grey cover has greys.
 * @param {ArrayLike<number>} data RGBA @returns {{ paper: Rgb, title: Rgb, artist: Rgb }}
 */
export function spineInks(data) {
  const [main = { hue: 0, chroma: 0 }, other = main] = huesOf(data)
  let light = 0
  for (let i = 0; i < data.length; i += 4) light += toLab([data[i], data[i + 1], data[i + 2]])[0]
  const paper = shown(0.21 + 0.1 * (light / (data.length / 4)), Math.min(0.1, main.chroma * 0.6), main.hue)
  return { paper: file(paper), title: file(inkOn(paper, ON_SPINE.title, Math.min(0.06, main.chroma * 0.5), main.hue)), artist: file(inkOn(paper, ON_SPINE.artist, Math.min(0.13, other.chroma), other.hue)) }
}
