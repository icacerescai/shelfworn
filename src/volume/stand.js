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
/** How much of its cover a thin volume, whose spine carries no name, shows on the shelf: the angle between it and the eye's way to it, in radians. Among others only its edge is seen, and a hand's breadth of it. */
const SHOWS = ((/** @type {any} */ (globalThis).__shows ?? 10) * Math.PI) / 180
/** What a thin one takes of the shelf, in centimetres: a strip of its cover as wide as a spine is seen, and the next one stands over the rest. */
const STRIP = 1.2

/**
 * How much a volume is one of the thin ones, without a name on its spine, from 0 to 1.
 * @param {Pick<VolumeMetrics, 'thickness'>} m
 */
export function thinness(m) {
  const t = Math.min(1, Math.max(0, (0.58 - m.thickness) / 0.26))
  return t * t * (3 - 2 * t)
}
/**
 * How far a volume turns its front cover toward the viewer in the Shelf view (radians, >= 0): the thin ones, until as much of
 * it is seen at one end of the shelf as at the other; thicker bound volumes stand square with their spines straight out.
 * @param {Pick<VolumeMetrics, 'thickness'>} m @param {number} [sight] how far to the side its cover looks the eye's way to it already goes, in radians
 */
export const shelfTurn = (m, sight = 0) => thinness(m) * Math.max(0, SHOWS - sight)

/** What a volume takes of the shelf, and how tall it is there, in centimetres. @param {Pick<VolumeMetrics, 'kind' | 'height' | 'thickness'>} m @returns {{ thick: number, tall: number, strip: number }} `strip`: how much it is one of the thin ones, from 0 to 1 */
export function onShelf(m) {
  const tall = REALLY[m.kind]
  const [thick, strip] = [m.thickness * (tall / m.height), thinness(m)]
  return { thick: Math.max(thick, thick + (STRIP - thick) * strip), tall, strip }
}

/**
 * What a volume's own centimetres are multiplied by, how far up its middle goes, and any Shelf view turn (radians).
 * Scale is uniform `[k, k, k]` so thickness always matches the real page count on the shelf, in the hand and open.
 * `aside`: how far its middle is from where that of a case would be, across and away, for its spine to be flush with theirs.
 * @param {VolumeMetrics} m @param {import('../layouts.js').Mix} mix @param {number} [sight] how far to the right of straight ahead the eye looks at it, in radians
 * @returns {{ scale: [number, number, number], up: number, turn: number, aside: [number, number] }}
 */
export function standing(m, mix, sight = 0) {
  const tall = share(mix, (v) => (v.id === 'shelf' ? REALLY[m.kind] : (TALLEST[v.id]?.tall ?? 14) * (m.height < 20 ? SMALLER : 1)))
  const k = tall / m.height
  const spines = share(mix, (v) => (v.spines ? 1 : 0))
  const turn = (m.spineSide * shelfTurn(m, m.spineSide * sight) * spines) || 0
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
