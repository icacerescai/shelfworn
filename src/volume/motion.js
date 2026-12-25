// Take-out and opening choreography: off the shelf, turn to face the viewer, open cover to the first pages,
// ending flat and aligned for the reader to take over. Fully interruptible at any instant without snapping.
// Pure math: no WebGL here, so node --test can check it.
import { Euler, Quaternion, Vector3 } from 'three'
import { pull } from '../spring.js'
import { DEG, easeOut } from '../views/pose.js'

/**
 * @typedef {import('../views/pose.js').Pose} Pose
 * @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics
 */

/**
 * @typedef {{
 *   phase: 'shelf' | 'opening' | 'open' | 'closing',
 *   pull: number,
 *   pullSpeed: number,
 *   turn: number,
 *   turnSpeed: number,
 *   cover: number,
 *   coverSpeed: number,
 *   elapsed: number,
 *   covers: number
 * }} OpenState `covers`: 1 when its cover opens, 0 when it is left at its cover, which then is the page itself
 */

/**
 * @typedef {{
 *   position: Vector3,
 *   quaternion: Quaternion,
 *   coverAngle: number,
 *   coverFlex: number,
 *   pageSpread: number,
 *   flatness: number,
 *   readyForReader: boolean,
 *   progress: number
 * }} OpenPose
 */

/**
 * @typedef {{
 *   fov: number,
 *   aspect: number,
 *   singlePage?: boolean,
 *   margin?: number
 * }} ReadingFrame
 */

/** Creates an idle state resting on the shelf. @param {boolean} [covers] whether its cover opens too @returns {OpenState} */
export function createOpenState(covers = true) {
  return {
    phase: 'shelf',
    pull: 0,
    pullSpeed: 0,
    turn: 0,
    turnSpeed: 0,
    cover: 0,
    coverSpeed: 0,
    elapsed: 0,
    covers: covers ? 1 : 0
  }
}

/** Starts (or resumes) taking the volume out and opening it. Safe to call mid-close. @param {OpenState} state */
export function beginOpen(state) {
  state.phase = 'opening'
  return state
}

/** Interrupts opening (or closes an open volume) and returns it smoothly to its shelf pose. @param {OpenState} state */
export function beginClose(state) {
  if (state.phase !== 'shelf') state.phase = 'closing'
  return state
}

/**
 * Advances the spring-driven opening choreography by `dt` seconds.
 * Opening cascades: pull out -> turn upright -> swing cover open to flat.
 * Closing reverses cleanly: cover shuts first so it never clips neighbours on re-entry -> turn -> slide back.
 * @param {OpenState} state
 * @param {number} dt seconds
 * @returns {boolean} true while still moving
 */
export function stepOpen(state, dt) {
  const step = Math.min(0.05, Math.max(0, dt))
  if (step === 0) return state.phase === 'opening' || state.phase === 'closing'
  state.elapsed += step

  // Slightly brisker than default spring rate so taking a volume feels snappy and immediate (under ~0.95s).
  const fast = step * 1.45
  const coverDt = step * 1.35

  if (state.phase === 'opening') {
    const [p, ps] = pull(state.pull, state.pullSpeed, 1, fast)
    state.pull = p
    state.pullSpeed = ps

    // Start turning as soon as it clears the shelf row (~30% pulled out).
    const turnGoal = state.pull > 0.28 ? 1 : 0
    const [t, ts] = pull(state.turn, state.turnSpeed, turnGoal, fast)
    state.turn = t
    state.turnSpeed = ts

    // Open cover once mostly facing the viewer (~62% turned).
    const coverGoal = state.turn > 0.62 ? state.covers : 0
    const [c, cs] = pull(state.cover, state.coverSpeed, coverGoal, coverDt)
    state.cover = c
    state.coverSpeed = cs

    if (
      Math.abs(1 - state.pull) < 0.002 &&
      Math.abs(1 - state.turn) < 0.002 &&
      Math.abs(state.covers - state.cover) < 0.002 &&
      Math.abs(state.coverSpeed) < 0.01
    ) {
      state.pull = state.turn = 1
      state.cover = state.covers
      state.pullSpeed = state.turnSpeed = state.coverSpeed = 0
      state.phase = 'open'
      return false
    }
    return true
  }

  if (state.phase === 'closing') {
    const [c, cs] = pull(state.cover, state.coverSpeed, 0, coverDt * 1.25)
    state.cover = c
    state.coverSpeed = cs

    // Turn back to shelf orientation once cover is mostly shut (< 0.35).
    const turnGoal = state.cover < 0.35 ? 0 : state.turn
    const [t, ts] = pull(state.turn, state.turnSpeed, turnGoal, fast)
    state.turn = t
    state.turnSpeed = ts

    // Slide back into slot once aligned (< 0.35).
    const pullGoal = state.turn < 0.35 ? 0 : state.pull
    const [p, ps] = pull(state.pull, state.pullSpeed, pullGoal, fast)
    state.pull = p
    state.pullSpeed = ps

    if (
      Math.abs(state.pull) < 0.002 &&
      Math.abs(state.turn) < 0.002 &&
      Math.abs(state.cover) < 0.002 &&
      Math.abs(state.pullSpeed) < 0.01
    ) {
      state.pull = state.turn = state.cover = 0
      state.pullSpeed = state.turnSpeed = state.coverSpeed = 0
      state.phase = 'shelf'
      return false
    }
    return true
  }

  return false
}

