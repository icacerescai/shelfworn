// One direction per axis, with the same cadence for D-pad and left stick.
const DEAD = 0.55
const DELAY = 360
const INTERVAL = 120

/** While there is one, it looks at the buttons first and says whether they are still its own. @type {((pads: ArrayLike<Gamepad | null>) => boolean) | null} */
let keeper = null

/**
 * Keeps the controller from all who watch it until `release`, and calls `skip` at each press. A button that
 * is down at the release is kept until it is let go.
 * @param {() => void} skip @param {Parameters<typeof watchControllers>[1]} [environment]
 * @param {(pads: ArrayLike<Gamepad | null>) => ArrayLike<Gamepad | null>} [of] those whose buttons count
 */
export function holdControllers(skip, environment, of = (pads) => pads) {
  let held = true
  let down = false
  keeper = (pads) => {
    const pressed = Array.from(of(pads)).some((pad) => pad?.buttons.some((button) => button.pressed))
    if (held && pressed && !down) skip()
    down = pressed && (held || down)
    if (!held && !down) keeper = null
    return keeper !== null
  }
  watchControllers(() => false, environment) // it looks though nobody else does yet, and stops once it is all given back
  return {
    release() {
      held = false
      // With nothing down there is nothing left to keep, and whoever reads next is the first to read.
      if (!down) keeper = null
    }
  }
}

/** Keep reading while a controller is present and the page is visible, and wake when either changes.
 * @param {(time: number) => boolean | void} read
 * @param {{ events?: EventTarget, document?: { hidden?: boolean, addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null, getPads?: () => ArrayLike<Gamepad | null>, request?: (cb: FrameRequestCallback) => number, cancel?: (id: number) => void }} [environment]
 */
export function watchControllers(read, environment = {}) {
  const events = environment.events ?? window
  const doc = environment.document === undefined ? (typeof document === 'undefined' ? null : document) : environment.document
  const getPads = environment.getPads ?? (() => navigator.getGamepads?.() ?? [])
  const request = environment.request ?? requestAnimationFrame
  const cancel = environment.cancel ?? ((/** @type {number} */ id) => cancelAnimationFrame(id))
  let frame = 0
  let stopped = false
  const hasPad = () => Array.from(getPads()).some((pad) => pad?.connected)
  let connected = hasPad()
  const active = () => !doc?.hidden
  function pause() {
    if (!frame) return
    cancel(frame)
    frame = 0
  }
  function stop() {
    stopped = true
    pause()
    events.removeEventListener?.('gamepadconnected', connectedPad)
    events.removeEventListener?.('gamepaddisconnected', changed)
    doc?.removeEventListener?.('visibilitychange', wake)
  }
  function tick(/** @type {number} */ time) {
    frame = 0
    if (!active()) return
    if (!keeper?.(getPads()) && read(time) === false) return stop()
    connected = hasPad()
    if (connected && active()) changed()
  }
  function changed() {
    if (!stopped && !frame && active()) frame = request(tick)
  }
  function connectedPad() {
    connected = true
    changed()
  }
  function wake() {
    if (!active()) pause()
    else if (connected || hasPad()) changed()
  }
  events.addEventListener?.('gamepadconnected', connectedPad)
  events.addEventListener?.('gamepaddisconnected', changed)
  doc?.addEventListener?.('visibilitychange', wake)
  if (connected) changed()
  return stop
}

/** Which of up, down, left and right the D-pad or the left stick asks for. @param {readonly boolean[]} buttons @param {readonly number[]} axes */
function directionsOf(buttons, axes) {
  const x = axes[0] ?? 0
  const y = axes[1] ?? 0
  const axisX = Math.abs(x) >= DEAD && Math.abs(x) >= Math.abs(y) ? Math.sign(x) : 0
  const axisY = Math.abs(y) >= DEAD && Math.abs(y) > Math.abs(x) ? Math.sign(y) : 0
  const down = [Boolean(buttons[12]) || axisY < 0, Boolean(buttons[13]) || axisY > 0, Boolean(buttons[14]) || axisX < 0, Boolean(buttons[15]) || axisX > 0]
  // Opposing directions cancel, including when different devices of input disagree.
  if (down[0] && down[1]) down[0] = down[1] = false
  if (down[2] && down[3]) down[2] = down[3] = false
  return down
}

