// When the controls show. At rest there is nothing on screen but the discs: they come with the mouse,
// a tap on nothing or a key, and leave by themselves. Pure but for its clock: node --test checks it.

const STAY = 2600 // milliseconds after the last thing that brought them
export const TOUCH_STAY = 4500 // longer on a touchscreen, which cannot hover to keep them open
export const LONGER = 4500 // after a click on nothing, which asks for them
export const FIRST = 9000 // the first time somebody opens it, to find out they are there
const MOVED = 8 // pixels from where the mouse rested: less is a table that shakes
const RESTS = 700 // milliseconds without moving that make a new place to rest

/**
 * @param {{ changed: (shown: boolean) => void, held: () => boolean, now?: () => number, later?: (act: () => void, ms: number) => unknown, forget?: (timer: any) => void }} how
 *   `held`: whether they have to stay: the pointer is on them, something is being dragged, a panel is open
 */
export function createHud({ changed, held, now = () => performance.now(), later = setTimeout, forget = clearTimeout }) {
  let shown = false
  let until = 0
  /** @type {unknown} */
  let timer = null
  /** Where the mouse rests. @type {{ x: number, y: number, at: number } | null} */
  let rest = null
  /** And where it was last. @type {{ x: number, y: number } | null} */
  let last = null

  /** @param {boolean} to */
  function set(to) {
    if (!to) rest = last && { ...last, at: now() }
    if (shown === to) return
    shown = to
    changed(to)
  }
  function wait() {
    forget(timer)
    timer = later(() => {
      if (held()) until = now() + STAY // and when it lets go, as long as ever
      if (now() >= until) set(false)
      else wait()
    }, Math.max(0, until - now()))
  }
  /** They come, or stay for longer. @param {number} [ms] */
  function come(ms = STAY) {
    until = Math.max(until, now() + ms)
    set(true)
    wait()
  }
  function go() {
    until = 0
    forget(timer)
    if (held()) return come()
    set(false)
    if (!last) rest = null
  }

  return {
    shown: () => shown,
    come,
    /** The mouse is here. @param {number} x @param {number} y */
    moved(x, y) {
      const t = now()
      if (!rest || t - rest.at > RESTS) rest = { ...(last ?? { x, y }), at: t }
      last = { x, y }
      const far = Math.hypot(x - rest.x, y - rest.y)
      if (far > 0) rest.at = t
      if (far < MOVED) return
      rest = { x, y, at: t }
      come()
    },
    /** The mouse left the window. */
    left() {
      last = null
      go()
    },
    /** A finger on nothing. @param {number} [ms] */
    tapped: (ms = STAY) => (shown ? go() : come(ms))
  }
}
