// What the picture frames at each moment: a whole view, one case, or a case that leaves room for a page's words.
import { restIn } from '../../src/layouts.js'
import { framing, NEEDS } from './engine/framing.js'

/** The two cases that are also top-level tabs. */
export const PAGES = /** @type {const} */ (['support', 'download'])
/** All cases whose open lid holds HTML words inside the projected inner lid face. */
export const LID_PAGES = /** @type {const} */ (['support', 'download', 'thanks'])
/** @typedef {typeof PAGES[number]} Page */
export const isPage = (/** @type {string | undefined} */ id) => PAGES.some((p) => p === id)
export const isLidPage = (/** @type {string | undefined} */ id) => LID_PAGES.some((p) => p === id)

/**
 * An open case in a tall window, as the app leaves it, in heights of the window: how wide and how high it is, and
 * how far above the middle. In a window narrower than half its height it is as small as if that were its height.
 */
const STANDING = { wide: 0.417, high: 0.881, up: 0.028 }
const TOP = 55 // pixels the tabs take
const BOTTOM = 62 // and the buttons
/** With words on its lid: the case stays whole and real inside the window, never stretching past its edges. */
const ON_LID = { across: 0.94, top: 52, bottom: 12 }
/** In a wide window the open case lies, its lid is the left half, and it comes near enough to fill the picture. */
const LYING = { wide: 0.9, needs: 0.97 }
const FILLS = { across: 0.86, high: 1.6, down: 0.02 }

/**
 * Safe inner flat face of the open lid in case-local centimetres (blender/case.py):
 * outer open lid is x in [-19.8, -7.1], y in [-6.2, +6.2] with 0.5 cm outer corner radius, 0.12 cm walls and
 * booklet tabs at |y| = 5.82 cm. Staying inside this rectangle keeps every letter clear of the rounded rim and spine.
 */
export const INNER_LID = { x0: -19.48, x1: -7.35, y0: -5.65, y1: 5.65, z0: -0.505, z1: 0 }

/**
 * Where an open case stands in a tall window. For a page case, it stays in view at its real proportions with the
 * entire lid inside the screen, so words scroll strictly inside the lid's inner edges just as on a PC.
 * @param {number} w @param {number} h @param {boolean} page @param {number} [_read] @returns {import('./engine/framing.js').Moved} */
export function standing(w, h, page, _read = 0) {
  void _read
  const own = Math.min(h, 2 * w)
  if (!page) {
    const near = Math.min(1, (h - TOP - BOTTOM) / (STANDING.high * own))
    const middle = (TOP + h - BOTTOM) / 2
    return { x: 0, y: 1 - (2 * middle) / h - 2 * STANDING.up * (own / h) * near, z: near }
  }
  const available = Math.max(180, h - ON_LID.top - ON_LID.bottom)
  // Keep both left and right rounded edges inside the screen, and cap the lid so part of the disc stays above it.
  const maxWidth = Math.min(ON_LID.across * w, (available * 0.72) * (STANDING.wide / (STANDING.high / 2)))
  const z = maxWidth / (STANDING.wide * own)
  const lid = (STANDING.high * own * z) / 2
  // When the whole open case fits below the tabs, centre it calmly; on shorter phones anchor the lid above the bottom margin.
  const end = Math.min(h - ON_LID.bottom, ON_LID.top + 2 * lid + Math.max(0, (available - 2 * lid) / 2))
  const middle = end - lid
  return { x: 0, y: 1 - (2 * middle) / h - 2 * STANDING.up * (own / h) * z, z }
}

/** How near an open case comes in a wide window. @param {number} w @param {number} h @returns {import('./engine/framing.js').Moved} */
const lying = (w, h) => ({ x: 0, y: -FILLS.down, z: Math.min(FILLS.across * w, FILLS.high * h) / (LYING.wide * Math.min(h, w / LYING.needs)) })

/** Projects the safe inner rectangle of the open lid to screen CSS pixels (intersecting front rim and inner floor). @param {any} stage @param {any} chosen */
function innerLidRect(stage, chosen) {
  const projectPlane = (/** @type {number} */ z) => {
    const pts = [
      [INNER_LID.x0, INNER_LID.y0, z], [INNER_LID.x1, INNER_LID.y0, z],
      [INNER_LID.x1, INNER_LID.y1, z], [INNER_LID.x0, INNER_LID.y1, z]
    ].map((at) => stage.planeOf(chosen, { at, right: [1, 0, 0], up: [0, 1, 0] })?.from)
    if (pts.some((p) => !p || p.z <= 0)) return null
    const xs = pts.map((p) => p.x / p.z)
    const ys = pts.map((p) => p.y / p.z)
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
  }
  const back = projectPlane(INNER_LID.z0)
  const front = projectPlane(INNER_LID.z1)
  if (!back || !front) return null
  const left = Math.max(0, Math.ceil(Math.max(back.left, front.left)))
  const top = Math.max(0, Math.ceil(Math.max(back.top, front.top)))
  const right = Math.min(innerWidth, Math.floor(Math.min(back.right, front.right)))
  const bottom = Math.min(innerHeight, Math.floor(Math.min(back.bottom, front.bottom)))
  return right > left + 20 && bottom > top + 20 ? { left, top, width: right - left, height: bottom - top } : null
}

/** @param {any} cds */
export function frameFor(cds) {
  const { state } = cds
  let lastLid = ''
  framing.needs = () => {
    if (state.chosen || cds.serpent.here()) return null
    const mix = cds.mixAt(Math.round(state.goal))
    return Object.entries(mix).reduce((sum, [view, part]) => sum + /** @type {number} */ (part) * NEEDS[view], 0)
  }
  framing.moved = () => {
    const c = state.chosen
    const page = isLidPage(c?.album.id)
    const tall = restIn(innerWidth / innerHeight).tall
    if (!c) return { x: 0, y: 0, z: 1 }
    const { y, z } = tall ? standing(innerWidth, innerHeight, page) : lying(innerWidth, innerHeight)
    return { x: 0, y: y * c.open, z: 1 + (z - 1) * c.open }
  }
  framing.after = (cases) => {
    const c = state.chosen
    if (!c || !isLidPage(c.album.id) || c.open < 0.9) return
    const placed = cases.find((/** @type {any} */ p) => p.album === c.album.id)
    if (!placed) return
    const rect = innerLidRect(cds.stage, placed)
    if (!rect) return
    const key = `${rect.left},${rect.top},${rect.width},${rect.height}`
    if (key === lastLid) return
    lastLid = key
    const root = document.documentElement.style
    root.setProperty('--lid-left', `${rect.left}px`)
    root.setProperty('--lid-top', `${rect.top}px`)
    root.setProperty('--lid-width', `${rect.width}px`)
    root.setProperty('--lid-height', `${rect.height}px`)
  }
}
