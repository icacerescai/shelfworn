// Shelfworn wear: what a person uses most ages gently with use, like a real object from a shelf.
// Pure: no DOM, no WebGL, no Three.js. node --test checks both amount() and mark monotonicity.
import { seeded } from './art.js'

/** @typedef {{ seconds?: number, pages?: number }} Use */
/** @typedef {[number, number, number, number]} Seed [offsetX, offsetY, cosAngle, sinAngle] */
/** @typedef {{ data: Uint8Array, width: number, height: number }} WearMap */
/** @typedef {{ data: Uint8ClampedArray, width: number, height: number }} VolumeWearPixels */

/** Half-wear duration in effective hours at natural level (0.5): first trace after a few hours, clearly loved after tens of hours. */
const HALF_HOURS = 24
/** Pages read that match one hour of listening to an album (about half a manga volume or four comic issues). */
const PAGES_PER_HOUR = 120

const clamp01 = (/** @type {number} */ v) => (v <= 0 ? 0 : v >= 1 ? 1 : v)
const smooth = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ x) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/**
 * How worn an album or volume is, from 0 (untouched) to 1 (heavily loved). Pure.
 * Slow and monotonic: a first visible trace appears after a few hours of listening to the same album
 * (or a few hundred pages read), clearly loved after tens of hours, and never sudden.
 * Off or level 0 always returns exact 0.
 * @param {Use | null | undefined} use real use recorded on this device
 * @param {number} [level] 0..1 from the slider (0 none, 0.5 natural, 1 a lot)
 * @returns {number}
 */
export function amount(use, level = 0.5) {
  if (!use || typeof level !== 'number' || !Number.isFinite(level) || level <= 0) return 0
  const l = Math.min(1, level)
  const seconds = typeof use.seconds === 'number' && Number.isFinite(use.seconds) && use.seconds > 0 ? use.seconds : 0
  const pages = typeof use.pages === 'number' && Number.isFinite(use.pages) && use.pages > 0 ? use.pages : 0
  const hours = seconds / 3600 + pages / PAGES_PER_HOUR
  if (hours <= 0) return 0
  const pace = (l / 0.5) ** 1.6
  const scaled = hours * pace
  return scaled / (scaled + HALF_HOURS)
}

/**
 * Deterministic per-album transform for sampling the shared wear texture. Pure.
 * Each album gets its own fixed offset and rotation so its marks are unique and never move as wear grows.
 * @param {string} id
 * @returns {Seed}
 */
export function wearSeed(id) {
  const rand = seeded(`shelfworn:case:${id}`)
  const ox = rand()
  const oy = rand()
  const angle = rand() * Math.PI * 2
  return [ox, oy, Math.cos(angle), Math.sin(angle)]
}

/**
 * Tileable periodic 2D value noise grid of size `period x period`, sampled at [0, 1) x [0, 1).
 * @param {() => number} rand @param {number} period
 */
function periodicNoise(rand, period) {
  const grid = Float32Array.from({ length: period * period }, rand)
  return (/** @type {number} */ u, /** @type {number} */ v) => {
    const fx = (((u % 1) + 1) % 1) * period
    const fy = (((v % 1) + 1) % 1) * period
    const x0 = Math.floor(fx) % period
    const y0 = Math.floor(fy) % period
    const x1 = (x0 + 1) % period
    const y1 = (y0 + 1) % period
    const tx = fx - Math.floor(fx)
    const ty = fy - Math.floor(fy)
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const a = grid[y0 * period + x0]
    const b = grid[y0 * period + x1]
    const c = grid[y1 * period + x0]
    const d = grid[y1 * period + x1]
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy
  }
}

/**
 * Shared seamless tileable wear map for all CD cases (uploaded once to the GPU, never per album).
 * - R, G: hairline lean normal perpendicular to each scratch, encoded in 0..255 (128 = flat)
 * - B: hairline birth priority in 0..255 (0 = none, 254 = earliest born, lower = born at higher wear)
 * - A: seamless multi-octave organic scuff/rubbing field in 0..255
 * Because B stores birth priority and earlier marks are never overwritten by later ones, thresholding B
 * against `(1 - wear)` guarantees marks strictly only grow and never move as wear increases.
 * @param {number} [size]
 * @returns {WearMap}
 */
