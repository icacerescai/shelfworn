// One direction per axis, with the same cadence for D-pad and left stick.
const DEAD = 0.55
const DELAY = 360
const INTERVAL = 120

/** Keep reading while a controller is present, and wake when the browser announces one.
 * @param {(time: number) => boolean | void} read
 * @param {{ events?: EventTarget, getPads?: () => ArrayLike<Gamepad | null>, request?: (cb: FrameRequestCallback) => number, cancel?: (id: number) => void }} [environment]
 */
export function watchControllers(read, environment = {}) {
  const events = environment.events ?? window
  const getPads = environment.getPads ?? (() => navigator.getGamepads?.() ?? [])
  const request = environment.request ?? requestAnimationFrame
  const cancel = environment.cancel ?? ((/** @type {number} */ id) => cancelAnimationFrame(id))
  let frame = 0
  let stopped = false
  function stop() {
    stopped = true
    if (frame) cancel(frame)
    events.removeEventListener?.('gamepadconnected', changed)
    events.removeEventListener?.('gamepaddisconnected', changed)
  }
  function tick(/** @type {number} */ time) {
    frame = 0
    if (read(time) === false) return stop()
    if (Array.from(getPads()).some((pad) => pad?.connected)) changed()
  }
  function changed() {
    if (!stopped && !frame) frame = request(tick)
  }
  events.addEventListener?.('gamepadconnected', changed)
  events.addEventListener?.('gamepaddisconnected', changed)
  if (Array.from(getPads()).some((pad) => pad?.connected)) changed()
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
