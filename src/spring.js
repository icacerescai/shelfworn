// How the app moves: every length and pace of what the 3D shelf does is here, and those of the page's own controls are at the
// top of public/style.css. A thing on its way is a spring that never goes past where it goes, and that keeps the speed it had
// when it is sent elsewhere, or let go of by a hand. Pure: node --test can check it.

/**
 * How fast each thing goes to its place, as a spring's own pace: in radians a second. It is nine tenths of the way there after
 * about four parts of it. `view`: from one view or order to another; `step`: along the shelf, by a key or a wheel's notch; `glide`: along
 * it, thrown by a hand; `out`: a case to the hand and back; `lid`: its lid.
 */
export const PACE = { view: 6.2, step: 13, glide: 5, out: 9, lid: 11 }
/** The most places that one throw takes the shelf along. */
export const THROW = 12

/**
 * A critically damped spring, solved exactly, so it does not depend on the frame rate. Pulled
 * somewhere else half way, it bends its path instead of starting again.
 * @param {number} value @param {number} speed @param {number} goal @param {number} dt @param {number} [pace] one of `PACE`
 * @returns {[number, number]} its value and speed after dt seconds
 */
export function pull(value, speed, goal, dt, pace = PACE.view) {
  const d = value - goal
  const b = speed + pace * d
  const decay = Math.exp(-pace * dt)
  return [goal + (d + b * dt) * decay, (speed - pace * b * dt) * decay]
}

/** The same, until it is so near and so slow that nobody sees the rest: then it is there. @param {number} value @param {number} speed @param {number} goal @param {number} dt @param {number} pace @returns {[number, number]} */
export function come(value, speed, goal, dt, pace) {
  if (value === goal) return [goal, 0]
  const [v, s] = pull(value, speed, goal, dt, pace)
  return Math.abs(v - goal) < 0.0008 && Math.abs(s) < 0.02 ? [goal, 0] : [v, s]
}

/**
 * How long one picture's step is, in seconds. A picture that comes late once is a stall, and what moves goes on from where it was
 * seen. Where every picture is late, as on a weak computer, the way keeps to the clock, or it would take as many times longer.
 * @param {number} ms since the picture before @param {number} was how long that one took
 */
export const stepOf = (ms, was) => Math.min(ms, Math.max(50, Math.min(200, was))) / 1000

/** Slower than this, in places a second, a hand that lets go throws nothing: the nearest place is where it goes. */
const THROWN = 1.2
/**
 * Where a shelf let go of comes to rest: where its speed would take it, at a place and not between two. A throw goes one on at least.
 * @param {number} at @param {number} speed places a second @returns {number}
 */
export function restFor(at, speed) {
  const far = Math.max(-THROW, Math.min(THROW, speed / PACE.glide))
  const to = Math.round(at + far)
  if (Math.abs(speed) < THROWN) return Math.round(at)
  return speed > 0 ? Math.max(to, Math.floor(at) + 1) : Math.min(to, Math.ceil(at) - 1)
}

const LATELY = 80 // milliseconds of a movement that tell its speed
const RESTED = 90 // without moving, after which a hand throws nothing
/**
 * How fast a hand goes as it lets go, in pixels a millisecond. A busy phone tells of few places: the last two count then,
 * however long ago the first was. @param {{ x: number, y: number, time: number }[]} trail @param {number} now
 */
export function speedOf(trail, now) {
  const last = trail[trail.length - 1]
  if (trail.length < 2 || now - last.time > RESTED) return { vx: 0, vy: 0 }
  const recent = trail.filter((p) => now - p.time <= LATELY)
  const [first] = recent.length >= 2 ? recent : trail.slice(-2)
  const dt = last.time - first.time
  return dt < 4 ? { vx: 0, vy: 0 } : { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt }
}
