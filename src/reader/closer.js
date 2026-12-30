// Going closer to the page, and moving about it. Pure: node --test checks it. What is at (x, y) of the page as it lies is
// seen at ((x - middle) * size + middle + aside).

const { abs, exp, max, min } = Math
export const MOST = 5
const TWICE = 2.3 // how close two taps bring it
const RATE = 16
const FAR = 1e6 // pixels: past the end of any page

/** @typedef {{ left: number, top: number, right: number, bottom: number }} Sides */
/** @param {() => { width: number, height: number, page: Sides, over?: Sides }} view the screen, the pages on it as they lie, and how much of each side something is over: the camera, the telephone's buttons, the bar */
export function createCloser(view) {
  const now = { size: 1, x: 0, y: 0 }
  let goal = { ...now }
  let held = false
  /** The corner it is going to, of a page that may still be coming to its size. @type {{ x: number, y: number } | null} */
  let corner = null

  /** As far aside as there is page to see, clear of what is over the screen, and as near the middle as that lets it when it all fits. @param {typeof now} at */
  function keep(at) {
    const { width, height, page, over = { left: 0, top: 0, right: 0, bottom: 0 } } = view()
    const side = (/** @type {number} */ v, /** @type {number} */ low, /** @type {number} */ high, /** @type {number} */ all, /** @type {number} */ before, /** @type {number} */ after) => {
      const middle = all / 2
      const [a, b] = [(low - middle) * at.size + middle, (high - middle) * at.size + middle]
      const [first, last] = [before - a, all - after - b]
      return first <= last ? min(last, max(first, middle - (a + b) / 2)) : min(first, max(last, v))
    }
    if (at.size <= 1) return { size: at.size, x: 0, y: 0 }
    return { size: at.size, x: side(at.x, page.left, page.right, width, over.left, over.right), y: side(at.y, page.top, page.bottom, height, over.top, over.bottom) }
  }
  /** The same point of the page stays under (x, y). @param {typeof now} from @param {number} size @param {number} x @param {number} y */
  function about(from, size, x, y) {
    const { width, height } = view()
    const times = size / from.size
    return { size, x: x - width / 2 - (x - width / 2 - from.x) * times, y: y - height / 2 - (y - height / 2 - from.y) * times }
  }

  return {
    now,
    closer: () => goal.size > 1.02,
    /** Two fingers: so many times larger, about their middle, which moved by so much. @param {number} times @param {number} x @param {number} y @param {number} dx @param {number} dy */
    pinch(times, x, y, dx, dy) {
      held = true
      corner = null
      const size = min(MOST, max(0.8, now.size * times))
      const to = about(now, size, x, y)
      Object.assign(now, to, { x: to.x + dx, y: to.y + dy })
      goal = keep(now)
    },
    /** One finger, or the mouse. @param {number} dx @param {number} dy */
    drag(dx, dy) {
      held = true
      corner = null
      const to = keep({ size: now.size, x: now.x + dx, y: now.y + dy })
      Object.assign(now, to)
      goal = { ...to }
    },
    /** The hand let go, at so many pixels a second. @param {number} [vx] @param {number} [vy] */
    leave(vx = 0, vy = 0) {
      held = false
      goal = now.size < 1.08 ? { size: 1, x: 0, y: 0 } : keep({ size: now.size, x: now.x + vx * 0.16, y: now.y + vy * 0.16 })
    },
    /** Two taps: close to there, or back. @param {number} x @param {number} y */
    twice(x, y) {
      corner = null
      goal = goal.size > 1.02 ? { size: 1, x: 0, y: 0 } : keep(about(now, TWICE, x, y))
    },
    /** A key, a wheel or a button. @param {number} times @param {number} [x] @param {number} [y] */
    by(times, x = view().width / 2, y = view().height / 2) {
      corner = null
      const size = min(MOST, goal.size * times)
      goal = size < 1.02 ? { size: 1, x: 0, y: 0 } : keep(about(goal, size, x, y))
    },
    /** @param {number} dx @param {number} dy */
    move(dx, dy) {
      corner = null
      goal = keep({ ...goal, x: goal.x + dx, y: goal.y + dy })
    },
    /** What is over the screen went, or the screen changed: no more is left beside the page than there has to be. */
    settle() {
      if (!held) goal = keep(goal)
    },
    /** Whether there is no more of the page to see at that side. @param {number} side 1 at the right, -1 at the left */
    ends: (side) => abs(keep({ ...goal, x: goal.x - side * FAR }).x - goal.x) < 1,
    /** As close as it is, to the corner where another page begins, or where it ends. @param {number} side 1 at the right, -1 at the left @param {number} up 1 at the top, -1 at the bottom */
    toCorner(side, up) {
      corner = { x: -side * FAR, y: up * FAR }
    },
    back(atOnce = false) {
      corner = null
      goal = { size: 1, x: 0, y: 0 }
      if (atOnce) Object.assign(now, goal)
    },
    /** @param {number} dt @param {boolean} [atOnce] less movement was asked for @returns {boolean} whether it still moves */
    step(dt, atOnce = false) {
      if (held) return false
      if (corner) goal = keep({ size: goal.size, ...corner })
      const part = atOnce ? 1 : 1 - exp(-RATE * dt)
      now.size += (goal.size - now.size) * part
      now.x += (goal.x - now.x) * part
      now.y += (goal.y - now.y) * part
      const there = abs(goal.size - now.size) < 0.002 && abs(goal.x - now.x) < 0.3 && abs(goal.y - now.y) < 0.3
      if (there) Object.assign(now, goal)
      return !there
    }
  }
}
