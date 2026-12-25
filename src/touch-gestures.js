// Touch gesture state machine for #stage: tap, double-tap, swipe with fling, case orbit,
// first-touch ring seek, 2-finger pinch-to-zoom & pan, tracklist near-miss guard, and edge-cancel safety.
// Pure (no DOM globals): node --test checks every state transition.

export const TAP_SLOP = 12 // CSS px cumulative travel before a touch becomes a drag
export const DOUBLE_TAP_MS = 300
export const DOUBLE_TAP_DIST = 24
export const PINCH_DEADZONE = 8 // CSS px distance delta before pinch starts zooming
export const SECOND_FINGER_GRACE = 120 // ms within which a 2nd finger rolls back finger 1's tentative drag
export const EDGE_GUARD = 24 // CSS px left/right gutter reserved for Android system Back gesture
export const EDGE_COMMIT_DIST = 28
export const EDGE_COMMIT_MS = 120
export const FLING_MIN_V = 0.35 // px/ms minimum release speed for shelf fling
export const FLING_WINDOW_MS = 80

/**
 * @typedef {{ id: number, x: number, y: number, time: number }} TouchSample
 * @typedef {{
 *   chosen: boolean,
 *   opening: boolean,
 *   open: number,
 *   zoom: number,
 *   normal: number,
 *   busy: boolean,
 *   width: number,
 *   height: number,
 *   pull: [number, number],
 *   heavy: [number, number], // how many times farther the finger goes than at normal size, across and down
 *   rows: number
 * }} GestureView
 * @typedef {{
 *   view: () => GestureView,
 *   pick: (x: number, y: number) => number,
 *   onList: (x: number, y: number) => boolean,
 *   trackAt: (x: number, y: number) => number,
 *   onDisc: (x: number, y: number) => number,
 *   onRing: (x: number, y: number) => boolean,
 *   snapshot: () => unknown,
 *   restore: (snap: unknown) => void,
 *   choose: (index: number) => void,
 *   playTrack: (row: number) => void,
 *   playDisc: (disc: number) => void,
 *   toggleLid: () => void,
 *   hudTap: () => void,
 *   onEdge: (y: number) => boolean,
 *   hudBring: () => void,
 *   goToSounding: () => void,
 *   zoomBy: (times: number, nx: number, ny: number) => number, // how much of it was done: it has its limits
 *   zoomNormal: () => void,
 *   moveZoom: (dx: number, dy: number) => void,
 *   orbit: (dx: number, dy: number, dt: number) => void,
 *   stopInertia: () => void,
 *   still?: () => boolean, // the system asks for less motion: no fling
 *   scroll: (amount: number, sideDelta: number, settle: boolean) => void,
 *   ringStart: (x: number, y: number) => void,
 *   ringMove: (x: number, y: number) => void,
 *   ringEnd: (commit: boolean) => void,
 *   dragging: (on: boolean) => void,
 *   wake: () => void
 * }} GestureHooks
 */

/**
 * Normalizes horizontal shelf pull for narrow screens so one thumb swipe across a 360dp phone
 * moves roughly the same number of discs as on a desktop window.
 * @param {number} width viewport CSS width
 */
export const pullScale = (width) => Math.max(1, Math.min(2.2, 720 / Math.max(1, width)))

/**
 * @param {GestureHooks} hooks
 */
