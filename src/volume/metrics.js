// Physical measurements, seeded wear chances, and pure helpers for manga volumes and comics.
// Units are centimetres: x right, y up, z towards the viewer (matching src/stage.js and blender/case.py).
// Pure: no WebGL here, so node --test can check it.
import { seeded } from '../art.js'

/** `manga`: a small volume; `comic`: a thin stapled one; `book`: a bound one as large as a comic. @typedef {'manga' | 'comic' | 'book'} Kind */
/** `stapled`: folded sheets held by two wire staples; `glued`: square perfect-bound spine. @typedef {'stapled' | 'glued'} Binding */

/**
 * Shared contract across library, reader, and 3D volume.
 * `pages`: total page count (may be 0 / omitted when not known yet); `rtl`: right-to-left reading order (spine on the right); `at`: current page index from 0.
 * Optional `left` says that of a whole jacket the front is the left half, and not the side the volume opens to; `hard`, that its cover is of boards; `kind`, how it is sized and finished; `shape`, its cover's height by its width, how wide it is.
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
 *   shape?: number,
 *   left?: boolean,
 *   hard?: boolean
 * }} Volume
 */

/**
 * @typedef {{
 *   kind: Kind,
 *   binding: Binding,
 *   pages: number,
 *   spineName: boolean,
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
export const MANGA_BASE = /** @type {const} */ ({ width: 11.5, height: 17.5, nominalPages: 200, nominalThickness: 1.2 })

/** Standard American floppy comic base footprint (cm). */
export const COMIC_BASE = /** @type {const} */ ({ width: 17.0, height: 26.0, nominalPages: 24, nominalThickness: 0.135 })

/** From this page count onward a volume has a square glued spine; fewer pages are folded and stapled. */
export const GLUED_PAGES = 60

/** A book that is text has no leaves of its own to count: it is bound and at least this thick, as a novel is. */
export const TEXT_BOOK_PAGES = 240

/** The leaves it is made with. @param {{ kind?: Kind, rtl?: boolean | null, pages?: number | null, mode?: string }} volume */
const bulkOf = (volume) => (volume.mode === 'text' ? Math.max(TEXT_BOOK_PAGES, effectivePages(volume)) : effectivePages(volume))

/** Minimum glued spine thickness (cm) wide enough to carry legible spine lettering (~5 mm). */
export const SPINE_NAME_MIN = 0.5

/** Usual page count used while a volume's real page count is not known yet. */
export const USUAL_PAGES = /** @type {const} */ ({ manga: 192, comic: 24, book: 192 })

/** Physical sheet (2 pages) and two-cover thickness in centimetres. */
export const PAPER = /** @type {const} */ ({
  manga: { sheet: 0.0115, covers: 0.05 }, // ~0.115 mm uncoated manga paper per sheet + 0.5 mm two covers
  coated: { sheet: 0.0075, covers: 0.045 } // ~0.075 mm coated comic paper per sheet + 0.45 mm two covers
})

/** How much thicker the two covers are when they are of boards, in centimetres. */
export const BOARDS = 0.2

/** How much narrower or wider than usual a volume is, at most, for the shape of its cover. */
const [NARROW, WIDE] = [0.8, 1.25]

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

/** Whether the volume already carries a real positive page count. @param {{ pages?: number | null }} volume */
export const hasPageCount = (volume) => typeof volume.pages === 'number' && Number.isFinite(volume.pages) && volume.pages > 0

/**
 * Page count to size a volume by: its real page count when known, or a usual one for its kind while unknown.
 * @param {{ kind?: Kind, rtl?: boolean | null, pages?: number | null }} volume
 */
export function effectivePages(volume) {
  if (hasPageCount(volume)) return Math.max(1, Math.round(/** @type {number} */ (volume.pages)))
  if (volume.kind) return USUAL_PAGES[volume.kind]
  return volume.rtl ? USUAL_PAGES.manga : USUAL_PAGES.comic
}

/**
 * Infers whether a volume is a manga tankōbon or a comic when `kind` is not set.
 * @param {{ kind?: Kind, rtl?: boolean | null, pages?: number | null }} volume
 * @returns {Kind}
 */
export function kindOf(volume) {
  if (volume.kind) return volume.kind
  if (volume.rtl) return 'manga'
  return effectivePages(volume) >= GLUED_PAGES ? 'manga' : 'comic'
}

