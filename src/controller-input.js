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
 */
export function holdControllers(skip, environment) {
  let held = true
  let down = false
  keeper = (pads) => {
    const pressed = Array.from(pads).some((pad) => pad?.buttons.some((button) => button.pressed))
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

export function createDirectionRepeater() {
  /** @type {Map<number, number>} */
  const due = new Map()
  return {
    reset() { due.clear() },
    /** @param {readonly boolean[]} buttons @param {readonly number[]} axes @param {number} time */
    read(buttons, axes, time) {
      const x = axes[0] ?? 0
      const y = axes[1] ?? 0
      const axisX = Math.abs(x) >= DEAD && Math.abs(x) >= Math.abs(y) ? Math.sign(x) : 0
      const axisY = Math.abs(y) >= DEAD && Math.abs(y) > Math.abs(x) ? Math.sign(y) : 0
      const down = [Boolean(buttons[12]) || axisY < 0, Boolean(buttons[13]) || axisY > 0, Boolean(buttons[14]) || axisX < 0, Boolean(buttons[15]) || axisX > 0]
      // Opposing directions cancel, including when different devices of input disagree.
      if (down[0] && down[1]) down[0] = down[1] = false
      if (down[2] && down[3]) down[2] = down[3] = false
      /** @type {number[]} */
      const fired = []
      down.forEach((active, offset) => {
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
