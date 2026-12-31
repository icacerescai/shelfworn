// How a case that is out of the shelf is turned. Shut, it is for looking at, from all sides. Open, it is a menu: it stays in its
// place, at its front, and no hand moves it.
import { come, PACE } from './spring.js'

/**
 * @typedef {{ yaw: number, pitch: number, dyaw: number, dpitch: number, open: number, opening: boolean, settles: boolean }} Turning
 * `settles`: it was opened, and it is not yet shut and at its front again. A lid that is opened and shut at once leaves it straight too.
 */

/** Neither over nor under: its top and its bottom are seen, and it is never upside down. */
const STEEP = 1.35
/** How it comes to its front as its lid opens: ahead of it, as a volume does of its cover, or from behind the lid would swing past the eye and out of the window. */
const FRONT = PACE.lid * 1.6
/** From here the lid is as good as down, and who takes the case has it in the hand. */
const DOWN = 0.1

/** Whether a hand, a key or a stick turns it now. @param {Pick<Turning, 'opening' | 'settles'>} c */
export const turns = ({ opening, settles }) => !opening && !settles

/** A hand that comes down on it, or that rests before it lets go: it does not go on by itself. On its way to its front it does. @param {Turning} c */
export function stopTurn(c) {
  if (turns(c)) c.dyaw = c.dpitch = 0
}

/**
 * Moves its turn on by `dt` seconds, after its lid.
 * @param {Turning} c @param {number} dt @param {{ held: boolean, still: boolean }} how `held`: a hand has it; `still`: the person asks for less motion
 * @returns {boolean} whether it still moves
 */
export function stepTurn(c, dt, { held, still }) {
  if (c.opening) c.settles = true
  let moves = false
  if (!turns(c)) {
    // The lid and the case are one movement, by the short way: whole turns are not undone.
    c.yaw -= Math.PI * 2 * Math.round(c.yaw / (Math.PI * 2))
    moves = c.yaw !== 0 || c.pitch !== 0
    ;[c.yaw, c.dyaw] = still ? [0, 0] : come(c.yaw, c.dyaw, 0, dt, FRONT)
    ;[c.pitch, c.dpitch] = still ? [0, 0] : come(c.pitch, c.dpitch, 0, dt, FRONT)
    if (!c.opening && c.open < DOWN && !c.yaw && !c.pitch) c.settles = false
  } else if (!still && !held && Math.abs(c.dyaw) + Math.abs(c.dpitch) > 0.002) {
    c.yaw += c.dyaw * dt
    c.pitch += c.dpitch * dt
    c.dyaw *= Math.exp(-3.2 * dt)
    c.dpitch *= Math.exp(-3.2 * dt)
    moves = true
  } else if (!held) c.dyaw = c.dpitch = 0
  c.pitch = Math.max(-STEEP, Math.min(STEEP, c.pitch))
  return moves
}
