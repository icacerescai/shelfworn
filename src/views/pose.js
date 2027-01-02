// What the views are made of. Pure: no WebGL here, so node --test can check it.
import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import { TURNED } from '../tray.js'

/** @typedef {{ position: import('three').Vector3, quaternion: Quaternion }} Pose */
/**
 * The case being placed: its album's own chances, three numbers from 0 to 1 that never change, the
 * number of its place in the row, how far the hand has pulled the picture down, in rows,
 * and which row it is in when that does not come from the offset. `wider`: how many times more than at normal size is
 * seen, 1 if nothing is said: what ends out of the picture ends that much farther. `rtl`: a volume read from right to left.
 * `tall`: the window is much taller than wide. `line`: where it stands in a view whose things touch: how far along its row, in centimetres from the one in front, which row and how thick it is.
 * @typedef {{ chance: [number, number, number], slot: number, side: number, row?: number, light?: boolean, wider?: number, rtl?: boolean, tall?: boolean, line?: { x: number, row: number, thick: number } }} Which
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
 *   alone?: boolean,
 *   ends?: boolean,
 *   deep?: number,
 *   lift?: () => number,
 * }} View
 *   `fov`: the lens, its vertical angle; `reach`: cases drawn before and after the one in focus, past
 *   which they are off screen; `short`: the same for light drawing, if it is another; `pull`: places moved per pixel of drag, across and down, or none where the one in front stays under the hand; `arrive`: the
 *   same place while the view comes in, `late` going from 1 to 0; `out`: how far the case that plays
 *   stands out, where its disc is hard to see; `spines`: what is looked at is the spine; `dim`: how much
 *   the cases' top walls hold back their light; `rows`: they lie in rows of this
 *   many, and are gone over both ways
 *   `guide`: where the group's letter or year stands on the first case of each, the best place first; `whole`: the
 *   case in focus is seen from side to side in a tall window too, from further back; `alone`: it shows one thing at a
 *   time, which fills what is free of the window; `ends`: its rows end where the window does, and it is never seen from farther than it is framed; `deep`: its row goes away from the eye: more cases
 *   each side, beyond the share of what more is seen, for each time more; `lift`: how far up the whole picture goes, in half pictures at size 1: the eye is over what it looks at, and nothing leans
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

/**
 * What is free of the window for a case that is open, as shares of it: from where to where of its height nothing else is, how much of
 * its width the pair may take at most, and the air it keeps from what is over and under it.
 * @typedef {{ top: number, bottom: number, across: number, air: number }} Free
 */
/** An open pair, the case and its lid, in the case's own centimetres. */
const PAIR = { left: -19.8, right: 7.1, high: 6.25, back: -0.63, front: 0.63 }
/** The same shut: the case alone. */
export const CASE = { ...PAIR, left: -7.1 }
/** A point of the first tray of a case of two, turned so far about the spine. @param {number} away from the spine @param {number} y @param {number} swing in half turns */
const onTray = (away, y, swing) => new Vector3(-6.35 + away * Math.cos(swing * Math.PI), y, away * Math.sin(swing * Math.PI))
/** The rim of the disc on that tray, where it stands with the first CD in view and upright on its way to the lid: nearer the eye, and so seen larger. */
const HUNG = [TURNED[0], 0.5].flatMap((swing) => Array.from({ length: 16 }, (_, i) => {
  const [turn, radius] = [(i / 8) * Math.PI, 5.65]
  return onTray(7.08 + radius * Math.cos(turn), radius * Math.sin(turn), swing)
}))
/** The far edge of the tray itself where it stands: clear plastic, which may come nearer to the sides of the window than what is read. */
const PLATE = [-6.04, 6.04].map((y) => onTray(13.3, y, TURNED[0]))

/**
 * How much a lens has to see, and how high the open pair has to be, for it to be as large as what is free of the window lets it.
 * @param {Free} free @param {number} aspect the window's width over its height
 * @param {{ position: [number, number, number], quaternion: Quaternion, pivot: number }} pose where it is and how it is turned, its height apart
 * @param {{ two?: boolean, box?: typeof PAIR, least?: number }} [what] `two`: whether it is a case of two discs; `box`: what has to be seen, the open pair if not said; `least`: how much the lens sees at the least
 * @returns {{ half: number, y: number }} `half`: what the lens sees above its middle, a centimetre away; `y`: in centimetres
 */
export function fitPair({ top, bottom, across, air }, aspect, { position: [x, , z], quaternion, pivot }, { two = false, box = PAIR, least = 0 } = {}) {
  const [high, low] = [1 - 2 * (top + air), 1 - 2 * (bottom - air)]
  const corners = [box.left, box.right].flatMap((a) => [-box.high, box.high].flatMap((b) => [box.back, box.front].map((c) => new Vector3(a + pivot, b, c).applyQuaternion(quaternion))))
  const [hung, plate] = [HUNG, PLATE].map((points) => (two ? points.map((p) => p.clone().setX(p.x + pivot).applyQuaternion(quaternion)) : []))
  let [half, y] = [1, 0]
  // Higher or lower its near and far ends are seen otherwise, by little: it settles at once.
  for (let i = 0; i < 6; i++) {
    const aside = (/** @type {Vector3} */ c) => Math.abs(c.x + x) / -(c.z + z)
    const [ups, asides] = [[...corners, ...plate].map((c) => (c.y + y) / -(c.z + z)), [...corners, ...hung].map(aside)]
    const [up, down] = [Math.max(...ups), Math.min(...ups)]
    half = Math.max(least, (up - down) / (high - low), Math.max(...asides) / (aspect * across), Math.max(0, ...plate.map(aside)) / (aspect - 2 * air))
    y += (((high + low) / 2) * half - (up + down) / 2) * -z
  }
  return { half, y }
}

/**
 * How much of the way it has gone in centimetres when it has gone `k` of it in the picture, coming to the eye: what is far moves little there.
 * @param {number} k from 0 to 1 @param {number} from @param {number} to how far from the eye it begins and ends
 */
export const evenWay = (k, from, to) => (from > to && to > 0 ? (k * from) / (to * (1 - k) + k * from) : k)