/** @param {Gamepad | null} [there] a pad whose directions of now are not news: each has to be let go first */
export function createDirectionRepeater(there = null) {
  /** @type {Map<number, number>} */
  const due = new Map()
  if (there) directionsOf(there.buttons.map((b) => b.pressed), there.axes).forEach((active, offset) => { if (active) due.set(offset + 12, Infinity) })
  return {
    reset() { due.clear() },
    /** @param {readonly boolean[]} buttons @param {readonly number[]} axes @param {number} time */
    read(buttons, axes, time) {
      /** @type {number[]} */
      const fired = []
      directionsOf(buttons, axes).forEach((active, offset) => {
        const index = offset + 12
        if (!active) return void due.delete(index)
        const next = due.get(index)
        if (next === undefined) { fired.push(index); due.set(index, time + DELAY) }
        else if (time >= next) { fired.push(index); due.set(index, time + INTERVAL) }
      })
      return fired
    }
  }
}

/** L2 and R2 are sliders: down past half way, up near the end of the way back, so that a finger that rests on one presses once. */
const [PRESSED, LET_GO] = [0.5, 0.2]
/** @param {Gamepad['buttons']} buttons @param {readonly boolean[]} was */
const buttonsDown = (buttons, was) => Array.from(buttons, (b, i) => (i !== 6 && i !== 7 ? b.pressed : (b.value || Number(b.pressed)) > (was[i] ? LET_GO : PRESSED)))
const whose = (/** @type {Gamepad | null | undefined} */ pad) => (pad ? `${pad.index}:${pad.id}` : '')

/**
 * Which buttons of the pad are down, and which of them went down since the last reading. One press is one, also when another
 * pad takes over: what that one already holds was pressed before it was listened to.
 * @param {Gamepad | null} [there] a pad whose buttons of now are not news, as the one that opened what starts reading
 */
export function createPresses(there = null) {
  let pad = whose(there)
  let down = there ? buttonsDown(there.buttons, []) : []
  return {
    /** @param {Gamepad | null | undefined} now */
    read(now) {
      const mine = whose(now)
      const next = now ? buttonsDown(now.buttons, mine === pad ? down : []) : []
      // With none before, the press that made the browser tell of it counts.
      const before = mine === pad ? down : pad ? next : []
      ;[pad, down] = [mine, next]
      return { down: next, hit: (/** @type {number} */ i) => Boolean(next[i] && !before[i]) }
    }
  }
}

/** How far the right stick goes before it is a push, where its looking starts, and where it is at rest again: further out
 * than that, as a worn one does not come all the way back. */
const [ENGAGED, STARTS, RESTS] = [0.4, 0.22, 0.3]

/**
 * The right stick. With something in the hand it looks around it, both ways at once. Otherwise up and down it is the volume,
 * by steps with the cadence of the D-pad, unless the push began sideways. When one becomes the other with the stick pushed,
 * it does nothing until it has come back to the middle. Where the views are brought closer, a push that began sideways does that.
 */
