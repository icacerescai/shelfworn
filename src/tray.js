// The first tray of a case of two discs, which turns about the spine as a page does: with CD 1 it stands half open over the second
// disc, and with CD 2 it lies on the lid, with its list on its back. Pure: node --test checks it.

/** Where it is with each CD in view, in half turns from the spine: 38 degrees, and on the lid. */
export const TURNED = [0.21, 1]
/** How far it comes up from there under a mouse, to say that it turns. */
const LIFT = 0.02
/** Seconds that a whole turn takes, and the shortest way there is. */
const TAKES = { whole: 1.1, least: 0.35 }
/** How near its place it is taken to be there, so that what is written on it can be touched. */
const NEAR = 0.03

/**
 * A way from where a thing is, as fast as it goes, to a place where it rests: it starts and lands gently, and sent elsewhere half way it
 * bends its path. The shortest one with the least jerk. @param {[number, number, number]} from place, speed and push @param {number} to @param {number} takes seconds
 */
function wayTo([x, v, a], to, takes) {
  const [d, w, b] = [to - x, v * takes, a * takes * takes]
  const [c3, c4, c5] = [10 * d - 6 * w - 1.5 * b, -15 * d + 8 * w + 1.5 * b, 6 * d - 3 * w - 0.5 * b]
  /** @param {number} s seconds since then @returns {[number, number, number]} */
  return (s) => {
    const t = Math.min(1, s / takes)
    return t === 1 ? [to, 0, 0] : [
      x + t * (w + t * (b / 2 + t * (c3 + t * (c4 + t * c5)))),
      (w + t * (b + t * (3 * c3 + t * (4 * c4 + t * 5 * c5)))) / takes,
      (b + t * (6 * c3 + t * (12 * c4 + t * 20 * c5))) / (takes * takes)
    ]
  }
}

export function createTray() {
  let [cd, lifted, since, goal] = [0, false, 0, TURNED[0]]
  /** @type {[number, number, number]} */
  let now = [goal, 0, 0]
  /** @type {ReturnType<typeof wayTo> | null} */
  let way = null
  function go(/** @type {boolean} */ still) {
    const to = TURNED[cd] + (lifted ? (cd ? -LIFT : LIFT) : 0)
    if (to === goal && !still) return
    goal = to
    since = 0
    if (still) [now, way] = [[goal, 0, 0], null]
    else way = wayTo(now, goal, Math.max(TAKES.least, (TAKES.whole * Math.abs(goal - now[0])) / (TURNED[1] - TURNED[0])))
  }
  return {
    /** Where it is, in half turns. It goes no farther than the lid. */
    get at() { return Math.max(0, Math.min(1, now[0])) },
    /** The CD that is in view, or will be: 0 or 1. */
    get cd() { return cd },
    /** Whether it is where that CD is seen. */
    get rests() { return Math.abs(now[0] - TURNED[cd]) < NEAR },
    /** @param {number} to 0 or 1 @param {boolean} still at once, for who asks for less motion */
    turn(to, still) {
      if (to === cd && !still) return
      ;[cd, lifted] = [to, false]
      go(still)
    },
    /** @param {boolean} on under a mouse, or no longer @param {boolean} still @returns {boolean} whether that is news */
    lift(on, still) {
      if (on === lifted) return false
      lifted = on
      go(still)
      return true
    },
    /** @param {number} dt seconds @returns {boolean} whether it still goes */
    step(dt) {
      if (!way) return false
      since += dt
      now = way(since)
      if (now[0] === goal && !now[1]) way = null
      return way !== null
    }
  }
}
