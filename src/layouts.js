// Where each case goes in any of the views, and on the way from one to another. Pure: no WebGL here,
// so node --test can check it.
import { Quaternion, Vector3 } from 'three'
import { VIEWS } from './views/index.js'
import { AIR } from './clear.js'
import { tallestIn } from './volume/stand.js'
import { DEG, easeOut, ENTER, CASE, fitPair, reachOf, turn } from './views/pose.js'

export { reachOf }

/** @typedef {import('./views/pose.js').View} View */
/** @typedef {import('./views/pose.js').Pose} Pose */
/** @typedef {import('./views/pose.js').Which} Which */

/** The lens for one case close up. */
export const CLOSE_UP = 42.7

/** @param {string} id @returns {View} */
export const viewOf = (id) => VIEWS.find((v) => v.id === id) ?? VIEWS[0]

/** Whether cases are still travelling into one of the two views that fill a phone's picture. @param {string} view @param {Mix} mix @param {{ mix: Mix }[]} trail */
export const plasticTrip = (view, mix, trail) =>
  (view === 'floor' || view === 'skewed') && (mix[view] !== 1 || trail.some((past) => past.mix[view] !== 1))

/**
 * The pose of the case `o` places from the one in focus, `t` seconds after the view starts coming
 * in: each view arrives along its own path.
 * @param {View} view @param {number} o @param {number} t @param {Which} which
 * @returns {Pose}
 */
export function poseAt(view, o, t, which) {
  const late = 1 - easeOut(t / ENTER)
  return late <= 0.0001 ? view.place(o, which) : view.arrive(o, late, t, which)
}

const halfTan = (/** @type {number} */ fov) => Math.tan((fov * DEG) / 2)
/** How far a lens stands from the cases for them to look the same size through it. */
export const standBack = (/** @type {number} */ fov) => 15.5 / halfTan(fov)
/**
 * From how near to how far the picture reaches, in centimetres from the eye: all that the views have, and the volumes that are
 * out, wherever they are. @param {number} fov @param {{ far: number, half: number }[]} [outs] how far each is, and how far it goes from its middle @param {number} [shelf] how far the shelf goes, which is as far as its rows need @returns {[number, number]}
 */
export function depthsFor(fov, outs = [], shelf = 0) {
  const away = standBack(fov)
  return [
    Math.min(Math.max(4, away - 98), ...outs.map(({ far, half }) => Math.max(1, far - half))),
    Math.max(away + 175, shelf, ...outs.map(({ far, half }) => far + half))
  ]
}

/** The lens for a window narrower than the picture needs, by its width over its height: it sees as much from side to side as one just wide enough. @param {number} fov @param {number} aspect @param {number} needs */
export const lensFor = (fov, aspect, needs) => (aspect < needs ? (2 / DEG) * Math.atan((halfTan(fov) * needs) / aspect) : fov)

/** The narrowest window the views fit in, by its width over its height: in a narrower one they are seen smaller. */
export const ACROSS = 0.7
/** How much of a phone's width the case in focus takes where it has to be whole. */
const FITS = 0.88
/** From where to where the case in focus goes in a view's picture, in half pictures of its height, with the viewer so many centimetres further back. @param {View} view @param {number} back */
function sidesOf(view, back) {
  const { position, quaternion } = view.place(0, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0 })
  const all = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const p = new Vector3(i & 1 ? 7.1 : -7.1, i & 2 ? 6.2 : -6.2, i & 4 ? 0.5 : -0.5).applyQuaternion(quaternion).add(position)
    return p.x / (back - p.z) / halfTan(view.fov)
  })
  return [Math.min(...all), Math.max(...all)]
}
/** For the last width asked. @type {{ aspect: number, views: Map<string, { x: number, back: number }> }} */
let windows = { aspect: 0, views: new Map() }
function windowsFor(/** @type {number} */ aspect) {
  if (windows.aspect !== aspect) windows = { aspect, views: new Map(VIEWS.map((v) => {
    let [near, far] = [0, 60]
    const fits = (/** @type {number} */ back) => {
      const [left, right] = sidesOf(v, back)
      return right - left <= 2 * aspect * FITS
    }
    if (!v.whole || fits(0)) far = 0
    for (let i = 0; i < 20 && far; i++) {
      const middle = (near + far) / 2
      if (fits(middle)) far = middle
      else near = middle
    }
    const [left, right] = sidesOf(v, far)
    return [v.id, { x: (left + right) / 2, back: far }]
  })) }
  return windows.views
}
/**
 * How the views are seen. A window much taller than wide, as a phone held upright, is a tall window on the PC's own
 * picture: nothing in it is bent nor closer together, what does not fit stays outside, and the window is before the case
 * in focus. Where that case would not fit the viewer goes straight back.
 * @param {Mix} mix @param {number} aspect
 * @returns {{ wide: number, x: number, back: number }} `wide`: as for the lens; `x`: how far the picture goes, in half windows; `back`: how far the viewer goes, in centimetres
 */