export function createRightStick() {
  /** @type {'x' | 'y' | ''} which way the push began */
  let axis = ''
  let [way, due] = [0, 0]
  // Of the reading before: what the stick was for, and whether it was in the middle.
  let [looked, rested] = [false, true]
  let waits = false
  const reset = () => { ;[axis, way, due, waits] = ['', 0, 0, false] }
  return {
    /**
     * @param {number} x @param {number} y @param {number} time @param {boolean} [looks] something is in the hand @param {boolean} [closer] sideways is for how close the view is
     * @returns {{ x: number, y: number, volume: -1 | 0 | 1 }} `x` and `y`: how fast it looks to each side, or the view comes closer, at most 1 together
     */
    read(x, y, time, looks = false, closer = false) {
      const nothing = /** @type {const} */ ({ x: 0, y: 0, volume: 0 })
      const far = Math.max(Math.abs(x), Math.abs(y))
      if (far < RESTS) reset()
      else if (looked !== looks && !rested) waits = true
      ;[looked, rested] = [looks, far < RESTS]
      if (far >= ENGAGED && !axis) axis = Math.abs(x) >= Math.abs(y) ? 'x' : 'y'
      if (waits || !axis) return nothing
      if (looks) {
        const long = Math.hypot(x, y)
        const speed = Math.min(1, Math.max(0, (long - STARTS) / (1 - STARTS)))
        return { x: (x / long) * speed, y: (y / long) * speed, volume: 0 }
      }
      if (axis === 'x') return closer ? { x: Math.sign(x) * Math.max(0, (Math.abs(x) - STARTS) / (1 - STARTS)), y: 0, volume: 0 } : nothing
      // It goes on until it is well back, so that a hand that trembles at the edge pushes once.
      if (axis !== 'y' || Math.abs(y) < (way ? ENGAGED : DEAD)) {
        way = 0
        return nothing
      }
      const to = y < 0 ? 1 : -1
      if (to === way && time < due) return nothing
      due = time + (to === way ? INTERVAL : DELAY)
      way = to
      return { x: 0, y: 0, volume: to }
    }
  }
}

/** The press that is at work now is nobody else's: it is kept from all who watch the pad until it is let go. */
export function spendPress() {
  // Only the one that is listened to: what lies on a second pad would keep the first from all.
  const listened = (/** @type {ArrayLike<Gamepad | null>} */ pads) => [Array.from(pads).find((pad) => pad?.connected) ?? null]
  if (!listened(navigator.getGamepads?.() ?? [])[0]?.buttons.some((button) => button.pressed)) return
  const held = holdControllers(() => {}, undefined, listened)
  requestAnimationFrame(() => held.release())
}

/** What is inside something folded has its place all the same, and cannot take the keys. */
export const isShown = (/** @type {Element} */ e) => e.getClientRects().length > 0 && !e.closest('details:not([open]) > :not(summary)')

/** Moves the focus to the nearest control of `root` that way. @param {HTMLElement} root @param {'up' | 'down' | 'left' | 'right'} direction @returns {boolean} whether there was one */
export function focusNext(root, direction) {
  const items = [...root.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], select:not([disabled]), summary')]
    .filter((e) => e instanceof HTMLElement && isShown(e) && getComputedStyle(e).visibility !== 'hidden')
  if (!items.length) return false
  const current = document.activeElement
  if (!(current instanceof HTMLElement) || !items.includes(current)) {
    ;/** @type {HTMLElement} */ (items[0]).focus()
    return true
  }
  // A box to tick is as wide as its line: by its own small square, what stands in the middle would pass it by.
  const area = (/** @type {Element} */ e) => (e.closest('label') ?? e).getBoundingClientRect()
  const box = area(current)
  const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2]
  const vertical = direction === 'up' || direction === 'down'
  const sign = direction === 'up' || direction === 'left' ? -1 : 1
  const candidates = items.filter((e) => e !== current).map((e) => {
    const r = area(e)
    const dx = r.left + r.width / 2 - cx
    const dy = r.top + r.height / 2 - cy
    const along = (vertical ? dy : dx) * sign
    const overlap = vertical ? Math.max(0, Math.max(box.left - r.right, r.left - box.right)) : Math.max(0, Math.max(box.top - r.bottom, r.top - box.bottom))
    const across = Math.abs(vertical ? dx : dy)
    return { e, along, across, overlap }
  }).filter(({ along }) => along > 3)
  candidates.sort((a, b) => (a.overlap - b.overlap) || (a.along + a.across * 0.2) - (b.along + b.across * 0.2))
  const next = /** @type {HTMLElement | undefined} */ (candidates[0]?.e)
  next?.focus()
  return Boolean(next)
}
