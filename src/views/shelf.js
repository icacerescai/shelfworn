// A shelf as it is stood before: spines to the viewer, one touching the next, all on their feet on the same line, in one or two
// rows. Each is as thick as it really is beside the others. Nothing is drawn under them: see src/footing.js.
// The rows are as high as the tallest of what is shown needs, and the eye goes back until all of them are in the picture.
import { Vector3 } from 'three'
import { DEG, focus, turn } from './pose.js'

/** Half a case's height, and half its depth: a pose is that of a case, and other sizes are stood from there. */
export const FOOT = 6.2
export const DEEP = 7.1
/** A longer lens than the other views': the rows at the edges are seen nearly as straight as the one in the middle. */
const LENS = 28
// Which one is in front is told by a little of several things, and none of them is much: it rises, it comes to the viewer, the ones
// beside it make it room, and src/stage.js gives it some light and the shade it leaves.
/** How far it rises, in centimetres: with more rows all is seen from farther, and it is as much of the picture with any of them. */
export const riseFor = (/** @type {number} */ rows, /** @type {number} */ tall, free = FREE) => RISES * Math.max(LEAST, (rows * (tall + AIR)) / (1 - free.over - free.under))
/** How much of what is seen it rises. */
const RISES = 0.028
/** How far it comes to the viewer, and the room at each side of it, for each centimetre that it rises. The lower of two rows is seen from higher, and there what comes nearer is seen lower: it comes less, or it would sink instead of rising. */
const [FORWARD, LOWER, ROOM] = [3.7, 2.4, 0.2]
/** How far one goes aside for the one in front of its row. @param {number} o @param {number} away how many rows from there */
const asideFor = (o, away) => ROOM * room.rise * Math.sign(o) * (1 - focus(o)) * focus(2 * away)
/** Over the tallest, once it has risen: in one row, and between two, where each centimetre is seen twice from farther. */
const [AIR, BETWEEN] = [2.4, 1.6]
/**
 * What is free in the picture for the rows, between the controls at its top and the name over those at its foot, with the margin that they keep to the edge: how much is taken over them and under them, of its height, and at each side, of its width.
 * @typedef {{ over: number, under: number, beside: number }} Free
 */
/** As in a window of 1920 by 1080. */
const FREE = { over: 0.114, under: 0.188, beside: 0.016 }
/** The least that is seen of the room, in centimetres: in one row a case is as tall in the picture as in the other views, whatever is beside it. */
const LEAST = 23.5
/** How far over the feet of the highest row the eye is, as a part of the row: its feet are seen from above, and never from under. */
const EYE = 0.62
/** How far the fronts are from being flush, in centimetres. */
const UNEVEN = 0.5
/** What a place is worth under the hand, in centimetres: about a case. */
export const PITCH = 1.3
/** What stands at an edge is seen in one row only. */
const EDGE = 3

/**
 * @param {number} rows how many, 1 or 2 @param {number} tall the tallest of what is shown, in centimetres @param {number} aspect the window's width over its height @param {number} [normal] the size it is seen at @param {Free} [free] @param {number} [rise] how far the one in front rises
 * `frame`: where the shelf is in the picture, in half pictures from its middle: how far to each side, over how much of that it goes, and from its foot to its top, with what is left between it and a row that is not there; `far`: how far from the eye it ends, in centimetres;
 * `apart`: from one row to the next; `back`: from the eye to the fronts; `long`: how much of the line each row shows; `front`: which row the one in front is in, from the top; `foot`: where that row's feet are, under the eye; `lift`: how far up the whole picture goes, in half pictures
 */
export function roomFor(rows, tall, aspect, normal = 1, free = FREE, rise = riseFor(rows, tall, free)) {
  const air = rows === 1 ? AIR : BETWEEN
  const apart = tall + air + rise
  const takes = 1 - free.over - free.under
  // As it comes to the viewer it is seen larger: with its row alone in the picture, its top goes over what it rises.
  const nearer = (FORWARD * RISES * 2 * Math.tan((LENS / 2) * DEG)) / normal
  const top = -EYE * tall
  // With another row over its own nothing of it goes that high, and nobody rises up there.
  const risen = rows === 1 ? rise + ((top + tall + rise) * nearer) / (1 - nearer) : 0
  const all = (rows - 1) * apart + tall + risen
  const high = Math.max(LEAST, all / takes)
  // They are in the middle of what is free, in half pictures from the middle of the picture.
  const over = free.under - free.over
  // It is in the lowest, however many there are: right over its name.
  const front = rows - 1
  const middle = top + (tall + risen) / 2 - ((rows - 1) * apart) / 2
  const half = all / high
  const back = (high * normal) / 2 / Math.tan((LENS / 2) * DEG)
  return {
    rows, tall, rise, forward: rows === 1 ? FORWARD : LOWER, apart, high, wide: aspect / normal, front, foot: top - front * apart, back, long: high * aspect + EDGE / 2, lift: (over - middle / (high / 2)) / normal,
    frame: { across: 1, soft: 2 * free.beside, low: over - half, high: over + half, under: (2 * (air + rise)) / high, over: (2 * air) / high, far: back + 2 * DEEP + 20 }
  }
}
/** @typedef {ReturnType<typeof roomFor>} Room */
/** What the view is laid out for now. */
let room = roomFor(2, 2 * FOOT, 16 / 9)
/** @param {Room} next */
export const setRoom = (next) => void (room = next)
export const roomNow = () => room

/** @param {number} o @param {import('./pose.js').Which} which */
const place = (o, { chance, side, line }) => {
  const { x, row } = line ?? { x: PITCH * o, row: 0 }
  // Up and down it changes hands half way between two rows, and there none is up.
  const held = focus(o) * focus(2 * (row - side))
  return {
    position: new Vector3(x + asideFor(o, row - side), room.foot - room.apart * (row - side) + FOOT + room.rise * held, -room.back - DEEP + (chance[2] - 1) * UNEVEN * (1 - held) + room.forward * room.rise * held),
    quaternion: turn(0, 90, 0)
  }
}

/** Where the foot of one is, and how far over it the thing has risen and before it it has come: for what is seen under it. @param {number} o @param {import('./pose.js').Which} which */
export function footOf(o, { side, line }) {
  const { x, row, thick } = line ?? { x: PITCH * o, row: 0, thick: PITCH }
  const lift = room.rise * focus(o) * focus(2 * (row - side))
  return { x: x + asideFor(o, row - side), y: room.foot - room.apart * (row - side), z: -room.back, thick, lift, comes: room.forward * lift }
}

/** @type {import('./pose.js').View} */
export const shelf = {
  id: 'shelf',
  fov: LENS,
  // Of the ones round the picture src/main.js says how many: it depends on how thick they are.
  reach: [60, 60],
  out: [0, 0.9, 0],
  spines: true,
  dim: 0.85, // so many tops in a line would be one white band
  rows: 1,
  get across() { return Math.tan((LENS / 2) * DEG) * room.wide },
  lift: () => room.lift,
  guide: [{ at: [-7.1, 6.6, 0], right: [0, 0, 1], up: [0, 1, 0], left: 0.5 }],
  place,
  arrive(o, late, _t, which) {
    const pose = place(o, which)
    // Row by row they come up to their feet, the middle first.
    pose.position.y -= late * (6 + 0.16 * Math.abs(pose.position.x)) * (room.back / 60)
    pose.position.z -= late * 14
    return pose
  }
}
