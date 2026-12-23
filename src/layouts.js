// Where each case goes in any of the views, and on the way from one to another. Pure: no WebGL here,
// so node --test can check it.
import { Quaternion, Vector3 } from 'three'
import { VIEWS } from './views/index.js'
import { DEG, easeOut, ENTER } from './views/pose.js'

/** @typedef {import('./views/pose.js').View} View */
/** @typedef {import('./views/pose.js').Pose} Pose */
/** @typedef {import('./views/pose.js').Which} Which */

/** The lens for one case close up. */
export const CLOSE_UP = 42.7

/** @param {string} id @returns {View} */
export const viewOf = (id) => VIEWS.find((v) => v.id === id) ?? VIEWS[0]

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

/** How many cases are drawn before and after the one in focus. @param {View} view @param {boolean} [light] whether the drawing is the light one */
export const reachOf = (view, light) => (light && view.short) || view.reach

const halfTan = (/** @type {number} */ fov) => Math.tan((fov * DEG) / 2)
/** How far a lens stands from the cases for them to look the same size through it. */
export const standBack = (/** @type {number} */ fov) => 15.5 / halfTan(fov)

/** The lens for a window narrower than the picture needs, by its width over its height: it sees as much from side to side as one just wide enough. @param {number} fov @param {number} aspect @param {number} needs */
export const lensFor = (fov, aspect, needs) => (aspect < needs ? (2 / DEG) * Math.atan((halfTan(fov) * needs) / aspect) : fov)

/** How much of each view there is in the picture: one of them 1 at rest, shared while it changes. By the views' ids. @typedef {Record<string, number>} Mix */

/** @param {string} [id] @returns {Mix} */
export const only = (id) => Object.fromEntries(VIEWS.map((v) => [v.id, v.id === id ? 1 : 0]))

/** How much of the picture has something, given how much each view has of it. @param {Mix} mix @param {(view: View) => number} much */
export const share = (mix, much) => VIEWS.reduce((sum, v) => sum + mix[v.id] * much(v), 0)

/** The lens on the way between views. @param {Mix} mix */
export const lensAt = (mix) => (2 / DEG) * Math.atan(Math.exp(share(mix, (v) => Math.log(halfTan(v.fov)))))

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
    const [before, after] = reachOf(view, which.light)
    const pose = poseAt(view, Math.max(-before - 1.5, Math.min(after + 1.5, o)), t, which)
    pose.position.z += standBack(view.fov)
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
/**
 * How an open case is shown in a window of some width over height.
 * @param {number} aspect @param {boolean} [phone] held in the hand: clear of the menu's button when it is upright, and with a lens that fills its little height on its side
 */
export const restIn = (aspect, phone = false) =>
  aspect < TALL ? { tall: true, roll: 90 * DEG, lens: CLOSE_UP, ...(phone ? { y: 0.05, wide: 0.53 } : { y: 0.8, wide: 0.5 }) }
    : { tall: false, roll: 0, ...(phone ? { y: 0.1, wide: 2, lens: 25 } : { y: 0, wide: 0.97, lens: CLOSE_UP }) }
/** How the case is framed while lyrics are shown: stacked vertically on portrait phones, side-by-side on wide windows. @param {number} aspect */
export const readIn = (aspect) => (aspect < TALL ? { stacked: true, ...READ_PORTRAIT, wide: Math.max(READ_PORTRAIT.wide, 1.14 * aspect) } : { stacked: false, y: 0, ...READ })

/** The album a place on the endless shelf holds. @param {number} slot @param {number} n */
export const albumAt = (slot, n) => ((slot % n) + n) % n
