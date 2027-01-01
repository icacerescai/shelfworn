// Taking a volume out, holding it and opening it: off the shelf to the hand, where it is turned and looked at closed; from
// there to the pages, flat, for the reader to take over; and back the same way. It can be sent elsewhere at any moment.
// Pure math: no WebGL here, so node --test can check it.
import { Euler, Quaternion, Vector3 } from 'three'
import { pull } from '../spring.js'
import { DEG, easeOut, evenWay } from '../views/pose.js'
import { pageHalfDepthOf } from './metrics.js'

/**
 * @typedef {import('../views/pose.js').Pose} Pose
 * @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics
 */

/**
 * Where it is, or where it goes. `shelf`, `held` and `open` are places where nothing moves by itself; `taking`, `opening`,
 * `shutting` and `closing` are the ways to the hand, to the pages, back to the hand and back to the shelf.
 * @typedef {'shelf' | 'taking' | 'held' | 'opening' | 'open' | 'shutting' | 'closing'} Phase
 */
/**
 * @typedef {{
 *   phase: Phase,
 *   pull: number, pullSpeed: number,
 *   turn: number, turnSpeed: number,
 *   near: number, nearSpeed: number,
 *   cover: number, coverSpeed: number,
 *   covers: number,
 *   yaw: number, pitch: number, yawSpeed: number, pitchSpeed: number,
 *   close: number, closer: number
 * }} OpenState `pull`: out of the row; `turn`: facing the viewer; `near`: from the hand, 0, to where it is read, 1; `cover`: how
 *   far it is open; `covers`: 1 when its cover opens, 0 when it is left at its cover, which then is the page itself; `yaw` and
 *   `pitch`: how the hand turned it, in radians; `close`: how many times closer it is held, on its way to `closer`
 */

/**
 * @typedef {{ position: Vector3, quaternion: Quaternion, coverAngle: number, coverFlex: number, flatness: number }} OpenPose
 * @typedef {{ x: number, y: number, height: number, tall: number }} Fit where the open pages have to be: how far their middle is from that of the window, to the right and up, and how high they are, by parts of the window; `tall`: how much higher than wide one of them is
 * @typedef {{ fov: number, aspect: number, singlePage?: boolean, margin?: number, fit?: Fit | null, sideways?: boolean, foot?: number }} ReadingFrame `foot`: how much of the window's height the bar takes, where it is a share that matters
 */

/** The most it is turned up or down, and the closest it is held. */
const [STEEP, CLOSEST] = [1.35, 2.6]

/** On the shelf. @param {boolean} [covers] whether its cover opens too @returns {OpenState} */
export const createOpenState = (covers = true) => ({
  phase: 'shelf', pull: 0, pullSpeed: 0, turn: 0, turnSpeed: 0, near: 0, nearSpeed: 0, cover: 0, coverSpeed: 0, covers: covers ? 1 : 0,
  yaw: 0, pitch: 0, yawSpeed: 0, pitchSpeed: 0, close: 1, closer: 1
})

/** To the hand, from the shelf or on its way back to it. @param {OpenState} state */
export const beginTake = (state) => Object.assign(state, { phase: 'taking' })
/** From the hand to its pages. @param {OpenState} state */
export const beginOpen = (state) => Object.assign(state, { phase: 'opening', closer: 1 })
/** From its pages to the hand. @param {OpenState} state */
export const beginShut = (state) => Object.assign(state, { phase: 'shutting' })
/** To the shelf, from wherever it is. @param {OpenState} state */
export const beginClose = (state) => (state.phase === 'shelf' ? state : Object.assign(state, { phase: 'closing', closer: 1 }))

/** Whether a hand turns it: shut and in front. Opening, open and shutting it stays at its front, as a case does (src/turning.js). @param {OpenState} state */
export const turns = ({ phase }) => phase === 'taking' || phase === 'held'

