// What the views are made of. Pure: no WebGL here, so node --test can check it.
import { Euler, MathUtils, Quaternion } from 'three'

/** @typedef {{ position: import('three').Vector3, quaternion: Quaternion }} Pose */
/**
 * The case being placed: its album's own chances, three numbers from 0 to 1 that never change, the
 * number of its place in the row, how far the hand has pulled the picture down, in rows,
 * and which row it is in when that does not come from the offset. `wider`: how many times more than at normal size is
 * seen, 1 if nothing is said: what ends out of the picture ends that much farther. `rtl`: a volume read from right to left.
 * @typedef {{ chance: [number, number, number], slot: number, side: number, row?: number, light?: boolean, wider?: number, rtl?: boolean }} Which
 */
/**
 * Where a text stands on a case, in the case's own centimetres: the point of the line it is written on,
 * which way that line goes and which way is up, and how much of the text stays before the point, 0 to 1.
 * @typedef {{ at: [number, number, number], right: [number, number, number], up: [number, number, number], left: number }} Spot
 */
/**
 * One way of showing the collection. A case's place depends on its offset from the one in focus: 0
 * is in focus, -1 the one before, and fractions are positions on the way while the person scrolls.
 * Distances are centimetres; the camera stands at the origin and looks down -z.
 * @typedef {{
 *   id: string,
 *   fov: number,
 *   reach: [number, number],
 *   short?: [number, number],
 *   pull?: [number, number],
 *   place: (o: number, which: Which) => Pose,
 *   arrive: (o: number, late: number, t: number, which: Which) => Pose,
 *   out?: [number, number, number],
 *   spines?: boolean,
 *   dim?: number,
 *   rows?: number,
 *   guide?: Spot[],
 *   whole?: boolean,
 *   across?: number,
 *   deep?: number,
 * }} View
 *   `fov`: the lens, its vertical angle; `reach`: cases drawn before and after the one in focus, past
 *   which they are off screen; `short`: the same for light drawing, if it is another; `pull`: places moved per pixel of drag, across and down, or none where the one in front stays under the hand; `arrive`: the
 *   same place while the view comes in, `late` going from 1 to 0; `out`: how far the case that plays
 *   stands out, where its disc is hard to see; `spines`: what is looked at is the spine; `dim`: how much
 *   the cases' top walls hold back their light; `rows`: they lie in rows of this
 *   many, and are gone over both ways
 *   `guide`: where the group's letter or year stands on the first case of each, the best place first; `whole`: the
 *   case in focus is seen from side to side on a phone too, from further back; `across`: its rows end, this far to each
 *   side of the middle for each centimetre of distance: a window is not made to see past it; `deep`: its row goes away from the eye: more cases
 *   each side, beyond the share of what more is seen, for each time more
 */

export const DEG = MathUtils.DEG2RAD

/**
 * How many cases are drawn before and after the one in focus. @param {View} view @param {boolean} [light] whether the drawing is the light one
 * @param {number} [wider] how many times more than at normal size is seen @returns {[number, number]}
 */
export const reachOf = (view, light, wider = 1) => {
  const [before, after] = (light && view.short) || view.reach
  const more = (/** @type {number} */ n) => Math.ceil(n * wider + (view.deep ?? 0) * (wider - 1))
  return [more(before), more(after)]
}

/** @type {(x: number, y: number, z: number, order?: import('three').EulerOrder) => Quaternion} */
export const turn = (x, y, z, order = 'XYZ') => new Quaternion().setFromEuler(new Euler(x * DEG, y * DEG, z * DEG, order))

/** 1 at the case in focus, 0 one case away. */
export const focus = (/** @type {number} */ o) => {
  const t = Math.max(0, 1 - Math.abs(o))
  return t * t * (3 - 2 * t)
}

/** Fast, then slower and slower, from 0 to 1. */
export const easeOut = (/** @type {number} */ t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4)

/** A text on the case's front, upright unless it says otherwise. @param {number} x @param {number} y @param {Partial<Spot>} [more] @returns {Spot} */
export const spot = (x, y, more) => ({ at: [x, y, 0.63], right: [1, 0, 0], up: [0, 1, 0], left: 0, ...more })

/** On the top edge, or else before its corner. */
export const GUIDE = [spot(-6.9, 6.5), spot(-7.5, 5.1, { left: 1 })]

/** Seconds a view takes to come in. */
export const ENTER = 1.15

/**
 * A smooth curve through numbers placed at consecutive offsets; past its ends it goes on straight.
 * @param {number[]} values @param {number} first the offset of values[0] @param {number} o
 */
export function along(values, first, o) {
  const at = (/** @type {number} */ i) => {
    const last = values.length - 1
    if (i < 0) return values[0] + (values[1] - values[0]) * i
    if (i > last) return values[last] + (values[last] - values[last - 1]) * (i - last)
    return values[i]
  }
  const x = o - first
  const i = Math.floor(x)
  const t = x - i
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}