export function createTouchGestures(hooks) {
  /** @type {Map<number, { x: number, y: number, startX: number, startY: number, startTime: number }>} */
  const pointers = new Map()
  /** @type {{ x: number, y: number, time: number }[]} */
  let trail = []
  /** @type {{ x: number, y: number, dist: number, zooming: boolean } | null} */
  let pinch = null
  let activeId = /** @type {number | null} */ (null)
  let far = 0
  let lastTime = 0
  let moved = false
  let edge = false
  let edgeDeferred = false
  let ringArmed = false
  let rings = false
  let afterPinch = false
  let snap = /** @type {unknown} */ (null)
  let missedAt = -Infinity
  let missedX = 0
  let missedY = 0

  /** Midpoint and inter-finger distance for the first two active touches. */
  function pair() {
    const [a, b] = [...pointers.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
  }

  function resetSingle() {
    activeId = null
    far = 0
    moved = false
    edge = false
    edgeDeferred = false
    ringArmed = false
    rings = false
    snap = null
    trail = []
  }

  /**
   * Computes pointer velocity (px/ms) over FLING_WINDOW_MS, falling back to the last two samples
   * when a slow phone delivers fewer than two moves in 80 ms. Stops if the finger rested > 90 ms.
   * @param {number} now
   */
  function velocity(now) {
    if (trail.length < 2) return { vx: 0, vy: 0 }
    const last = trail[trail.length - 1]
    if (now - last.time > 90) return { vx: 0, vy: 0 }
    const recent = trail.filter((p) => now - p.time <= FLING_WINDOW_MS)
    const samples = recent.length >= 2 ? recent : trail.slice(-2)
    const first = samples[0]
    const dt = last.time - first.time
    if (dt < 4) return { vx: 0, vy: 0 }
    return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt }
  }

  /** @param {TouchSample} sample */
  function down({ id, x, y, time }) {
    const v = hooks.view()
    pointers.set(id, { x, y, startX: x, startY: y, startTime: time })
    if (pointers.size === 1) {
      resetSingle()
      afterPinch = false
      activeId = id
      lastTime = time
      edge = x < EDGE_GUARD || x > v.width - EDGE_GUARD
      edgeDeferred = edge
      snap = hooks.snapshot()
      trail = [{ x, y, time }]
      if (v.chosen) hooks.stopInertia()
      ringArmed = Boolean(v.chosen && v.opening && v.open > 0.9 && hooks.onRing(x, y))
      return
    }
    // Second (or later) finger enters pinch/pan: roll back tiny tentative 1-finger move.
    if (pointers.size === 2) {
      const first = [...pointers.values()][0]
      if (!pinch && moved && time - first.startTime < SECOND_FINGER_GRACE && far < 24 && snap !== null) {
        hooks.restore(snap)
      }
      if (rings) {
        rings = false
        hooks.ringEnd(false)
      }
      ringArmed = false
      edgeDeferred = false
      hooks.stopInertia()
      const p = pair()
      pinch = { x: p.x, y: p.y, dist: p.dist, zooming: false }
      hooks.dragging(true)
    }
  }

  /** @param {TouchSample} sample */
  function move({ id, x, y, time }) {
    const ptr = pointers.get(id)
    if (!ptr) return
    const v = hooks.view()
    if (pinch) {
      ptr.x = x
      ptr.y = y
      if (pointers.size < 2) return
      const now = pair()
      const scale = now.dist / pinch.dist
      const deltaDist = Math.abs(now.dist - pinch.dist)
      if (!pinch.zooming && deltaDist >= PINCH_DEADZONE) pinch.zooming = true
      if (pinch.zooming && Math.abs(scale - 1) > 0.002) {
        const nx = (now.x / Math.max(1, v.width)) * 2 - 1
        const ny = 1 - (now.y / Math.max(1, v.height)) * 2
        // Two fingers that take the picture along move one after the other. What a limit cut off as the first went is
        // not there to be taken back as the second follows.
        pinch.dist *= hooks.zoomBy(scale, nx, ny)
      }
      const mdx = now.x - pinch.x
      const mdy = now.y - pinch.y
      if ((mdx || mdy) && hooks.view().zoom !== hooks.view().normal) {
        hooks.moveZoom((2 * mdx) / Math.max(1, v.width), (-2 * mdy) / Math.max(1, v.height))
      }
      pinch.x = now.x
      pinch.y = now.y
      hooks.wake()
      return
    }
    if (afterPinch || id !== activeId) return
    const dx = x - ptr.x
    const dy = y - ptr.y
    const dt = Math.max(0.004, (time - lastTime) / 1000)
    ptr.x = x
    ptr.y = y
    lastTime = time
    far += Math.hypot(dx, dy)
    trail.push({ x, y, time })
    if (trail.length > 12) trail.shift()

    // Edge-started drags wait before moving the shelf/case so Android's Back swipe can intercept cleanly.
    if (edgeDeferred) {
      const disp = Math.hypot(x - ptr.startX, y - ptr.startY)
      if (disp < EDGE_COMMIT_DIST && time - ptr.startTime < EDGE_COMMIT_MS) return
      edgeDeferred = false
    }

    if (rings) {
      hooks.ringMove(x, y)
      return
    }
    if (far < TAP_SLOP) return

    // Lock into first-touch ring seek once the finger moves past tap slop from the ring band.
    if (ringArmed) {
      ringArmed = false
      rings = true
      hooks.ringStart(ptr.startX, ptr.startY)
      hooks.ringMove(x, y)
      hooks.dragging(true)
      return
    }

    moved = true
    hooks.dragging(true)
    if (v.chosen) {
      hooks.orbit(dx, dy, dt)
    } else {
      const [across, down] = [(dx * v.pull[0] * pullScale(v.width)) / v.heavy[0], (dy * v.pull[1]) / v.heavy[1]]
      const amount = across + (v.rows ? 0 : down)
      const sideDelta = v.rows ? down : 0
      hooks.scroll(amount, sideDelta, false)
    }
    hooks.wake()
  }

  /** @param {TouchSample} sample */
  function up({ id, x, y, time }) {
    const ptr = pointers.get(id)
    if (!ptr) return
    const rested = time - lastTime > 90
    // A busy page can get a finger's end without its last moves, or with none: where it left is where it went.
    // A slip of a few pixels after its moves is left out: it would look like a finger that slowed down.
    if (!pinch && Math.hypot(x - ptr.x, y - ptr.y) >= (moved || rings ? TAP_SLOP : 1)) move({ id, x, y, time })
    pointers.delete(id)
    if (pinch) {
      if (pointers.size >= 2) {
        const p = pair()
        pinch = { x: p.x, y: p.y, dist: p.dist, zooming: pinch.zooming }
      } else {
        pinch = null
        afterPinch = pointers.size > 0
        hooks.dragging(false)
        if (pointers.size === 0) resetSingle()
      }
      hooks.wake()
      return
    }
    if (afterPinch) {
      if (pointers.size === 0) {
        afterPinch = false
        resetSingle()
      }
      return
    }
    if (id !== activeId) return
    const v = hooks.view()
    const wasRings = rings
    const wasTap = !moved && !wasRings && far < TAP_SLOP
    hooks.dragging(false)

    if (wasRings) {
      resetSingle()
      hooks.ringEnd(true)
      hooks.wake()
      return
    }

    if (moved) {
      if (v.chosen) {
        if (rested) hooks.stopInertia()
      } else {
        // Apply shelf momentum fling on quick flicks, or settle immediately if resting. It takes as many discs at any size.
        const { vx, vy } = velocity(time)
        if (Math.hypot(vx, vy) >= FLING_MIN_V && !hooks.still?.()) {
          const scale = pullScale(v.width)
          const flingMs = 180
          const fdx = vx * flingMs
          const fdy = vy * flingMs
          const amount = Math.max(-4, Math.min(4, fdx * v.pull[0] * scale + (v.rows ? 0 : fdy * v.pull[1])))
          const sideDelta = v.rows ? Math.max(-1.5, Math.min(1.5, fdy * v.pull[1])) : 0
          hooks.scroll(amount, sideDelta, true)
        } else {
          hooks.scroll(0, 0, true)
        }
      }
      resetSingle()
      hooks.wake()
      return
    }

    resetSingle()
    hooks.wake()
    if (!wasTap || v.busy) return

    // The bottom edge is always the controls', with a case under it or not: nobody has to find an empty place.
    const low = hooks.onEdge(y)
    // Tap resolution: tracklist inside open lid MUST NEVER fall through to toggleLid().
    if (!low && v.chosen && v.opening && hooks.onList(x, y)) {
      const row = hooks.trackAt(x, y)
      if (row >= 0) hooks.playTrack(row)
      return
    }
    if (!low && v.chosen && v.opening) {
      const disc = hooks.onDisc(x, y)
      if (disc >= 0) return hooks.playDisc(disc)
    }
    const picked = low ? -1 : hooks.pick(x, y)
    if (picked < 0) {
      const isDouble = time - missedAt < DOUBLE_TAP_MS && Math.hypot(x - missedX, y - missedY) < DOUBLE_TAP_DIST
      missedAt = isDouble ? -Infinity : time
      missedX = x
      missedY = y
      if (isDouble) {
        if (v.zoom !== v.normal) hooks.zoomNormal()
        else hooks.goToSounding()
      } else if (low) hooks.hudBring()
      else hooks.hudTap()
      return
    }
    if (v.chosen) hooks.toggleLid()
    else hooks.choose(picked)
  }

  /** @param {{ id: number }} sample */
  function cancel({ id }) {
    const had = pointers.delete(id)
    if (!had && id !== activeId) return
    if (rings) hooks.ringEnd(false)
    // Revert any edge-started or short cancelled move so OS Back swipe never nudges the shelf or spins a case.
    if ((edge || !moved) && snap !== null) hooks.restore(snap)
    hooks.stopInertia()
    hooks.dragging(false)
    if (pointers.size === 0) {
      pinch = null
      afterPinch = false
      resetSingle()
    } else if (pointers.size === 1 && pinch) {
      pinch = null
      afterPinch = true
    }
    hooks.wake()
  }

  return {
    down,
    move,
    up,
    cancel,
    active: () => pointers.size > 0,
    pinching: () => pinch !== null,
    ringing: () => rings
  }
}
