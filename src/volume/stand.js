// How large a volume is on the shelf. Every view was solved for a CD's case, 12.4 cm tall: at its real size a comic, twice
// as tall, is cut off in some and goes through its neighbours in others. On the shelf each kind is a little smaller than it
// is, always the same in a view, and the order of the sizes stays: a case, a manga, a comic. In the hand each has its own size.
import { share } from '../layouts.js'

/** @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics */

/** Half a case's height: where the things of a shelf stand. */
const FOOT = 6.2
/** How tall a comic, 26 cm, is in each view, in centimetres; `stands`: whether it stands on its edge, or is held by its middle. @type {Record<string, { tall: number, stands: number }>} */
const TALLEST = {
  skewed: { tall: 14.6, stands: 0 }, wave: { tall: 14.6, stands: 0 }, shelf: { tall: 15.2, stands: 1 }, arc: { tall: 13.6, stands: 0 }, crate: { tall: 15.4, stands: 1 }, floor: { tall: 13, stands: 0 }
}
/** A manga is not as much smaller than a comic as it really is, or its cover would not be seen. */
const SMALLER = 0.88
/** The thickness of what is thin, at least, once on the shelf: a stapled comic would be a line. Where only the spines are seen, enough for its name to be read. @type {(view: { spines?: boolean }) => number} */
const thinIn = (view) => (view.spines ? 0.7 : 0.42)

/**
 * What a volume's own centimetres are multiplied by, and how far up its middle goes, in the row's. @param {VolumeMetrics} m @param {import('../layouts.js').Mix} mix
 * @returns {{ scale: [number, number, number], up: number }}
 */
export function standing(m, mix) {
  const tall = share(mix, (v) => TALLEST[v.id]?.tall ?? 14) * (m.height < 20 ? SMALLER : 1)
  const k = tall / m.height
  return { scale: [k, k, Math.max(k, share(mix, thinIn) / m.thickness)], up: (tall / 2 - FOOT) * share(mix, (v) => TALLEST[v.id]?.stands ?? 0) }
}

/** How thick a volume looks where only spines are seen, in its own centimetres: its letters are drawn for that. @param {VolumeMetrics} m */
export const thickInRow = (m) => Math.max(m.thickness, (thinIn({ spines: true }) * m.height) / (TALLEST.shelf.tall * (m.height < 20 ? SMALLER : 1)))
