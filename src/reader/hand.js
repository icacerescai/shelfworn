// What fingers and the mouse mean on the open book. Pure: it is told where they are, and says what they do.
//
//   across, from anywhere     a page, held by its edge
//   up or down, on a side     the fore-edge: pages past the thumb
//   a tap on a side           a page at once: a third of the width each
//   a tap in the middle       the bar; two, closer
//   two fingers               closer, and about the page; from then on one finger moves it, and only from the end of the
//                             page a second swipe takes it, as from anywhere
//
// A page can be taken from anywhere, and not only from its edge, because on Android the edge of the screen is "back".

/** @typedef {{ id: number, x: number, y: number, time: number, mouse?: boolean }} Touch */
/**
 * @typedef {{
 *   width: () => number, closer: () => boolean, ends: (side: number) => boolean, ahead: () => number,
 *   take: (way: number, x: number, y: number) => boolean, pull: (x: number, y: number) => void, release: (vx: number) => void,
 *   edge: () => void, slide: (dy: number, speed: number) => void, leaveEdge: () => void,
 *   pinch: (times: number, x: number, y: number, dx: number, dy: number) => void, drag: (dx: number, dy: number) => void, leave: (vx: number, vy: number) => void,
 *   turn: (way: number) => void, twice: (x: number, y: number) => void, bar: () => void
 * }} Does `ends`: closer, whether there is no more of the page to see at that side, 1 the right and -1 the left; `ahead`: which way the next page is, 1 at the right and -1 at the left; speeds are in pixels a second
 */

export const SLOP = 9 // pixels before a touch is not a tap: 4 with a mouse
const SIDE = 1 / 3 // of the width: a tap there turns
export const EDGE = 0.24 // and up or down there is the fore-edge
const TAP = 450 // milliseconds
export const TWICE = 240
const NEAR = 32
const RECENT = 90 // milliseconds of a movement that count for its speed

/** What a tap asks for: the next page, 1, the one before, -1, or, in the middle, the bar, 0. @param {number} x @param {number} width @param {number} ahead at which side the next page is, 1 the right and -1 the left */
export const tapAt = (x, width, ahead) => (x < width * SIDE ? -ahead : x > width * (1 - SIDE) ? ahead : 0)

