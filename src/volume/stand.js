// How large a volume is on the shelf. Every view was solved for a CD's case, 12.4 cm tall: at its real size a comic, twice
// as tall, is cut off in some and goes through its neighbours in others. There each kind is a little smaller than it is, always
// the same in a view, keeping its true thickness proportion. In the Shelf view too, and there each is as thick as it really is
// beside a case, and the thinnest as thick as it takes for their name to be read.
import { share } from '../layouts.js'
import { DEEP, FOOT } from '../views/shelf.js'

/** @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics */

/** How tall a comic, 26 cm, is in each view, in centimetres; `stands`: whether it stands on its edge, or is held by its middle. @type {Record<string, { tall: number, stands: number }>} */
const TALLEST = {
  skewed: { tall: 14.6, stands: 0 }, wave: { tall: 14.6, stands: 0 }, shelf: { tall: 26, stands: 1 }, crate: { tall: 15.4, stands: 1 }, floor: { tall: 13, stands: 0 }
}
/** From how far under the middle of a case's place to how far over it the tallest volume reaches in a view, in centimetres. @param {string} view @returns {[number, number]} */
export function tallestIn(view) {
  const { tall, stands } = TALLEST[view]
  const up = (tall / 2 - FOOT) * stands
  return [up - tall / 2, up + tall / 2]
}
/** A manga is not as much smaller than a comic as it really is, or its cover would not be seen. */
const SMALLER = 0.88
/** How tall each really is: a volume of a manga, a comic, and a novel, which is made as large as a comic. What it takes of the shelf is as thick as that. */
const REALLY = { manga: 17.5, comic: 26, book: 21.5 }
/** And how tall it stands on the shelf, beside a case of 12.4: in the same order, and nearer to each other than they are. One twice as tall as a case sent the eye so far back that nothing was seen well. */
const STANDS = { manga: 13.8, comic: 16, book: 15 }
/**
 * The least that a volume takes of the shelf, in centimetres. A few stapled sheets are not two millimetres thick: seen by their
 * spine they are a line, and nobody can read a name on a line. There, and only there, they are as thick as a thin book is, on
 * purpose, with their name on it. In the hand each is as thick as its pages are.
 */
export const LEAST_THICK = 0.9
/** From how much nearer than the card would choose the words of a spine are read there: half way between two copies of them, one too small, they come out soft. */
export const KEEN = -0.6

/** What a volume takes of the shelf, and how tall it is there, in centimetres. @param {Pick<VolumeMetrics, 'kind' | 'height' | 'thickness'>} m @returns {{ thick: number, tall: number }} */
export function onShelf(m) {
  return { thick: Math.max(LEAST_THICK, m.thickness * (REALLY[m.kind] / m.height)), tall: STANDS[m.kind] }
}
/** The spine it has there, in its own centimetres: what its name is written on. @param {VolumeMetrics} m */
export const spineOnShelf = (m) => ({ ...m, thickness: onShelf(m).thick * (m.height / STANDS[m.kind]), spineName: true })

/**
 * What a volume's own centimetres are multiplied by, and how far up its middle goes. All stand straight, with their spines out.
 * `thicker`: how many times thicker than it is, which is part of its scale already; `away`: how far back its middle is from where that of a case would be, for its spine to be flush with theirs.
 * @param {VolumeMetrics} m @param {import('../layouts.js').Mix} mix
 * @returns {{ scale: [number, number, number], up: number, thicker: number, away: number }}
 */
export function standing(m, mix) {
  const tall = share(mix, (v) => (v.id === 'shelf' ? STANDS[m.kind] : (TALLEST[v.id]?.tall ?? 14) * (m.height < 20 ? SMALLER : 1)))
  const k = tall / m.height
  const thicker = 1 + (spineOnShelf(m).thickness / m.thickness - 1) * share(mix, (v) => (v.id === 'shelf' ? 1 : 0))
  return { scale: [k, k, k * thicker], thicker, up: (tall / 2 - FOOT) * share(mix, (v) => TALLEST[v.id]?.stands ?? 0), away: (DEEP - (m.width * k) / 2) * share(mix, (v) => (v.spines ? 1 : 0)) }
}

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