export function wearMap(size = 512) {
  const rand = seeded('shelfworn:shared-wear-map-v1')
  const data = new Uint8Array(size * size * 4)

  // Fill neutral normal (128, 128), zero hairline priority (0), and seamless multi-octave scuff cloud in alpha.
  const n1 = periodicNoise(rand, 4)
  const n2 = periodicNoise(rand, 9)
  const n3 = periodicNoise(rand, 20)
  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const raw = n1(u, v) * 0.52 + n2(u, v) * 0.31 + n3(u, v) * 0.17
      // Stretch soft noise into [0, 1] for clean organic patches without hard edges.
      const scuff = clamp01((raw - 0.18) / 0.64)
      const i = (y * size + x) * 4
      data[i] = 128
      data[i + 1] = 128
      data[i + 2] = 0
      data[i + 3] = Math.round(scuff * 255)
    }
  }

  // Fine hairlines: drawn with deterministic birth priorities from earliest (high B) to latest (low B).
  // Earlier hairlines are never overwritten by later ones, so marks strictly accumulate in place.
  const COUNT = 780
  for (let k = 0; k < COUNT; k++) {
    // Spread birth thresholds gently across wear 0.02..0.96 so early hairlines show after a few hours.
    const birth = 0.02 + 0.94 * ((k + rand() * 0.5) / COUNT)
    const priority = Math.max(4, Math.min(254, Math.round((1 - birth) * 252) + 2))

    // Shelf-slide bias: most hairlines run gently along horizontal or vertical slide axes, rest arbitrary.
    let angle
    const pick = rand()
    if (pick < 0.36) angle = (rand() - 0.5) * 0.68 // horizontal shelf-slide
    else if (pick < 0.66) angle = Math.PI / 2 + (rand() - 0.5) * 0.68 // vertical handling/slide
    else angle = rand() * Math.PI * 2
    if (rand() < 0.5) angle += Math.PI

    const len = (0.018 + rand() ** 2.2 * 0.125) * size
    const x0 = rand() * size
    const y0 = rand() * size
    const bend = (rand() - 0.5) * len * 0.24
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)
    const x1 = x0 + cosA * len
    const y1 = y0 + sinA * len
    const cx = (x0 + x1) * 0.5 - sinA * bend
    const cy = (y0 + y1) * 0.5 + cosA * bend
    const radius = 0.58 + rand() * 0.38
    const steps = Math.max(6, Math.ceil(len * 1.8))

    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      const mt = 1 - t
      const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1
      const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1
      // Local tangent along the quadratic curve -> perpendicular normal for anisotropic specular glint.
      const tx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx)
      const ty = 2 * mt * (cy - y0) + 2 * t * (y1 - cy)
      const tl = Math.hypot(tx, ty) || 1
      const nx = -ty / tl
      const ny = tx / tl
      const encR = Math.round(128 + nx * 127)
      const encG = Math.round(128 + ny * 127)
      // Taper softly at both ends so strokes never look cut off.
      const endFade = smooth(0, 0.14, t) * smooth(0, 0.14, 1 - t)
      const reach = Math.ceil(radius + 0.5)
      const ix0 = Math.floor(px)
      const iy0 = Math.floor(py)

      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const dist = Math.hypot(ix0 + dx + 0.5 - px, iy0 + dy + 0.5 - py)
          if (dist >= radius + 0.5) continue
          const across = 1 - smooth(radius * 0.25, radius + 0.5, dist)
          const p = Math.round(priority * across * endFade)
          if (p <= 0) continue
          const wx = (((ix0 + dx) % size) + size) % size
          const wy = (((iy0 + dy) % size) + size) % size
          const idx = (wy * size + wx) * 4
          if (p > data[idx + 2]) {
            data[idx] = encR
            data[idx + 1] = encG
            data[idx + 2] = p
          }
        }
      }
    }
  }

  return { data, width: size, height: size }
}

/**
 * Sample a wear map with bilinear filtering and wrapping at normalized `(u, v)`. Pure.
 * @param {WearMap} map @param {number} u @param {number} v
 * @returns {[number, number, number, number]} RGBA in 0..1
 */