/**
 * Binding style from page count: stapled fold for thin leaflets (< 60 pages), square glued spine from 60 pages onward. Boards are never stapled.
 * @param {{ kind?: Kind, rtl?: boolean | null, pages?: number | null, mode?: string, hard?: boolean }} volume
 * @returns {Binding}
 */
export function bindingOf(volume) {
  return volume.hard || bulkOf(volume) >= GLUED_PAGES ? 'glued' : 'stapled'
}

/**
 * Computes physical thickness in centimetres from the volume's paper stock and real leaf count (2 pages per sheet) plus two covers.
 * - Manga (uncoated ~0.115 mm/sheet + 0.5 mm covers): 4p -> 0.073 cm, 24p -> 0.188 cm, 60p -> 0.395 cm, 200p -> 1.200 cm, 450p -> 2.638 cm.
 * - Comic/Book (coated ~0.075 mm/sheet + 0.45 mm covers): 4p -> 0.060 cm, 24p -> 0.135 cm, 60p -> 0.270 cm, 200p -> 0.795 cm, 450p -> 1.733 cm.
 * @param {{ kind?: Kind, rtl?: boolean | null, pages?: number | null, mode?: string, hard?: boolean }} volume
 * @returns {number}
 */
export function thicknessOf(volume) {
  const kind = kindOf(volume)
  const sheets = Math.max(1, Math.ceil(bulkOf(volume) / 2))
  const stock = kind === 'manga' ? PAPER.manga : PAPER.coated
  return Number(clamp(stock.covers + (volume.hard ? BOARDS : 0) + sheets * stock.sheet, 0.05, 6.0).toFixed(4))
}

/** Whether a volume's spine is wide enough for a readable name on it. @param {Pick<VolumeMetrics, 'binding' | 'thickness'>} m */
export const hasSpineName = (m) => m.binding === 'glued' && m.thickness >= SPINE_NAME_MIN

/** Half-depth of the recessed inner paper block in centimetres, always strictly inside the two covers at every thickness. @param {Pick<VolumeMetrics, 'binding' | 'thickness'>} m */
export function pageHalfDepthOf(m) {
  const coverPad = Math.min(m.binding === 'glued' ? 0.036 : 0.022, m.thickness * 0.24)
  return Math.max(0.006, m.thickness / 2 - coverPad)
}

/**
 * Full physical dimensions and articulation geometry for a volume in centimetres.
 * For LTR (`rtl: false`), spine is on `-x` (left) and the front cover swings open towards `-x` (`openSign = -1`).
 * For RTL (`rtl: true`), spine is on `+x` (right) and the front cover swings open towards `+x` (`openSign = +1`).
 * As wide as its own cover is, within what books are: nothing of it is cut off nor stretched.
 * @param {Pick<Volume, 'id' | 'kind' | 'rtl' | 'pages' | 'shape' | 'hard'>} volume
 * @returns {VolumeMetrics}
 */
export function metricsOf(volume) {
  const kind = kindOf(volume)
  const pages = effectivePages(volume)
  const binding = bindingOf(volume)
  const thickness = thicknessOf(volume)
  const spineName = hasSpineName({ binding, thickness })
  const wear = wearOf(volume.id)
  const spineSide = volume.rtl ? 1 : -1
  const openSign = volume.rtl ? 1 : -1

  const base = kind === 'manga' ? MANGA_BASE : COMIC_BASE
  const { height } = base
  const width = Number((volume.shape ? clamp(height / volume.shape, base.width * NARROW, base.width * WIDE) : base.width).toFixed(3))
  if (binding === 'stapled') {
    return {
      kind,
      binding,
      pages,
      spineName,
      width,
      height,
      thickness,
      spineSide,
      hingeX: spineSide * (width / 2),
      openSign,
      jacketOverhang: 0,
      flapWidth: 0,
      pageInsetX: 0.05,
      pageInsetY: 0.015,
      cornerRadius: 0.06,
      spineRadius: thickness * 0.48,
      curve: wear.curveSign * wear.curveAmount,
      staples: [-height * 0.255, height * 0.255]
    }
  }

  return {
    kind,
    binding,
    pages,
    spineName,
    width,
    height,
    thickness,
    spineSide,
    hingeX: spineSide * (width / 2),
    openSign,
    jacketOverhang: kind === 'manga' ? 0.08 : 0.04,
    flapWidth: kind === 'manga' ? 3.6 : 0,
    pageInsetX: volume.hard ? 0.34 : 0.14, // boards stand out over the pages
    pageInsetY: volume.hard ? 0.28 : 0.02, // cut together with their cover, at the head and at the tail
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