export function windowOn(mix, aspect) {
  if (aspect >= ACROSS) return { wide: ACROSS, x: 0, back: 0 }
  const of = windowsFor(aspect)
  return { wide: 0, x: -share(mix, (v) => of.get(v.id)?.x ?? 0) / aspect, back: share(mix, (v) => of.get(v.id)?.back ?? 0) }
}

/** On a window held upright, how much of its width the chosen case takes in each view: as their owner likes them there. @type {Record<string, number>} */
export const UPRIGHT = { skewed: 0.57, wave: 0.46, floor: 0.75, crate: 0.97 }
/** So narrow or narrower a window is held upright, and so wide or wider one sees every view as its numbers say: between them, between. */
const NEAR_SQUARE = [0.8, 1]
/** What is shown alone sits low all the way in a window shaped so narrow or narrower, as a telephone's, and not at all in one so wide or wider. */
const SHAPES = [0.5, 1]
/** From the middle of a case to its sides, to its top and foot, and to its front and back, in centimetres. */
const CASE_HALF = [7.1, 6.25, 0.63]
/** How far under the middle of a tall window goes what is shown alone, in half windows: the row behind it is then in the middle with it, and what is flipped past is mostly out. */
const LOWER = 0.07

/** How large the Shelf's picture is seen: in a window held upright the eye is nearer than its rows need, and sees wider. @param {number} aspect */
export const shelfSize = (aspect) => (aspect < 1 ? 0.8 : 1)

/**
 * The one rule of framing, for every view. What is free of a window lies between its two rows of buttons, the margin all
 * round it. On a window held upright each view is as near as makes the chosen case take its part of the width, and from
 * a square window on as its numbers say. One that shows one thing at a time (`alone`) may go nearer the sides than the
 * margin, as near as that part of it. Always the chosen thing is whole, under no button: where it stands too high or too low for that, the picture moves up or down by as much
 * as it takes, and where there is no room for it at all, it is seen smaller. Shown alone in a tall window it sits a
 * little under the middle. The rule goes by the window's shape and size, never by the device, and holds still while one
 * goes through the collection.
 * @param {View} view @param {number} width @param {number} height
 * @param {{ side: number, top: number, bottom: number }} taken pixels that the margin takes at each side, and a row with its margins at the top and at the bottom
 * @param {boolean} [volumes] whether comics or books, which are taller than a case, are on the shelf
 * @returns {{ size: number, y: number }} `size`: how large the view's picture is seen, 1 as its numbers say, less farther off; `y`: how far up it goes, in half windows
 */