/** The hand turns it: so much, and as fast as it goes on once let go. @param {OpenState} state @param {number} yaw @param {number} pitch @param {number} dt */
export function turnBy(state, yaw, pitch, dt) {
  state.yaw += yaw
  state.pitch = Math.max(-STEEP, Math.min(STEEP, state.pitch + pitch))
  state.yawSpeed = state.yawSpeed * 0.6 + (yaw / dt) * 0.4
  state.pitchSpeed = state.pitchSpeed * 0.6 + (pitch / dt) * 0.4
}
/** It is held closer, or less. @param {OpenState} state @param {number} times @returns {number} how much of it was done */
export function holdCloser(state, times) {
  const was = state.closer
  state.closer = Math.max(1, Math.min(CLOSEST, was * times))
  return state.closer / was
}

/** How much of the way out of the row it goes before it turns: any less, and a comic's far edge is still between its neighbours. */
const OUT = 0.42
/** What each way wants of each part, by how far the others are. @type {Record<Exclude<Phase, 'shelf' | 'held' | 'open'>, (s: OpenState) => { pull: number, turn: number, near: number, cover: number, free: boolean, then: Phase }>} */
const WAYS = {
  // It turns as soon as it is out of the row.
  taking: (s) => ({ pull: 1, turn: s.pull > OUT ? 1 : 0, near: 0, cover: 0, free: true, then: 'held' }),
  // The cover opens as it comes to face the viewer.
  opening: (s) => ({ pull: 1, turn: s.pull > OUT ? 1 : 0, near: s.turn > 0.62 ? 1 : 0, cover: s.near > 0.3 ? s.covers : 0, free: false, then: 'open' }),
  shutting: (s) => ({ pull: 1, turn: 1, near: s.cover < 0.5 ? 0 : s.near, cover: 0, free: false, then: 'held' }),
  // Shut first, so that it goes through none of its neighbours.
  closing: (s) => ({ pull: s.turn < 0.35 ? 0 : s.pull, turn: s.cover < 0.35 ? 0 : s.turn, near: s.cover < 0.5 ? 0 : s.near, cover: 0, free: false, then: 'shelf' })
}
/** A turn is over: it goes back straight by the short way. @param {number} angle */
const short = (angle) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2))

/**
 * Moves it on by `dt` seconds. @param {OpenState} state @param {number} dt @param {boolean} [held] a hand has it now: it does not go on by itself
 * @returns {boolean} whether something still moves
 */
export function stepOpen(state, dt, held = false) {
  const step = Math.min(0.05, Math.max(0, dt))
  const way = state.phase in WAYS ? WAYS[/** @type {keyof typeof WAYS} */ (state.phase)](state) : null
  if (step === 0) return way !== null
  let moves = Math.abs(state.closer - state.close) > 0.0005
  state.close = moves ? state.close + (state.closer - state.close) * (1 - Math.exp(-11 * step)) : state.closer

  if (way && !way.free) {
    state.yaw = short(state.yaw)
    for (const [at, speed] of /** @type {const} */ ([['yaw', 'yawSpeed'], ['pitch', 'pitchSpeed']])) [state[at], state[speed]] = pull(state[at], state[speed], 0, step * 1.6)
  } else if (!held && Math.abs(state.yawSpeed) + Math.abs(state.pitchSpeed) > 0.002) {
    const slower = Math.exp(-3.2 * step)
    state.yaw += state.yawSpeed * step
    state.pitch = Math.max(-STEEP, Math.min(STEEP, state.pitch + state.pitchSpeed * step))
    state.yawSpeed *= slower
    state.pitchSpeed *= slower
    moves = true
  } else if (!held) state.yawSpeed = state.pitchSpeed = 0
  if (!way) return moves

  const [fast, folds] = [step * 1.45, step * (state.phase === 'opening' ? 1.35 : 1.7)]
  ;[state.pull, state.pullSpeed] = pull(state.pull, state.pullSpeed, way.pull, fast)
  ;[state.turn, state.turnSpeed] = pull(state.turn, state.turnSpeed, way.turn, fast)
  ;[state.near, state.nearSpeed] = pull(state.near, state.nearSpeed, way.near, fast)
  ;[state.cover, state.coverSpeed] = pull(state.cover, state.coverSpeed, way.cover, folds)
  const last = WAYS[/** @type {keyof typeof WAYS} */ (state.phase)](state)
  const there = (/** @type {'pull' | 'turn' | 'near' | 'cover'} */ part) => Math.abs(state[part] - last[part]) < 0.002
  const ends = state.phase === 'closing' ? { pull: 0, turn: 0, near: 0, cover: 0 } : last
  if (!(['pull', 'turn', 'near', 'cover'].every((part) => there(/** @type {any} */ (part)) && Math.abs(state[/** @type {'pull'} */ (part)] - ends[/** @type {'pull'} */ (part)]) < 0.002) && Math.abs(state.coverSpeed) + Math.abs(state.pullSpeed) < 0.02)) return true
  if (!last.free && Math.abs(state.yaw) + Math.abs(state.pitch) > 0.002) return true
  Object.assign(state, { pull: ends.pull, turn: ends.turn, near: ends.near, cover: ends.cover, pullSpeed: 0, turnSpeed: 0, nearSpeed: 0, coverSpeed: 0, phase: last.then })
  if (!last.free) Object.assign(state, { yaw: 0, pitch: 0, yawSpeed: 0, pitchSpeed: 0, close: 1 })
  return moves
}