/**
 * Computes the flat, camera-facing reading distance so the first page (portrait) or open spread (landscape)
 * fills the viewport cleanly without clipping, ready for the 2D reader to take over.
 * @param {VolumeMetrics} metrics
 * @param {ReadingFrame} frame
 * @returns {{ x: number, y: number, z: number, singlePage: boolean }}
 */
export function readingTarget(metrics, { fov, aspect, singlePage, margin = 0.88 }) {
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
  return { x, y: 0, z: -dist, singlePage: single }
}

const IDENTITY = new Quaternion()

/**
 * Evaluates the exact 3D pose and cover angle for a volume during take-out and opening.
 * @param {OpenState} state
 * @param {Pose} shelfPose where the volume rests in the current view
 * @param {VolumeMetrics} metrics
 * @param {ReadingFrame} frame
 * @param {{ pullDistance?: number, pullAxis?: Vector3 }} [options]
 * @returns {OpenPose}
 */
export function evaluateOpenPose(state, shelfPose, metrics, frame, options = {}) {
  const pullK = Math.min(1, Math.max(0, state.pull))
  const turnK = Math.min(1, Math.max(0, state.turn))
  const coverK = Math.min(1, Math.max(0, state.cover))

  const target = readingTarget(metrics, frame)

  // Step 1: pull forward off the shelf cleanly past neighboring volumes before turning.
  const pullDist = options.pullDistance ?? Math.max(10.5, metrics.width * 0.92)
  const pullDir = options.pullAxis ? options.pullAxis.clone().normalize() : new Vector3(0, 0.06, 1).normalize()
  const pulledPos = shelfPose.position.clone().addScaledVector(pullDir, pullDist * easeOut(pullK))

  // Step 2: move to reading center while turning upright & flat facing +Z.
  const centerPos = new Vector3(0, target.y, target.z - 2.2 * state.covers)
  const openPos = new Vector3(target.x, target.y, target.z)

  const pos = pulledPos.lerp(centerPos, turnK)
  // Step 3: as the cover swings open, gently settle to the exact flat reader-handoff position.
  pos.lerp(openPos, coverK)

  // Slight dramatic 3/4 anticipation pitch/yaw during pull, settling smoothly to exact identity (flat facing viewer).
  const anticipation = Math.sin(turnK * Math.PI) * (1 - coverK)
  const handTilt = new Quaternion().setFromEuler(new Euler(-4.5 * DEG * anticipation, -metrics.openSign * 14 * DEG * anticipation, 0))
  const quaternion = shelfPose.quaternion.clone().slerp(IDENTITY, turnK).multiply(handTilt)
  if (coverK > 0.995) quaternion.copy(IDENTITY)

  // Cover opens to 180 degrees (PI radians) around the spine edge so cover & first page end coplanar and flat.
  const coverAngle = metrics.openSign * Math.PI * coverK
  // Subtle organic paper flex during the swing, relaxing to 0 at rest (0 and 1) so the page ends completely flat.
  const coverFlex = Math.sin(coverK * Math.PI) * (metrics.kind === 'comic' ? 0.24 : 0.14)
  const flatness = coverK
  const readyForReader = state.phase === 'open' || (state.phase === 'opening' && pullK > 0.99 && turnK > 0.99 && Math.abs(coverK - state.covers) < 0.01)
  const progress = (pullK + turnK + coverK) / 3

  return {
    position: pos,
    quaternion,
    coverAngle,
    coverFlex,
    pageSpread: coverK,
    flatness,
    readyForReader,
    progress
  }
}