export function frameIn(view, width, height, taken, volumes = false) {
  const aspect = width / height
  // Its rows are laid out for what is free, with the name under them: src/views/shelf.js.
  if (view.id === 'shelf') return { size: shelfSize(aspect), y: 0 }
  const shape = Math.min(1, Math.max(0, (aspect - SHAPES[0]) / (SHAPES[1] - SHAPES[0])))
  const { wide, x, back } = windowOn(only(view.id), aspect)
  const half = halfTan(lensFor(view.fov, aspect, wide))
  const { position, quaternion } = view.place(0, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0 })
  const [across, tall, thick] = CASE_HALF
  // The corners of something as wide as a case, from `foot` to `top`, in pixels from the middle of the window at size 1.
  const cornersOf = (/** @type {number} */ foot, /** @type {number} */ top) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const p = new Vector3(i & 1 ? across : -across, i & 2 ? top : foot, i & 4 ? thick : -thick).applyQuaternion(quaternion).add(position)
    const far = back - p.z
    return [((p.x / far / half / aspect + x) * width) / 2, ((p.y / far / half) * height) / 2]
  })
  const [foot, top] = volumes ? tallestIn(view.id) : [-tall, tall]
  const corners = cornersOf(Math.min(foot, -tall), Math.max(top, tall))
  const aside = Math.max(...corners.map(([px]) => Math.abs(px)))
  const [low, high] = [Math.min(...corners.map(([, py]) => py)), Math.max(...corners.map(([, py]) => py))]
  const [floor, ceiling] = [taken.bottom - height / 2, height / 2 - taken.top]
  const part = UPRIGHT[view.id]
  const ofCase = cornersOf(-tall, tall).map(([px]) => px)
  const upright = part ? (part * width) / (Math.max(...ofCase) - Math.min(...ofCase)) : 1
  const square = Math.min(1, Math.max(0, (aspect - NEAR_SQUARE[0]) / (NEAR_SQUARE[1] - NEAR_SQUARE[0])))
  const margin = view.alone && part ? Math.min(taken.side, ((1 - part) * width) / 2) : taken.side
  const size = Math.min(upright + (1 - upright) * square, (width / 2 - margin) / aside, (ceiling - floor) / (high - low))
  const move = Math.max(floor - size * low, Math.min(ceiling - size * high, view.alone ? (-LOWER * (1 - shape) * height) / 2 : 0))
  return { size, y: (2 * move) / height }
}

/**
 * Where the middle of a case is in a view's picture at size 1, from -1 to 1 across and down to up: the one `o` places from
 * the one in front, with the picture `side` rows down. @param {View} view @param {number} aspect
 * @param {number} [o] @param {number} [side] @returns {[number, number]}
 */
export function spotOf(view, aspect, o = 0, side = 0) {
  const { wide, x, back } = windowOn(only(view.id), aspect)
  const { position } = view.place(o, { chance: [0.5, 0.5, 0.5], slot: 0, side })
  const high = halfTan(lensFor(view.fov, aspect, wide)) * (back - position.z)
  return [position.x / high / aspect + x, position.y / high + (view.lift?.() ?? 0)]
}
/** How far the one in front goes across that picture for one disc more, and up or down it for one more, or for one row more. @param {View} view @param {number} aspect @returns {[number, number]} */
export function strideOf(view, aspect) {
  const between = (/** @type {[number, number]} */ a, /** @type {[number, number]} */ b, /** @type {0 | 1} */ way) => Math.abs(a[way] - b[way])
  const [before, after] = [spotOf(view, aspect, -0.5), spotOf(view, aspect, 0.5)]
  return [between(before, after, 0), view.rows ? between(spotOf(view, aspect, 0, -0.5), spotOf(view, aspect, 0, 0.5), 1) : between(before, after, 1)]
}
/**
 * How many places along a hand takes the shelf with each pixel across, and with each one down: places too, or rows where they lie
 * in them. There the one in front stays under the hand. @param {View} view @param {number} aspect @param {number} width @param {number} height @returns {[number, number]}
 */
export function pullOf(view, aspect, width, height) {
  if (view.pull) return view.pull
  const [across, down] = strideOf(view, aspect)
  return [-2 / (across * width), -2 / (down * height)]
}

/** How much of each view there is in the picture: one of them 1 at rest, shared while it changes. By the views' ids. @typedef {Record<string, number>} Mix */

/** @param {string} [id] @returns {Mix} */
export const only = (id) => Object.fromEntries(VIEWS.map((v) => [v.id, v.id === id ? 1 : 0]))

/**
 * The same way, at the pace of the eye. What is seen from farther is smaller, and so half of the way there in centimetres is most of
 * it in the picture: going to the Shelf all would move at once, and leaving it nothing would for a while.
 * @param {Mix} mix @param {string} id the view that is seen from farther @param {number} times how many times as far @returns {Mix}
 */
