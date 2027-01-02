// Whether a mouse was moved by its hand, or only shook with its table. What comes with the mouse asks here: the controls over
// the shelf and the bar over what is read. Pure but for its clock.

const MOVED = 8 // pixels from where the mouse rested: less is a table that shakes
const RESTS = 700 // milliseconds without moving that make a new place to rest

/** @param {() => number} [now] */
export function createStir(now = () => performance.now()) {
  /** Where the mouse rests. @type {{ x: number, y: number, at: number } | null} */
  let rest = null
  /** And where it was last. @type {{ x: number, y: number } | null} */
  let last = null
  return {
    /** The mouse is here. @param {number} x @param {number} y @returns {boolean} whether that is a movement of the hand */
    moved(x, y) {
      const t = now()
      if (!rest || t - rest.at > RESTS) rest = { ...(last ?? { x, y }), at: t }
      last = { x, y }
      const far = Math.hypot(x - rest.x, y - rest.y)
      if (far > 0) rest.at = t
      if (far < MOVED) return false
      rest = { x, y, at: t }
      return true
    },
    /** What it brought is gone, or it was moved for something else: from here it has to move again. */
    settle() { rest = last && { ...last, at: now() } },
    /** It left the window. */
    left() { last = null }
  }
}
