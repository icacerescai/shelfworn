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
 * - B: hairline coverage/intensity in 0..255 (long, varying-length fine hairlines in loose crossing groups)
 * - A: seamless large, very soft low-frequency scuff / wear-order field in 0..255 (invariant across mip levels)
 * Thresholding the smooth A field (biased by case rub zones) against `(1 - wear)` guarantees marks
 * strictly only grow and never move as wear increases, at any screen size or mip level.
 * @param {number} [size]
 * @returns {WearMap}
 */
export function wearMap(size = 1024) {
  const rand = seeded('shelfworn:shared-wear-map-v3')
  const data = new Uint8Array(size * size * 4)

  // Fill neutral normal (128, 128), zero hairline coverage (0), and large very soft scuff clouds in alpha.
  const n1 = periodicNoise(rand, 2)
  const n2 = periodicNoise(rand, 4)
  const n3 = periodicNoise(rand, 9)
  for (let y = 0; y < size; y++) {
    const v = y / size
    for (let x = 0; x < size; x++) {
      const u = x / size
      const raw = n1(u, v) * 0.56 + n2(u, v) * 0.30 + n3(u, v) * 0.14
      // Broad, soft organic cloud field spanning [0, 1] cleanly so wear 0.3 / 0.6 / 1.0 progress evenly.
      const scuff = clamp01((raw - 0.18) / 0.64)
      const i = (y * size + x) * 4
      data[i] = 128
      data[i + 1] = 128
      data[i + 2] = 0
      data[i + 3] = Math.round(scuff * 255)
    }
  }

  // Fine hairlines in loose crossing groups with wide length variation (long sweeping shelf-slide lines,
  // medium handling arcs, and occasional fine companion wisps), leaving clean breathing space between groups.
  const GROUPS = 46
  const scaleK = size / 1024
  for (let g = 0; g < GROUPS; g++) {
    const gx = rand() * size
    const gy = rand() * size
    // Shelf-slide and wiping directions: horizontal/vertical biases plus organic diagonal sweeps that cross loosely.
    let baseAngle
    const pick = rand()
    if (pick < 0.36) baseAngle = (rand() - 0.5) * 0.42
    else if (pick < 0.66) baseAngle = Math.PI / 2 + (rand() - 0.5) * 0.42
    else baseAngle = rand() * Math.PI * 2
    if (rand() < 0.5) baseAngle += Math.PI

    const members = 3 + Math.floor(rand() * 6) // 3..8 fine lines per loose group
    const spread = (0.025 + rand() * 0.085) * size
    for (let m = 0; m < members; m++) {
      const angle = baseAngle + (rand() - 0.5) * 0.24 // loose fan, not rigid parallel stripes
      const cosA = Math.cos(angle)
      const sinA = Math.sin(angle)
      // Wide length variation: long sweeping hairlines (0.24..0.62 of tile) mixed with medium (0.10..0.26) and short wisps (0.035..0.11).
      const tier = rand()
      const len = (tier < 0.34 ? 0.24 + rand() * 0.38 : tier < 0.72 ? 0.10 + rand() * 0.16 : 0.035 + rand() * 0.075) * size
      const acrossOff = (rand() - 0.5) * spread
      const alongOff = (rand() - 0.5) * spread * 0.7
      const mx = gx - sinA * acrossOff + cosA * alongOff
      const my = gy + cosA * acrossOff + sinA * alongOff
      const x0 = mx - cosA * (len * 0.5)
      const y0 = my - sinA * (len * 0.5)
      const x1 = mx + cosA * (len * 0.5)
      const y1 = my + sinA * (len * 0.5)
      // Very gentle natural arc; long hairlines curve softly rather than zig-zagging.
      const bend = (rand() - 0.5) * len * 0.14
      const cx = (x0 + x1) * 0.5 - sinA * bend
      const cy = (y0 + y1) * 0.5 + cosA * bend
      const strength = 0.42 + rand() * 0.58
      const radius = Math.max(0.42, (0.45 + rand() * 0.25) * scaleK)
      const steps = Math.max(10, Math.ceil(len * 1.4))

      for (let s = 0; s <= steps; s++) {
        const t = s / steps
        const mt = 1 - t
        const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1
        const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1
        const tx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx)
        const ty = 2 * mt * (cy - y0) + 2 * t * (y1 - cy)
        const tl = Math.hypot(tx, ty) || 1
        const nx = -ty / tl
        const ny = tx / tl
        const encR = Math.round(128 + nx * 127)
        const encG = Math.round(128 + ny * 127)
        // Long soft tapers at both ends so hairlines feather naturally into the plastic.
        const endFade = smooth(0, 0.22, t) * smooth(0, 0.22, 1 - t)
        const reach = Math.ceil(radius + 0.5)
        const ix0 = Math.floor(px)
        const iy0 = Math.floor(py)

        for (let dy = -reach; dy <= reach; dy++) {
          for (let dx = -reach; dx <= reach; dx++) {
            const dist = Math.hypot(ix0 + dx + 0.5 - px, iy0 + dy + 0.5 - py)
            if (dist >= radius + 0.5) continue
            const across = 1 - smooth(radius * 0.10, radius + 0.5, dist)
            const p = Math.round(255 * strength * across * endFade)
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
  const wp = w ** 0.80
  const px = (x + z * 1.7) / 13.5
  const py = (y + z * 1.3) / 13.5
  const u = seed[2] * px - seed[3] * py + seed[0]
  const v = seed[3] * px + seed[2] * py + seed[1]
  const [, , coverage, noise] = sampleWearMap(map, u, v)
  const outer = smooth(0.53, 0.59, Math.abs(z))
  const onset = smooth(0, 0.04, w)
  // Rub zones: outer edges, lower half (shelf slide), near spine (-5.6..-7.1), and finger-open right edge (+7.1).
  const lower = smooth(1.8, -5.8, y)
  const openSide = smooth(2.6, 6.9, x)
  const spineSide = smooth(-2.8, -6.9, x)
  const perim = smooth(0.42, 0.98, Math.max(Math.abs(x) / 7.1, Math.abs(y) / 6.2))
  const rubZone = Math.min(1, Math.max(perim, lower * 0.72, openSide * 0.85, spineSide * 0.78))
  const order = noise * 0.64 + rubZone * 0.36
  const cut = 1.02 - wp * 1.06
  const hairline = coverage * smooth(cut, cut + 0.32, order) * onset * outer
  const scuff = smooth(1.04 - wp * 0.96, 1.04 - wp * 0.96 + 0.40, order) * wp * (0.28 + 0.72 * rubZone) * outer
  const exOuter = smooth(5.6, 7.06, Math.abs(x))
  const exHinge = smooth(0.95, 0.0, Math.abs(x + 5.6))
  const ex = Math.max(exOuter, exHinge * 0.7)
  const ey = smooth(4.7, 6.16, Math.abs(y))
  const corner = Math.max(exOuter * ey, exHinge * ey * 0.75)
  const rubGate = smooth(0.82 - wp * 0.86, 1.18 - wp * 0.86, noise)
  const cornerRub = corner * (0.42 + 0.58 * rubGate) * wp
  const rimRub = Math.max(ex, ey) * (0.20 + 0.80 * rubGate) * wp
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
  // Per-volume corner variation so each book wears differently at its four corners.
  const cornerBias = [0.58 + rand() * 0.72, 0.62 + rand() * 0.72, 0.55 + rand() * 0.65, 0.58 + rand() * 0.68]
  // Localized hand-touch zones along the outer fore-edge (middle thumb-turn zone) and spine ends (pull points).
  const thumbY = 0.46 + (rand() - 0.5) * 0.22
  const thumbSpan = 0.11 + rand() * 0.09
  const thumbStrength = 0.44 + rand() * 0.22
  const spineTopReach = 0.11 + rand() * 0.08
  const spineBotReach = 0.12 + rand() * 0.09
  const spineEndStrength = 0.42 + rand() * 0.22
  // Sparse shelf-slide scuff patch along the bottom edge (leaving clean gaps elsewhere along top & bottom).
  const slideX = 0.32 + rand() * 0.36
  const slideSpan = 0.07 + rand() * 0.09
  const slideStrength = 0.26 + rand() * 0.20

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
    const wobble = (hingeWobble(0.25, v) - 0.5) * 0.008
    // Localized envelopes along the vertical edges (with zero-wear gaps between corners and middle).
    const thumbEnv = smooth(thumbSpan, thumbSpan * 0.22, Math.abs(v - thumbY))
    const spineEndEnv = Math.max(smooth(spineTopReach, 0.015, topDist), smooth(spineBotReach, 0.015, botDist))

    for (let px = 0; px < width; px++) {
      const u = (px + 0.5) / width
      const spineDist = rtl ? 1 - u : u
      const foreDist = rtl ? u : 1 - u
      const n = edgeNoise(u, v) * 0.65 + fineNoise(u, v) * 0.35
      const grain = smooth(0.22, 0.82, n)

      // 1. Localized edge rub: gathers at the fore-edge thumb zone, spine head/tail ends, and a sparse bottom shelf scuff — never an even halo.
      const foreReach = (0.007 + 0.026 * w) * (0.45 + 0.95 * n)
      const foreRub = thumbEnv > 0 ? (1 - smooth(0, foreReach, foreDist)) * thumbEnv * (0.35 + 0.65 * grain) * w * thumbStrength : 0

      const spineReach = (0.006 + 0.020 * w) * (0.45 + 0.9 * n)
      const spineEdgeRub = spineEndEnv > 0 ? (1 - smooth(0, spineReach, spineDist)) * spineEndEnv * (0.4 + 0.6 * grain) * w * spineEndStrength : 0

      const slideEnv = smooth(slideSpan, slideSpan * 0.22, Math.abs(u - slideX))
      const botReach = (0.005 + 0.017 * w) * (0.4 + 0.95 * n)
      const tbRub = slideEnv > 0 ? (1 - smooth(0, botReach, botDist)) * slideEnv * grain * w * slideStrength : 0

      // 2. Rubbed corners: open fore-edge corners wear most, spine corners slightly less, each biased per volume.
      const aspect = width / height
      const cTL = Math.hypot(foreDist * aspect, topDist)
      const cBL = Math.hypot(foreDist * aspect, botDist)
      const cTR = Math.hypot(spineDist * aspect, topDist)
      const cBR = Math.hypot(spineDist * aspect, botDist)
      const foreCornerR = (0.014 + 0.064 * w) * (0.55 + 0.8 * n)
      const spineCornerR = (0.011 + 0.044 * w) * (0.55 + 0.8 * n)
      const cornerRub = Math.max(
        (1 - smooth(0, foreCornerR * cornerBias[0], cTL)) * 0.76 * Math.min(1.1, 0.65 + 0.45 * cornerBias[0]),
        (1 - smooth(0, foreCornerR * cornerBias[1], cBL)) * 0.78 * Math.min(1.1, 0.65 + 0.45 * cornerBias[1]),
        (1 - smooth(0, spineCornerR * cornerBias[2], cTR)) * 0.58 * Math.min(1.1, 0.65 + 0.45 * cornerBias[2]),
        (1 - smooth(0, spineCornerR * cornerBias[3], cBR)) * 0.58 * Math.min(1.1, 0.65 + 0.45 * cornerBias[3])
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
