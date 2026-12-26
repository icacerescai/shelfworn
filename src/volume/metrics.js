// Physical measurements, seeded wear chances, and pure helpers for manga volumes and comics.
// Units are centimetres: x right, y up, z towards the viewer (matching src/stage.js and blender/case.py).
// Pure: no WebGL here, so node --test can check it.
import { seeded } from '../art.js'

/** `manga`: a small bound volume; `comic`: a thin stapled one; `book`: a bound one as large as a comic. @typedef {'manga' | 'comic' | 'book'} Kind */

/**
 * Shared contract across library, reader, and 3D volume.
 * `pages`: total page count; `rtl`: right-to-left reading order (spine on the right); `at`: current page index from 0.
 * Optional `kind` says how it is bound; `shape`, its cover's height by its width, how wide it is.
 * @typedef {{
 *   id: string,
 *   series: string,
 *   number: number | null,
 *   title: string,
 *   pages: number,
 *   rtl: boolean,
 *   at: number,
 *   author?: string,
 *   kind?: Kind,
 *   shape?: number
 * }} Volume
 */

/**
 * @typedef {{
 *   kind: Kind,
 *   width: number,
 *   height: number,
 *   thickness: number,
 *   spineSide: -1 | 1,
 *   hingeX: number,
 *   openSign: -1 | 1,
 *   jacketOverhang: number,
 *   flapWidth: number,
 *   pageInsetX: number,
 *   pageInsetY: number,
 *   cornerRadius: number,
 *   spineRadius: number,
 *   curve: number,
 *   staples: number[]
 * }} VolumeMetrics
 */

/**
 * Deterministic wear and tactile personality for one volume, always identical for the same `id`.
 * @typedef {{
 *   yellowing: number,
 *   edgeWear: number,
 *   spineRub: number,
 *   sheen: number,
 *   curveSign: -1 | 1,
 *   curveAmount: number,
 *   scuffSeed: number,
 *   bandColor: number,
 *   hasObi: boolean,
 *   shelfJitter: [number, number, number]
 * }} VolumeWear
 */

/** Reference CD jewel case size in centimetres (blender/case.py). */
export const CD_SIZE = /** @type {const} */ ({ width: 14.2, height: 12.4, thickness: 1.25 })

/** Standard Japanese tankōbon manga base footprint (cm). */
export const MANGA_BASE = /** @type {const} */ ({ width: 11.5, height: 17.5, nominalPages: 192, nominalThickness: 1.7 })

/** Standard American floppy comic base footprint (cm). */
export const COMIC_BASE = /** @type {const} */ ({ width: 17.0, height: 26.0, minThickness: 0.3, maxThickness: 0.5 })

/** How much narrower or wider than usual a volume is, at most, for the shape of its cover. */
const [NARROW, WIDE] = [0.8, 1.25]

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/**
 * Infers whether a volume is a manga tankōbon or a thin stapled comic when `kind` is not set.
 * @param {Pick<Volume, 'kind' | 'rtl' | 'pages'>} volume
 * @returns {Kind}
 */
export function kindOf(volume) {
  if (volume.kind) return volume.kind
  if (volume.rtl) return 'manga'
  return volume.pages >= 88 ? 'manga' : 'comic'
}

/**
 * Computes physical thickness in centimetres from the volume's kind and page count.
 * - Manga: 192 pages -> 1.70 cm; scales smoothly with leaf count (0.008125 cm per page + 0.14 cm cover/jacket).
 * - Comic: 24 pages -> 0.30 cm, 48 pages -> 0.42 cm, 64 pages -> 0.50 cm (3 to 5 mm for typical issues).
 * @param {Pick<Volume, 'kind' | 'rtl' | 'pages'>} volume
 * @returns {number}
 */
export function thicknessOf(volume) {
  const kind = kindOf(volume)
  const pages = Math.max(8, Number.isFinite(volume.pages) ? volume.pages : kind === 'manga' ? 192 : 32)
  if (kind === 'comic') {
    // 24pp -> 0.30cm, 32pp -> 0.34cm, 48pp -> 0.42cm, 64pp -> 0.50cm
    return Number(clamp(0.18 + pages * 0.005, 0.26, 0.62).toFixed(4))
  }
  // 192pp -> 1.70cm, 128pp -> 1.18cm, 320pp -> 2.74cm
  return Number(clamp(0.14 + pages * 0.008125, 0.85, 3.6).toFixed(4))
}

/**
 * Full physical dimensions and articulation geometry for a volume in centimetres.
 * For LTR (`rtl: false`), spine is on `-x` (left) and the front cover swings open towards `-x` (`openSign = -1`).
 * For RTL (`rtl: true`), spine is on `+x` (right) and the front cover swings open towards `+x` (`openSign = +1`).
 * As wide as its own cover is, within what books are: nothing of it is cut off nor stretched.
 * @param {Pick<Volume, 'id' | 'kind' | 'rtl' | 'pages' | 'shape'>} volume
 * @returns {VolumeMetrics}
 */
export function metricsOf(volume) {
  const kind = kindOf(volume)
  const thickness = thicknessOf(volume)
  const wear = wearOf(volume.id)
  const spineSide = volume.rtl ? 1 : -1
  const openSign = volume.rtl ? 1 : -1

  const base = kind === 'manga' ? MANGA_BASE : COMIC_BASE
  const { height } = base
  const width = Number((volume.shape ? clamp(height / volume.shape, base.width * NARROW, base.width * WIDE) : base.width).toFixed(3))
  if (kind === 'comic') {
    return {
      kind,
      width,
      height,
      thickness,
      spineSide,
      hingeX: spineSide * (width / 2),
      openSign,
      jacketOverhang: 0,
      flapWidth: 0,
      pageInsetX: 0.05,
      pageInsetY: 0.04,
      cornerRadius: 0.06,
      spineRadius: thickness * 0.48,
      curve: wear.curveSign * wear.curveAmount,
      staples: [-height * 0.255, height * 0.255]
    }
  }

  return {
    kind,
    width,
    height,
    thickness,
    spineSide,
    hingeX: spineSide * (width / 2),
    openSign,
    jacketOverhang: 0.08,
    flapWidth: 3.6,
    pageInsetX: 0.14,
    pageInsetY: 0.14,
    cornerRadius: 0.12,
    spineRadius: Math.min(0.24, thickness * 0.2),
    curve: 0,
    staples: []
  }
}

/**
 * Deterministic small wear profile for a volume, seeded from `id` (just like `src/art.js`).
 * Always returns the exact same values for the same `id`.
 * @param {string} id
 * @returns {VolumeWear}
 */
export function wearOf(id) {
  const r = seeded(`volume:${id}`)
  return {
    yellowing: 0.14 + r() * 0.34,
    edgeWear: 0.12 + r() * 0.26,
    spineRub: 0.1 + r() * 0.28,
    sheen: 0.88 + r() * 0.24,
    curveSign: r() < 0.5 ? -1 : 1,
    curveAmount: 0.015 + r() * 0.02,
    scuffSeed: Math.floor(r() * 1e9),
    bandColor: r(),
    hasObi: r() < 0.38,
    shelfJitter: [r(), r(), r()]
  }
}

/**
 * Bounding half-extents `[hx, hy, hz]` of a closed volume in local centimetres.
 * @param {VolumeMetrics} m
 * @returns {[number, number, number]}
 */
export const halfExtentsOf = (m) => [m.width / 2, m.height / 2, m.thickness / 2 + Math.abs(m.curve) * 0.5]
