// How large a volume is on the shelf. Every view was solved for a CD's case, 12.4 cm tall: at its real size a comic, twice
// as tall, is cut off in some and goes through its neighbours in others. On the shelf each kind is a little smaller than it
// is, always the same in a view, keeping its true thickness proportion. In the Shelf view a thin volume without a spine name
// turns a little toward the viewer so its cover is recognisable and easy to tap instead of being drawn thicker.
import { share } from '../layouts.js'

/** @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics */

/** Half a case's height: where the things of a shelf stand. */
const FOOT = 6.2
/** How tall a comic, 26 cm, is in each view, in centimetres; `stands`: whether it stands on its edge, or is held by its middle. @type {Record<string, { tall: number, stands: number }>} */
const TALLEST = {
  skewed: { tall: 14.6, stands: 0 }, wave: { tall: 14.6, stands: 0 }, shelf: { tall: 15.2, stands: 1 }, crate: { tall: 15.4, stands: 1 }, floor: { tall: 13, stands: 0 }
}
/** From how far under the middle of a case's place to how far over it the tallest volume reaches in a view, in centimetres. @param {string} view @returns {[number, number]} */
export function tallestIn(view) {
  const { tall, stands } = TALLEST[view]
  const up = (tall / 2 - FOOT) * stands
  return [up - tall / 2, up + tall / 2]
}
/** A manga is not as much smaller than a comic as it really is, or its cover would not be seen. */
const SMALLER = 0.88
/** Maximum turn toward the viewer in the Shelf view (radians) for thin volumes whose spines carry no name. */
const MAX_SHELF_TURN = (22 * Math.PI) / 180

/**
 * How far a volume turns its front cover toward the viewer in the Shelf view (radians, >= 0):
 * thin volumes without a spine name angle up to 22° so their cover is recognisable and easy to tap;
 * thicker bound volumes stand square with their spines straight out.
 * @param {Pick<VolumeMetrics, 'thickness'>} m
 */
export function shelfTurn(m) {
  const t = Math.min(1, Math.max(0, (0.58 - m.thickness) / 0.26))
  return t * t * (3 - 2 * t) * MAX_SHELF_TURN
}

/**
 * What a volume's own centimetres are multiplied by, how far up its middle goes, and any Shelf view turn (radians).
 * Scale is uniform `[k, k, k]` so thickness always matches the real page count on the shelf, in the hand and open.
 * @param {VolumeMetrics} m @param {import('../layouts.js').Mix} mix
 * @returns {{ scale: [number, number, number], up: number, turn: number }}
 */
export function standing(m, mix) {
  const tall = share(mix, (v) => TALLEST[v.id]?.tall ?? 14) * (m.height < 20 ? SMALLER : 1)
  const k = tall / m.height
  const turn = (m.spineSide * shelfTurn(m) * share(mix, (v) => (v.spines ? 1 : 0))) || 0
  return { scale: [k, k, k], up: (tall / 2 - FOOT) * share(mix, (v) => TALLEST[v.id]?.stands ?? 0), turn }
}

/** True physical thickness in centimetres (kept for callers expecting the shelf spine thickness). @param {VolumeMetrics} m */
export const thickInRow = (m) => m.thickness

/**
 * Smoothly settles a volume's displayed thickness (cm) toward its real target thickness without a jump
 * when a previously unknown page count arrives. Returns true while still settling.
 * @param {{ thickness: number }} shown @param {number} target @param {number} dt @param {boolean} [still]
 */
export function stepThickness(shown, target, dt, still = false) {
  if (still || Math.abs(shown.thickness - target) < 0.001) {
    const changed = shown.thickness !== target
    shown.thickness = target
    return changed
  }
  const step = Math.min(0.05, Math.max(0, dt))
  shown.thickness += (target - shown.thickness) * (1 - Math.exp(-8 * step))
  if (Math.abs(shown.thickness - target) < 0.001) shown.thickness = target
  return shown.thickness !== target
}