/** @param {Does} does @param {{ later?: (act: () => void, ms: number) => any, forget?: (timer: any) => void }} [clock] */
export function createHand(does, { later = setTimeout, forget = clearTimeout } = {}) {
  /** @type {Map<number, Touch>} */
  const down = new Map()
  /** @type {'none' | 'pressed' | 'turning' | 'fanning' | 'moving' | 'pinching' | 'spent'} */
  let doing = 'none'
  /** @type {Touch} */
  let began = { id: 0, x: 0, y: 0, time: 0 }
  /** @type {Touch[]} */
  let trail = []
  /** @type {{ x: number, y: number, time: number, timer: any } | null} */
  let tapped = null

  function speed() {
    const last = trail[trail.length - 1]
    // A busy phone tells of few places: the one before counts then, however long ago it was.
    const near = trail.findIndex((p) => last.time - p.time <= RECENT)
    const from = trail[Math.max(0, Math.min(near, trail.length - 2))]
    const dt = Math.max(1, last.time - from.time) / 1000
    return { x: (last.x - from.x) / dt, y: (last.y - from.y) / dt }
  }

  /** Ends what one finger was doing, as if it had not been let go of but taken away. @param {boolean} gone @param {number} [time] */
  function stop(gone, time = 0) {
    const last = trail[trail.length - 1]
    // A hand that stopped before it let go threw nothing.
    const v = gone || !last || time - last.time > RECENT ? { x: 0, y: 0 } : speed()
    if (doing === 'turning') does.release(v.x)
    else if (doing === 'fanning') does.leaveEdge()
    else if (doing === 'moving' || doing === 'pinching') does.leave(doing === 'moving' ? v.x : 0, doing === 'moving' ? v.y : 0)
    doing = 'none'
  }
  const pair = () => {
    const [a, b] = [...down.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.max(12, Math.hypot(a.x - b.x, a.y - b.y)) }
  }
  function forgetTap() {
    if (tapped) forget(tapped.timer)
    tapped = null
  }

  /** @param {Touch} t */
  function tap(t) {
    const to = tapAt(t.x, does.width(), does.ahead())
    if (!does.closer() && to) {
      // At once: nobody waits to see whether another tap comes.
      forgetTap()
      return does.turn(to)
    }
    if (tapped && t.time - tapped.time < TWICE + 60 && Math.hypot(t.x - tapped.x, t.y - tapped.y) < NEAR) {
      forgetTap()
      return does.twice(t.x, t.y)
    }
    forgetTap()
    tapped = { x: t.x, y: t.y, time: t.time, timer: later(() => {
      tapped = null
      does.bar()
    }, TWICE) }
  }

  return {
    doing: () => doing,
    /** @param {Touch} t */
    down(t) {
      if (down.size >= 2) return
      down.set(t.id, t)
      if (down.size === 2) {
        stop(true)
        forgetTap()
        doing = 'pinching'
        return
      }
      began = t
      trail = [t]
      doing = 'pressed'
    },
    /** @param {Touch} t */
    move(t) {
      const was = down.get(t.id)
      if (!was) return
      if (doing === 'pinching') {
        const before = pair()
        down.set(t.id, t)
        const after = pair()
        return does.pinch(after.apart / before.apart, before.x, before.y, after.x - before.x, after.y - before.y)
      }
      down.set(t.id, t)
      trail.push(t)
      while (trail.length > 2 && t.time - trail[1].time > RECENT * 2) trail.shift()
      const [dx, dy] = [t.x - began.x, t.y - began.y]
      if (doing === 'pressed') {
        if (Math.hypot(dx, dy) < (t.mouse ? 4 : SLOP)) return
        forgetTap()
        const across = began.x / does.width()
        if (does.closer() && !(Math.abs(dx) > Math.abs(dy) * 1.5 && does.ends(dx > 0 ? -1 : 1))) doing = 'moving'
        else if (Math.abs(dx) >= Math.abs(dy)) doing = does.take(dx > 0 === does.ahead() > 0 ? -1 : 1, began.x, began.y) ? 'turning' : 'spent'
        else if (across < EDGE || across > 1 - EDGE) {
          doing = 'fanning'
          does.edge()
        } else doing = 'spent'
      }
      if (doing === 'turning') does.pull(t.x, t.y)
      else if (doing === 'fanning') does.slide(t.y - was.y, Math.abs(speed().y))
      else if (doing === 'moving') does.drag(t.x - was.x, t.y - was.y)
    },
    /** @param {Touch} t */
    up(t) {
      if (!down.delete(t.id)) return
      if (doing === 'pinching') {
        // The finger that stays goes on moving the page, and what it does is not a tap.
        const [left] = down.values()
        stop(true)
        if (left && does.closer()) {
          began = { ...left, time: t.time }
          trail = [began]
          doing = 'moving'
        } else doing = 'spent'
        return
      }
      if (down.size) return
      const short = t.time - began.time < TAP
      if (doing === 'pressed') {
        doing = 'none'
        if (short) tap(t)
      } else stop(false, t.time)
    },
    /** The system took the finger away: nothing it did counts. @param {number} id */
    cancel(id) {
      if (!down.delete(id)) return
      stop(true)
      down.clear()
    }
  }
}

/**
 * How many openings a movement along the fore-edge is worth. Slowly, one for each centimetre or so, to find a page; fast,
 * as many as take the whole book in a couple of slides. Never more in a time than are let by.
 * @param {number} dy pixels @param {number} speed pixels a second @param {{ height: number, count: number, most: number }} book
 */
export function pagesFor(dy, speed, { height, count, most }) {
  const slow = 1 / 26
  const fast = Math.max(slow, count / (height * 1.3))
  const how = Math.min(1, Math.max(0, (speed - 120) / 1100))
  const each = slow + (fast - slow) * how * how * (3 - 2 * how)
  return dy * Math.min(each, most / Math.max(1, speed))
}