export function pacedTo(mix, id, times) {
  const part = mix[id]
  if (part <= 0 || part >= 1 || times <= 1) return mix
  const own = part / (times - (times - 1) * part)
  return Object.fromEntries(Object.entries(mix).map(([v, k]) => [v, v === id ? own : (k * (1 - own)) / (1 - part)]))
}

/** How much of the picture has something, given how much each view has of it. @param {Mix} mix @param {(view: View) => number} much */
export const share = (mix, much) => VIEWS.reduce((sum, v) => sum + mix[v.id] * much(v), 0)

/** The lens on the way between views. @param {Mix} mix */
export const lensAt = (mix) => (2 / DEG) * Math.atan(Math.exp(share(mix, (v) => Math.log(halfTan(v.fov)))))

/** The lens on the way from one to another, `k` from 0 to 1. @param {number} a @param {number} b @param {number} k */
export const lensBetween = (a, b, k) => (k === 1 ? b : (2 / DEG) * Math.atan(halfTan(a) ** (1 - k) * halfTan(b) ** k))

/** The other way round, about its own height. */
const ROUND = turn(0, 180, 0)

/**
 * The pose of a case on its way between views. The lens changes too, so places are taken from the
 * plane the lens focuses on: the case keeps its size while the camera falls back.
 * @param {Mix} mix @param {number} o @param {number} t @param {number} fov the lens now @param {Which} which
 * @returns {Pose}
 */
export function poseBetween(mix, o, t, fov, which) {
  const position = new Vector3(0, 0, -standBack(fov))
  const sum = { x: 0, y: 0, z: 0, w: 0 }
  let shared = 1
  for (const view of VIEWS) {
    const part = mix[view.id]
    if (part === 0) continue
    // Out of the picture it waits just outside, so it comes back from near.
    const [before, after] = reachOf(view, which.light, which.wider)
    const pose = poseAt(view, Math.max(-before - 1.5, Math.min(after + 1.5, o)), t, which)
    pose.position.z += standBack(view.fov)
    // The spine of what is read from right to left is at its other side.
    if (which.rtl && view.spines) pose.quaternion.multiply(ROUND)
    position.addScaledVector(pose.position, part)
    // No view turns a case past its back, so w > 0 always names the same one of the two quaternions.
    const q = pose.quaternion
    const k = q.w < 0 ? -part : part
    sum.x += q.x * k
    sum.y += q.y * k
    sum.z += q.z * k
    sum.w += q.w * k
    shared -= part * part
  }
  position.z -= 12 * Math.max(0, shared) // they give each other room on the way
  return { position, quaternion: new Quaternion(sum.x, sum.y, sum.z, sum.w).normalize() }
}

/**
 * The pose of a case on its way between places of the row. They cross each other at different depths.
 * @param {{ share: number, pose: () => Pose }[]} places @param {number} chance from 0 to 1, its own
 * @returns {Pose}
 */
export function poseAmong(places, chance) {
  const real = places.filter((p) => p.share !== 0)
  if (real.length === 1) return real[0].pose()
  const position = new Vector3()
  const sum = { x: 0, y: 0, z: 0, w: 0 }
  let shared = 1
  for (const { share, pose } of real) {
    const { position: p, quaternion: q } = pose()
    position.addScaledVector(p, share)
    const k = q.w < 0 ? -share : share
    sum.x += q.x * k
    sum.y += q.y * k
    sum.z += q.z * k
    sum.w += q.w * k
    shared -= share * share
  }
  position.z -= Math.max(0, shared) * (6 + 26 * chance)
  return { position, quaternion: new Quaternion(sum.x, sum.y, sum.z, sum.w).normalize() }
}

/** Where the chosen case rests: shut in the middle, and further back once its lid takes the left. */
export const REST = { shut: { x: 0.1, z: -33.4 }, open: { x: 6.6, z: -38.2 }, yaw: 6.2 * DEG, pitch: 0.5 * DEG }

/** Where it goes with the words of its song at its left, in its own plane: the middle of both, and how far from there the case is. */
export const READ = { x: 0.6, z: -30.4, pivot: 10.25, yaw: 17 * DEG, wide: 1.72 }
/** In a tall portrait window, the case sits in the upper part while the lyrics roll below it. */
export const READ_PORTRAIT = { x: 0, y: 7, z: -36.5, pivot: 0, yaw: 6.2 * DEG, wide: 0.62 }