function sampleWearMap(map, u, v) {
  const { data, width, height } = map
  const fx = (((u % 1) + 1) % 1) * width - 0.5
  const fy = (((v % 1) + 1) % 1) * height - 0.5
  const x0 = ((Math.floor(fx) % width) + width) % width
  const y0 = ((Math.floor(fy) % height) + height) % height
  const x1 = (x0 + 1) % width
  const y1 = (y0 + 1) % height
  const tx = fx - Math.floor(fx)
  const ty = fy - Math.floor(fy)
  /** @type {[number, number, number, number]} */
  const out = [0, 0, 0, 0]
  const i00 = (y0 * width + x0) * 4
  const i10 = (y0 * width + x1) * 4
  const i01 = (y1 * width + x0) * 4
  const i11 = (y1 * width + x1) * 4
  for (let c = 0; c < 4; c++) {
    const top = data[i00 + c] + (data[i10 + c] - data[i00 + c]) * tx
    const bot = data[i01 + c] + (data[i11 + c] - data[i01 + c]) * tx
    out[c] = (top + (bot - top) * ty) / 255
  }
  return out
}

/**
 * Evaluates the CD case's plastic wear masks at a local case point `(x, y, z)` in centimetres, matching the GPU shader.
 * Pure: lets unit tests verify that marks strictly only grow and never move across wear 0..1.
 * @param {WearMap} map @param {Seed} seed @param {number} x @param {number} y @param {number} z @param {number} wear
 */
export function caseMarksAt(map, seed, x, y, z, wear) {
  const w = clamp01(wear)
  if (w <= 0) return { hairline: 0, scuff: 0, cornerRub: 0, rimRub: 0 }
  const px = (x + z * 1.7) / 11.5
  const py = (y + z * 1.3) / 11.5
  const u = seed[2] * px - seed[3] * py + seed[0]
  const v = seed[3] * px + seed[2] * py + seed[1]
  const [, , prio, noise] = sampleWearMap(map, u, v)
  const onset = smooth(0, 0.03, w)
  const cut = 1 - w * 0.96
  const hairline = prio >= 0.015 ? smooth(cut, cut + 0.14, prio) * onset : 0
  const ex = smooth(5.6, 7.08, Math.abs(x))
  const ey = smooth(4.8, 6.18, Math.abs(y))
  const perim = smooth(0.30, 0.98, Math.max(Math.abs(x) / 7.1, Math.abs(y) / 6.2))
  const scuff = smooth(1 - w * 0.88, 1 - w * 0.88 + 0.34, noise) * w * (0.40 + 0.60 * perim)
  const rubNoise = smooth(0.85 - w * 0.78, 1.15 - w * 0.78, noise)
  const cornerRub = ex * ey * (0.45 + 0.55 * rubNoise) * w
  const rimRub = Math.max(ex, ey) * (0.28 + 0.72 * rubNoise) * w
  return { hairline, scuff, cornerRub, rimRub }
}

/**
 * Generates a wear mark texture for a comic or manga cover, ready to be applied onto a volume later
 * (intentionally not wired into `src/volume/` in this branch).
 *
 * Texture layout & integration notes for `src/volume/materials.js`:
 * - Format: RGBA8 `{ data: Uint8ClampedArray, width, height }`, top-down (`y = 0` is the top edge of the cover,
 *   `y = height - 1` is the bottom edge), matching `frontOf()` and `dressOf()` canvas orientation.
 * - Upload with `new DataTexture(data, width, height)` (with `colorSpace = SRGBColorSpace`, `flipY = true` if matching
 *   standard `CanvasTexture` UVs where `vUv.y = 1` is top, or `flipY = false` if UVs are top-down).
 * - Semantics: RGB holds the mark colour (pale warm uncoated paper fibre for rubbed corners, pale edges and crease ridges;
 *   soft crease shadow beside reading folds) and A holds coverage in `0..255` (exact `0` everywhere at `wear = 0`, and `0`
 *   across the middle so the cover art and title remain readable).
 * - Apply in `createCoverMaterial`'s fragment shader after sampling `uMap`:
 *     `vec4 mark = texture2D(uWearMap, vUv);`
 *     `ink = mix(ink, mark.rgb, mark.a);`
 * - Monotonicity: seeded by `id`; as `wear` increases from `0` to `1`, marks only grow in place and never move.
 *
 * @param {string} id stable volume identifier
 * @param {number} wear 0..1 wear amount (e.g. from `amount({ pages }, level)`)
 * @param {{ width?: number, height?: number, rtl?: boolean }} [options] `rtl`: true for right-to-left manga (spine on the right edge)
 * @returns {VolumeWearPixels}
 */