/** How it rests in the hand before anybody turns it: a little to the side of its spine, as a case does. */
export const HELD = { yaw: 21 * DEG, pitch: 3.5 * DEG }
/** How much of the window it takes in the hand: of its height, of its width, and how much higher than the middle it is, over the buttons. */
const TAKES = { tall: 0.74, wide: 0.72, up: 0.035 }
/** On a phone held sideways, the close-up buttons reach higher into the short screen, so the volume sits slightly smaller and higher. */
const TAKES_SIDEWAYS = { tall: 0.65, wide: 0.72, up: 0.088 }
/** Where it is held: whole, however it is turned, and clear of the buttons. @param {VolumeMetrics} metrics @param {ReadingFrame} frame @param {number} [close] */
export function holdingTarget(metrics, { fov, aspect, sideways = false, foot = 0 }, close = 1) {
  // Upright on a phone it is in the middle of what the bar leaves, which in a short window is not much.
  const takes = sideways ? TAKES_SIDEWAYS : foot ? { ...TAKES, tall: Math.min(TAKES.tall, 0.92 - foot), up: foot / 2 } : TAKES
  const half = Math.tan((fov * DEG) / 2)
  const far = Math.max(metrics.height / 2 / (half * takes.tall), metrics.width / 2 / (half * aspect * takes.wide)) + metrics.width * 0.3
  const z = -far / close
  return { x: 0, y: -z * half * 2 * takes.up, z }
}

/**
 * Computes the flat, camera-facing reading distance so the first page (portrait) or open spread (landscape)
 * fills the viewport cleanly without clipping, ready for the 2D reader to take over.
 * @param {VolumeMetrics} metrics
 * @param {ReadingFrame} frame
 * @returns {{ x: number, y: number, z: number, singlePage: boolean }}
 */
