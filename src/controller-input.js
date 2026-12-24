// One direction per axis, with the same cadence for D-pad and left stick.
const DEAD = 0.55
const DELAY = 360
const INTERVAL = 120

/** Keep reading while a controller is present and the window is visible and focused, and wake when any of those changes.
 * @param {(time: number) => boolean | void} read
 * @param {{ events?: EventTarget, document?: { hidden?: boolean, hasFocus?: () => boolean, addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null, getPads?: () => ArrayLike<Gamepad | null>, request?: (cb: FrameRequestCallback) => number, cancel?: (id: number) => void }} [environment]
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
  const active = () => !doc?.hidden && (doc?.hasFocus ? doc.hasFocus() : true)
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
    events.removeEventListener?.('focus', wake)
    events.removeEventListener?.('blur', pause)
    doc?.removeEventListener?.('visibilitychange', wake)
  }
  function tick(/** @type {number} */ time) {
    frame = 0
    if (!active()) return
    connected = hasPad()
    if (read(time) === false) return stop()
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
    else if (hasPad() || connected) changed()
  }
  events.addEventListener?.('gamepadconnected', connectedPad)
  events.addEventListener?.('gamepaddisconnected', changed)
  events.addEventListener?.('focus', wake)
  events.addEventListener?.('blur', pause)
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