/** In a window this much narrower than tall, the opened pair lies on its side: each half has the whole width. */
const TALL = 0.8
/** How a case that is out is turned: at rest, or by hand so far from there. @param {number} open from 0 to 1 @param {number} roll how far on its side it lies when it is @param {number} [pitch] @param {number} [yaw] */
export const restTurn = (open, roll, pitch = 0, yaw = 0) => turn((pitch + REST.pitch) / DEG, (yaw + REST.yaw * (1 - open * 0.55)) / DEG, 0).multiply(turn(0, 0, (roll * open) / DEG))

/**
 * How a case that is out is shown in a window of some width over height.
 * @param {number} aspect @param {boolean} [phone] held in the hand: clear of the menu's button when it is upright, and with a lens that fills its little height on its side
 * @param {import('./views/pose.js').Free} [free] what nothing else takes of the window: the open pair is as large as that lets it, and never smaller than without saying it
 * @param {boolean} [two] whether it is a case of two discs
 * @param {number} [height] of the window, in pixels: the buttons do not get smaller with it, and on a phone on its side, from here down the case leaves them more of it
 */
export function restIn(aspect, phone = false, free, two = false, height = 393) {
  const tall = aspect < TALL
  const pose = { tall, roll: tall ? 90 * DEG : 0, lens: CLOSE_UP, shut: 0.55, up: 0 }
  const rest = !phone ? { ...pose, y: tall ? 0.8 : 0, wide: tall ? 0.5 : 0.97 }
    // On its side the open pair gets taller as its near edge comes round. Leave
    // space for that edge above the buttons, even on a shorter phone.
    : tall ? { ...pose, shut: 0.62, y: 0.7, wide: Math.max(0.6, 1.32 * aspect) }
      // There the buttons take the lowest part of so little height: shut and open, it ends over them.
      : { ...pose, y: 0.35, wide: Math.max(1.88, 1.04 * aspect), lens: 26.5 * (1 + 0.55 * Math.max(0, 393 / height - 1)), shut: 1.08 * aspect, up: 1.05 }
  if (!free) return rest
  const seen = (/** @type {number} */ wide) => halfTan(lensFor(rest.lens, aspect, wide))
  // On its side a phone has so little height that shut, too, it goes by what is free: whole, and in the middle of it.
  // Elsewhere only where the buttons reach it where it rests, in a window of little height: what is free about the
  // middle of the window, as far up as down, is too little for it then.
  if (!tall) {
    const at = { position: /** @type {[number, number, number]} */ ([REST.shut.x, 0, REST.shut.z]), quaternion: restTurn(0, 0), pivot: 0 }
    const only = { box: CASE, least: seen(rest.shut) }
    if (phone || fitPair({ ...free, top: 1 - free.bottom, air: AIR / height }, aspect, at, only).half > only.least) {
      const shut = fitPair(free, aspect, at, only)
      Object.assign(rest, { up: shut.y, shut: (aspect * shut.half) / halfTan(rest.lens) })
    }
  }
  const { half, y } = fitPair(free, aspect, { position: [REST.shut.x, 0, REST.open.z], quaternion: restTurn(1, rest.roll), pivot: REST.open.x }, { two })
  // Upright it is always in the middle of what is free, larger or smaller.
  if (half >= seen(rest.wide) && !tall) return rest
  // A lens that sees no more than that; shut it is seen as it was.
  const least = Math.min(half, seen(rest.shut))
  return { ...rest, y, lens: (2 / DEG) * Math.atan(least), wide: (aspect * half) / least, shut: (aspect * seen(rest.shut)) / least }
}
/** How the case is framed while lyrics are shown: stacked vertically on portrait phones, side-by-side on wide windows. @param {number} aspect */
export const readIn = (aspect) => (aspect < TALL ? { stacked: true, ...READ_PORTRAIT, wide: Math.max(READ_PORTRAIT.wide, 1.14 * aspect) } : { stacked: false, y: 0, ...READ })

/** The album a place on the endless shelf holds. @param {number} slot @param {number} n */
export const albumAt = (slot, n) => ((slot % n) + n) % n