export function volumeWear(id, wear, { width = 256, height = 384, rtl = false } = {}) {
  const w = Number.isFinite(wear) ? clamp01(wear) : 0
  const data = new Uint8ClampedArray(width * height * 4)
  if (w <= 0) return { data, width, height }

  const rand = seeded(`shelfworn:volume:${id}`)
  const edgeNoise = periodicNoise(rand, 8)
  const fineNoise = periodicNoise(rand, 22)
  const hingePos = 0.042 + rand() * 0.022
  const hingeWobble = periodicNoise(rand, 6)
  // Corner bias per corner so the 4 corners wear organically rather than identically.
  const cornerBias = [0.8 + rand() * 0.4, 0.8 + rand() * 0.4, 0.8 + rand() * 0.4, 0.8 + rand() * 0.4]

  // Fixed spine stress creases radiating gently inward from the spine edge, each with its own birth threshold.
  const CREASES = 14
  /** @type {{ y: number, len: number, slope: number, width: number, birth: number }[]} */
  const creases = []
  for (let i = 0; i < CREASES; i++) {
    creases.push({
      y: 0.06 + rand() * 0.88,
      len: 0.022 + rand() * 0.055,
      slope: (rand() - 0.5) * 0.16,
      width: 0.0028 + rand() * 0.0026,
      birth: 0.08 + 0.86 * ((i + rand() * 0.4) / CREASES)
    })
  }

  // Pale warm uncoated paper fibre & subtle crease fold shadow (sRGB bytes).
  const PAPER = [232, 224, 208]
  const SHADOW = [64, 58, 50]

  for (let py = 0; py < height; py++) {
    const v = (py + 0.5) / height
    const topDist = v
    const botDist = 1 - v
    const vEdgeDist = Math.min(topDist, botDist)
    const wobble = (hingeWobble(0.25, v) - 0.5) * 0.008

    for (let px = 0; px < width; px++) {
      const u = (px + 0.5) / width
      const spineDist = rtl ? 1 - u : u
      const foreDist = rtl ? u : 1 - u
      const n = edgeNoise(u, v) * 0.65 + fineNoise(u, v) * 0.35

      // 1. Pale edges: strongest along the open fore-edge and top/bottom edges, broken up by paper grain.
      const foreReach = (0.008 + 0.032 * w) * (0.55 + 0.9 * n)
      const tbReach = (0.006 + 0.024 * w) * (0.55 + 0.9 * n)
      const foreRub = (1 - smooth(0, foreReach, foreDist)) * w * 0.52
      const tbRub = (1 - smooth(0, tbReach, vEdgeDist)) * w * 0.44
      const spineEdgeRub = (1 - smooth(0, (0.005 + 0.018 * w) * (0.5 + n), spineDist)) * w * 0.38

      // 2. Rubbed corners: open fore-edge corners wear most, spine corners slightly less.
      const aspect = width / height
      const cTL = Math.hypot(foreDist * aspect, topDist)
      const cBL = Math.hypot(foreDist * aspect, botDist)
      const cTR = Math.hypot(spineDist * aspect, topDist)
      const cBR = Math.hypot(spineDist * aspect, botDist)
      const foreCornerR = (0.016 + 0.072 * w) * (0.65 + 0.7 * n)
      const spineCornerR = (0.012 + 0.048 * w) * (0.65 + 0.7 * n)
      const cornerRub = Math.max(
        (1 - smooth(0, foreCornerR * cornerBias[0], cTL)) * 0.78,
        (1 - smooth(0, foreCornerR * cornerBias[1], cBL)) * 0.78,
        (1 - smooth(0, spineCornerR * cornerBias[2], cTR)) * 0.56,
        (1 - smooth(0, spineCornerR * cornerBias[3], cBR)) * 0.56
      ) * w

      // 3. Spine creases: one reading hinge line parallel to the spine + short horizontal stress ticks.
      let creaseLight = 0
      let creaseDark = 0
      const hingeVis = smooth(0.16, 0.55, w) * (0.45 + 0.55 * n)
      if (hingeVis > 0) {
        const hd = spineDist - (hingePos + wobble)
        const endFade = smooth(0.02, 0.1, v) * smooth(0.02, 0.1, 1 - v)
        creaseLight = Math.max(creaseLight, (1 - smooth(0, 0.0045, Math.abs(hd))) * hingeVis * endFade * 0.44)
        creaseDark = Math.max(creaseDark, (1 - smooth(0, 0.0055, Math.abs(hd - 0.004))) * hingeVis * endFade * 0.24)
      }
      if (spineDist < 0.095) {
        for (const c of creases) {
          const vis = smooth(c.birth, c.birth + 0.18, w)
          if (vis <= 0 || spineDist > c.len) continue
          const along = 1 - smooth(c.len * 0.35, c.len, spineDist)
          const cy = c.y + spineDist * c.slope
          const dy = v - cy
          const ridge = (1 - smooth(0, c.width, Math.abs(dy))) * along * vis
          const shade = (1 - smooth(0, c.width * 1.3, Math.abs(dy - c.width * 0.9))) * along * vis
          creaseLight = Math.max(creaseLight, ridge * 0.58)
          creaseDark = Math.max(creaseDark, shade * 0.26)
        }
      }

      const paleAlpha = clamp01(Math.max(foreRub, tbRub, spineEdgeRub, cornerRub, creaseLight))
      const totalAlpha = clamp01(Math.max(paleAlpha, creaseDark))
      if (totalAlpha <= 0.002) continue

      // Blend paper pale tone with shadow fold tone proportionally, keeping alpha strictly monotonic with wear.
      const shadowShare = creaseDark / (paleAlpha + creaseDark + 1e-6)
      const idx = (py * width + px) * 4
      data[idx] = Math.round(PAPER[0] * (1 - shadowShare) + SHADOW[0] * shadowShare)
      data[idx + 1] = Math.round(PAPER[1] * (1 - shadowShare) + SHADOW[1] * shadowShare)
      data[idx + 2] = Math.round(PAPER[2] * (1 - shadowShare) + SHADOW[2] * shadowShare)
      data[idx + 3] = Math.round(totalAlpha * 255)
    }
  }

  return { data, width, height }
}