export function readingTarget(metrics, { fov, aspect, singlePage, margin = 0.88, fit = null }) {
  const single = singlePage ?? aspect < 0.95
  const halfTan = Math.tan((fov * DEG) / 2)
  // On portrait phones, frame the opened first page cleanly full-width/height.
  // On wide desktop screens, frame the open spread (inside front cover + first page) centered.
  const fitWidth = single ? metrics.width : metrics.width * 2.02
  const fitHeight = metrics.height
  const distY = (fitHeight / 2) / (halfTan * margin)
  const distX = (fitWidth / 2) / (halfTan * aspect * margin)
  const dist = Math.max(distX, distY) + metrics.thickness / 2
  // When showing a spread centered, the volume's body (which stays stationary while the cover swings open)
  // shifts opposite to the swinging cover by half a width so the spine sits at x = 0.
  // When showing only the first page (portrait), the page body stays centered at x = 0!
  const x = single ? 0 : -metrics.openSign * (metrics.width * 0.5)
  if (fit) {
    // Where a page is drawn already, the front of the paper is just there. An open volume lies flatter (src/volume/materials.js).
    const half = pageHalfDepthOf(metrics)
    const paper = half + (Math.min(half, 0.14) - half) * 0.85
    const far = metrics.height / 2 / (halfTan * fit.height)
    return { x: x + fit.x * 2 * halfTan * aspect * far, y: fit.y * 2 * halfTan * far, z: -far - paper, singlePage: single }
  }
  return { x, y: 0, z: -dist, singlePage: single }
}

const IDENTITY = new Quaternion()

/**
 * Where a volume is and how open, on its way or in the hand.
 * @param {OpenState} state @param {Pose} shelfPose where it rests in the current view @param {VolumeMetrics} metrics @param {ReadingFrame} frame
 * @param {{ pullDistance?: number, pullAxis?: Vector3, reads?: VolumeMetrics }} [options] `reads`: its size where it is read, when its pages are not as wide as it is: in the hand it keeps its own @returns {OpenPose}
 */
export function evaluateOpenPose(state, shelfPose, metrics, frame, options = {}) {
  const [pullK, turnK, nearK, coverK] = [state.pull, state.turn, state.near, state.cover].map((v) => Math.min(1, Math.max(0, v)))
  const read = readingTarget(options.reads ?? metrics, frame)
  const hold = holdingTarget(metrics, frame, state.close)

  // Out of the row, past its neighbours, before it turns.
  const pullDist = options.pullDistance ?? Math.max(10.5, metrics.width)
  const pullDir = options.pullAxis ? options.pullAxis.clone().normalize() : new Vector3(0, 0.06, 1).normalize()
  const pos = shelfPose.position.clone().addScaledVector(pullDir, pullDist * easeOut(pullK))
  pos.lerp(new Vector3(hold.x, hold.y, hold.z), evenWay(turnK, -pos.z, -hold.z))
  // Shut, it comes to the middle of where it is read; as it opens it moves aside for its other page.
  pos.lerp(new Vector3(read.x * coverK, read.y, read.z - 2.2 * state.covers * (1 - coverK)), nearK)

  const lean = Math.sin(turnK * Math.PI) * (1 - nearK)
  const tilt = new Quaternion().setFromEuler(new Euler(
    -4.5 * DEG * lean + (state.pitch + HELD.pitch * (1 - nearK)) * turnK,
    -metrics.openSign * 14 * DEG * lean + (state.yaw - metrics.spineSide * HELD.yaw * (1 - nearK)) * turnK, 0
  ))
  const quaternion = shelfPose.quaternion.clone().slerp(IDENTITY, turnK)
  if (turnK === 1) quaternion.copy(tilt)
  else quaternion.multiply(tilt)

  return {
    position: pos, quaternion,
    coverAngle: metrics.openSign * Math.PI * coverK,
    // It bows as it swings, and ends flat.
    coverFlex: Math.sin(coverK * Math.PI) * (metrics.kind === 'comic' ? 0.24 : 0.14),
    flatness: coverK
  }
}

/**
 * How far a volume goes to each side of its middle, with its cover where it is: shut, its own width; laid open, one more, at its spine's side.
 * @param {number} half of its width @param {-1 | 1} spineSide @param {number} coverAngle @returns {[number, number]}
 */
export function acrossOf(half, spineSide, coverAngle) {
  const edge = spineSide * half * (1 - 2 * Math.cos(coverAngle))
  return [Math.min(-half, edge), Math.max(half, edge)]
}
