// A list that is longer than the lid slides under it: with a finger, which throws it, with a wheel and with the keys. In
// centimetres of the list. Pure: node --test checks it.
import { come, PACE } from './spring.js'

/** How much of the way of a finger past an end is followed, and how far at most. */
const GIVES = 0.35
const PAST = 2.5
/** Slower than this, in centimetres a second, it is a finger's rest and not a throw; and a touch on it is a tap. */
const SLOWEST = 2

/**
 * @param {number} high of the whole list @param {number} page how much of it shows @param {number} [first] where its first song is, under the title @param {{ over: number, under: number }} [ends] what is kept free of a song that is brought into view, for there the list fades
 */
export function createSlide(high, page, first = 0, ends = { over: 1.1, under: 1.5 }) {
  const most = Math.max(0, high - page)
  const within = (/** @type {number} */ at) => Math.max(0, Math.min(most, at))
  let [at, speed, goal, pace, held] = [0, 0, 0, PACE.step, false]
  /** @param {number} to @param {boolean} still at once, for who asks for less motion @param {number} [how] */
  function go(to, still, how = PACE.step) {
    held = false
    pace = how
    goal = within(to)
    if (still) [at, speed] = [goal, 0]
  }
  return {
    get at() { return at },
    get goal() { return goal },
    /** How far down it goes. */
    most,
    /** A finger comes down on it: it stays where it is. @returns {boolean} whether it was going, and so the touch was to stop it */
    hold() {
      const went = Math.abs(speed) > SLOWEST
      // Past an end it goes back whatever holds it, until a finger takes it.
      if (at !== within(at)) return (go(at, false), went)
      ;[speed, goal, held] = [0, at, true]
      return went
    },
    /** It goes with the finger, and past an end only a part of the way. @param {number} by */
    drag(by) {
      const past = at < 0 ? at : at > most ? at - most : 0
      at += past * by > 0 || at + by < 0 || at + by > most ? by * GIVES : by
      at = Math.max(-PAST, Math.min(most + PAST, at))
      goal = at
      held = true
    },
    /** The finger lets go of it, so fast: it goes on, slower and slower. @param {number} fast centimetres a second @param {boolean} still */
    letGo(fast, still) {
      speed = still || Math.abs(fast) < SLOWEST ? 0 : fast
      go(at + speed / PACE.glide, still, PACE.glide)
    },
    /** So much farther than where it is going. @param {number} by @param {boolean} still */
    by: (by, still) => go(goal + by, still),
    /** To a place, or to where a song is in the middle. @param {number} to @param {boolean} still */
    to: go,
    /** @param {{ y: number, height: number }} row */
    middle: (row) => within(row.y + row.height / 2 - page / 2),
    /** Whether a song is whole in view, where it goes. @param {{ y: number, height: number }} row */
    shows: (row) => row.y >= goal - 0.01 && row.y + row.height <= goal + page + 0.01,
    /** Just as far as it takes for a song to be clear of the ends. @param {{ y: number, height: number }} row @param {boolean} still */
    show(row, still) {
      // With the first song, the title over it.
      const [least, highest] = [row.y + row.height + ends.under - page, row.y <= first ? 0 : row.y - ends.over]
      go(Math.max(least, Math.min(highest, goal)), still)
    },
    /** @param {number} dt seconds @returns {boolean} whether it still goes */
    step(dt) {
      if (held || (at === goal && !speed)) return false
      ;[at, speed] = come(at, speed, goal, dt, pace)
      return at !== goal
    }
  }
}