/**
 * Runtime wear state for the shelf: combines recorded use + slider level with debug overrides for captures.
 * Pure JS state holder so main.js integration stays tiny and easy to join with the menu/use branch.
 * @param {{ level?: number, override?: number | null }} [initial]
 */
export function createWear({ level: initialLevel = 0, override: initialOverride = null } = {}) {
  let level = clamp01(initialLevel)
  /** @type {number | null} */
  let override = initialOverride === null ? null : clamp01(initialOverride)
  /** @type {Map<string, number>} */
  const forced = new Map()
  /** @type {Map<string, Use>} */
  const uses = new Map()
  /** @type {Map<string, Seed>} */
  const seeds = new Map()

  /** Effective wear 0..1 for one album or volume id. @param {string} id */
  function of(id) {
    const manual = forced.get(id)
    if (manual !== undefined) return manual
    if (override !== null) return override
    return amount(uses.get(id), level)
  }

  /** Cached deterministic seed for an id. @param {string} id */
  function seed(id) {
    let s = seeds.get(id)
    if (!s) {
      s = wearSeed(id)
      seeds.set(id, s)
    }
    return s
  }

  /** Whether any album can currently render with wear > 0. */
  function active() {
    if (override !== null && override > 0) return true
    for (const v of forced.values()) if (v > 0) return true
    if (level <= 0) return false
    for (const u of uses.values()) if (amount(u, level) > 0) return true
    return false
  }

  return {
    of,
    seed,
    active,
    /** Set or clear a global wear override (0..1, or null to follow recorded use). @param {number | null} value */
    set(value) {
      override = value === null || value === undefined ? null : Number.isFinite(value) ? clamp01(value) : null
      return override
    },
    /** Set or clear a per-album wear override (0..1, or null to clear). @param {string} id @param {number | null} value */
    setFor(id, value) {
      if (value === null || value === undefined || !Number.isFinite(value)) forced.delete(id)
      else forced.set(id, clamp01(value))
      return forced.get(id) ?? null
    },
    /** Get current effective wear for an album id, or the global override if no id is given. @param {string} [id] */
    get(id) {
      return id === undefined ? override : of(id)
    },
    /** Get or set the slider level (0..1). @param {number} [value] */
    level(value) {
      if (value !== undefined && Number.isFinite(value)) level = clamp01(value)
      return level
    },
    /** Record or replace use for an album id. @param {string} id @param {Use | null} value */
    use(id, value) {
      if (!value) uses.delete(id)
      else uses.set(id, value)
      return of(id)
    },
    /** Clear all debug overrides. */
    clear() {
      override = null
      forced.clear()
    }
  }
}
