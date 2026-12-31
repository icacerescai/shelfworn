// How large a volume is on the shelf. Every view was solved for a CD's case, 12.4 cm tall: at its real size a comic, twice
// as tall, is cut off in some and goes through its neighbours in others. There each kind is a little smaller than it is, always
// the same in a view, keeping its true thickness proportion. In the Shelf view each has its real size. A thin volume without a
// spine name turns a little toward the viewer there, so its cover is recognisable and easy to tap instead of being drawn thicker.
import { share } from '../layouts.js'
import { DEEP, FOOT } from '../views/shelf.js'

/** @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics */

/** How tall a comic, 26 cm, is in each view, in centimetres; `stands`: whether it stands on its edge, or is held by its middle. @type {Record<string, { tall: number, stands: number }>} */
const TALLEST = {
  skewed: { tall: 14.6, stands: 0 }, wave: { tall: 14.6, stands: 0 }, shelf: { tall: 26, stands: 1 }, crate: { tall: 15.4, stands: 1 }, floor: { tall: 13, stands: 0 }
}
/** A manga is not as much smaller than a comic as it really is, or its cover would not be seen. */
const SMALLER = 0.88
/** On the shelf each is as tall as it really is beside a case: a volume of a manga, a comic, and a novel, which is made as large as a comic. */
const REALLY = { manga: 17.5, comic: 26, book: 21.5 }
/** Maximum turn toward the viewer in the Shelf view (radians) for thin volumes whose spines carry no name: more than what the eye is aside at the end of a wide window, or there they would be seen edge on. */
const MAX_SHELF_TURN = (33 * Math.PI) / 180
/** What a thin one takes of the shelf, in centimetres: a strip of its cover as wide as a spine is seen, and the next one stands over the rest. */
const STRIP = 1.2

/**
 * How far a volume turns its front cover toward the viewer in the Shelf view (radians, >= 0):
 * thin volumes without a spine name angle up to 33° so their cover is recognisable and easy to tap;
 * thicker bound volumes stand square with their spines straight out.
 * @param {Pick<VolumeMetrics, 'thickness'>} m
 */
export function shelfTurn(m) {
  const t = Math.min(1, Math.max(0, (0.58 - m.thickness) / 0.26))
  return t * t * (3 - 2 * t) * MAX_SHELF_TURN
}

/** What a volume takes of the shelf, and how tall it is there, in centimetres. @param {Pick<VolumeMetrics, 'kind' | 'height' | 'thickness'>} m @returns {{ thick: number, tall: number, strip: number }} `strip`: how much it is one of the thin ones, from 0 to 1 */
export function onShelf(m) {
  const tall = REALLY[m.kind]
  const [thick, strip] = [m.thickness * (tall / m.height), shelfTurn(m) / MAX_SHELF_TURN]
  return { thick: Math.max(thick, thick + (STRIP - thick) * strip), tall, strip }
}

/**
 * What a volume's own centimetres are multiplied by, how far up its middle goes, and any Shelf view turn (radians).
 * Scale is uniform `[k, k, k]` so thickness always matches the real page count on the shelf, in the hand and open.
 * `aside`: how far its middle is from where that of a case would be, across and away, for its spine to be flush with theirs.
 * @param {VolumeMetrics} m @param {import('../layouts.js').Mix} mix
 * @returns {{ scale: [number, number, number], up: number, turn: number, aside: [number, number] }}
 */
export function standing(m, mix) {
  const tall = share(mix, (v) => (v.id === 'shelf' ? REALLY[m.kind] : (TALLEST[v.id]?.tall ?? 14) * (m.height < 20 ? SMALLER : 1)))
  const k = tall / m.height
  const spines = share(mix, (v) => (v.spines ? 1 : 0))
  const turn = (m.spineSide * shelfTurn(m) * spines) || 0
  const half = (m.width * k) / 2
  return { scale: [k, k, k], up: (tall / 2 - FOOT) * share(mix, (v) => TALLEST[v.id]?.stands ?? 0), turn, aside: [-half * Math.sin(turn) * spines, (DEEP - half * Math.cos(turn)) * spines] }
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
