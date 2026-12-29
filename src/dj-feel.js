// Pure motion, visual feel and haptic tick model for scratching a spinning disc on mouse and touch.
// Zero DOM or WebGL dependencies: node --test verifies every rule, including frame-rate independence.

export const TURN = Math.PI * 2
/** One full clockwise turn = 1.8 s of music (33 1/3 RPM, vinyl & CDJ standard). */
export const SECONDS_PER_TURN = 1.8
/** Radians per second at normal 1x forward playback. */
export const NOMINAL_SPEED = TURN / SECONDS_PER_TURN
/** Maximum signed scratch/flick rate, as a multiple of NOMINAL_SPEED. */
export const MAX_RATE = 8
/** Exponential brake time constant when a still hand catches a spinning disc (seconds). */
export const TAU_BRAKE = 0.024
/** Exponential spin-up / catch-up time constant inside the platter catch band (seconds). */
export const TAU_UP = 0.075
/** Exponential slipmat coast time constant for fast flicks, backspins and paused free-spin (seconds). */
export const TAU_COAST = 0.32
/** Lower and upper bounds of the platter catch band, in multiples of NOMINAL_SPEED. */
export const CATCH_LOW_RATE = -0.25
export const CATCH_HIGH_RATE = 1.6
/** Speed below which a braked disc clamps cleanly to 0 (rad/s). */
export const STOP_SPEED = 0.03
/** Angular deadband on initial touch before angle-lock takes over from touch-brake (rad). */
export const GRAB_DEADBAND = 0.006
/** Sub-pixel touch jitter ignored while a finger rests on the disc (rad). */
export const JITTER_RAD = 0.0035
/** Exponential time constant for smoothing reported hand angular velocity (seconds). */
export const TAU_VEL = 0.018
/** Half of how long the hand may rest and still be in the same stroke (ms). */
export const VEL_WINDOW_MS = 45
/** How long before the lift its speed is measured (ms). */
export const RELEASE_WINDOW_MS = 60
/** Rest before the lift from which the disc is not thrown (ms). */
export const RELEASE_STILL_MS = 50
/** Normalized disc radii (0 = centre, 1 = outer rim). */
export const CENTRE_SHIELD = 0.06
export const HUB_RADIUS = 0.16
export const INNER_RADIUS = 0.36
/** Visual feel thresholds and limits. */
export const BLUR_START_RATE = 1.8
export const BLUR_FULL_RATE = 6.5
export const MAX_BLUR_RAD = 0.14
export const MAX_CASE_TILT = 0.021 // ~1.2 degrees
export const MAX_CASE_SINK = 0.04 // 0.4 mm in Shelfworn centimetre units
export const CASE_SPRING_PRESS = 14
export const CASE_SPRING_RELEASE = 9
/** Android haptic tick tuning. */
export const HAPTIC_CATCH_MS = 6
export const HAPTIC_REVERSE_MS = 8
export const HAPTIC_GAP_MS = 55
export const REVERSAL_MIN_ARC = 0.04

/** Converts signed disc rotation (radians, clockwise positive) to signed music seconds. @param {number} radians */
export const radiansToSeconds = (radians) => (radians / TURN) * SECONDS_PER_TURN

/** Converts signed music seconds to signed disc rotation (radians). @param {number} seconds */
export const secondsToRadians = (seconds) => (seconds / SECONDS_PER_TURN) * TURN

/** Wraps an angular delta into (-pi, pi]. @param {number} delta */
export function wrapDelta(delta) {
  let d = (delta + Math.PI) % TURN
  if (d <= 0) d += TURN
  return d - Math.PI
}

/** Smooth Hermite interpolation in [0, 1]. @param {number} edge0 @param {number} edge1 @param {number} x */
export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Converts normalized disc coordinates (x right, y up, radius 1 at disc rim) into Shelfworn's
 * clockwise-from-top angle and normalized radius.
 * @param {number} x @param {number} y @returns {{ angle: number, radius: number, x: number, y: number }}
 */
export function discPoint(x, y) {
  return { angle: Math.atan2(x, y), radius: Math.hypot(x, y), x, y }
}

/**
 * Angular leverage gain across the disc radius: 1:1 on the playable face (r >= 0.36), smoothly
 * damped near the inner ring (0.16..0.36), and shielded to 0 right across the spindle centre.
 * @param {number} radius
 */
export function radialGain(radius) {
  if (radius >= INNER_RADIUS) return 1
  if (radius <= CENTRE_SHIELD) return 0
  if (radius < HUB_RADIUS) return 0.35 * smoothstep(CENTRE_SHIELD, HUB_RADIUS, radius)
  return 0.35 + 0.65 * smoothstep(HUB_RADIUS, INNER_RADIUS, radius)
}

/**
 * Exact critically-damped spring step (frame-rate independent), matching src/spring.js.
 * @param {number} value @param {number} speed @param {number} goal @param {number} rate @param {number} dt
 * @returns {[number, number]}
 */
export function springStep(value, speed, goal, rate, dt) {
  if (dt <= 0) return [value, speed]
  const d = value - goal
  const b = speed + rate * d
  const decay = Math.exp(-rate * dt)
  return [goal + (d + b * dt) * decay, (speed - rate * b * dt) * decay]
}

/**
 * Exact analytic exponential relaxation of angular speed `speed` toward `target` over `dt` seconds
 * with time constant `tau`, returning both the new speed and the exact integrated angle delta.
 * @param {number} speed @param {number} target @param {number} tau @param {number} dt
 * @returns {{ speed: number, delta: number }}
 */
function expStep(speed, target, tau, dt) {
  if (dt <= 0) return { speed, delta: 0 }
  const decay = Math.exp(-dt / tau)
  const diff = speed - target
  const next = target + diff * decay
  const delta = target * dt + diff * tau * (1 - decay)
  return { speed: next, delta }
}

/**
 * Piecewise-analytic two-regime free-spin step (frame-rate independent to machine precision).
 * Outside the platter catch band [low, high], the disc coasts with low slipmat friction (TAU_COAST);
 * once it crosses into the catch band, platter torque catches it smoothly with TAU_UP.
 * @param {number} speed @param {number} target @param {number} dt
 * @param {{ tauUp: number, tauCoast: number, nominalSpeed: number }} cfg
 * @returns {{ speed: number, delta: number }}
 */
export function freeSpinStep(speed, target, dt, cfg) {
  if (dt <= 0) return { speed, delta: 0 }
  const { tauUp, tauCoast, nominalSpeed } = cfg
  // When paused (target == 0), coast naturally to a halt under bearing/slip drag.
  if (Math.abs(target) < 1e-6) {
    const out = expStep(speed, 0, tauCoast, dt)
    return { speed: Math.abs(out.speed) < STOP_SPEED * 0.25 ? 0 : out.speed, delta: out.delta }
  }
  const low = CATCH_LOW_RATE * nominalSpeed
  const high = CATCH_HIGH_RATE * nominalSpeed
  let w = speed
  let rem = dt
  let delta = 0

  // Backspin coast approaching the lower edge of the catch band from below.
  if (w < low && target > low) {
    const tCross = tauCoast * Math.log((target - w) / (target - low))
    if (rem <= tCross) {
      const s = expStep(w, target, tauCoast, rem)
      return { speed: s.speed, delta: s.delta }
    }
    const s = expStep(w, target, tauCoast, tCross)
    delta += s.delta
    w = low
    rem -= tCross
  } else if (w > high && target < high) {
    // Fast forward flick coasting down toward the upper edge of the catch band.
    const tCross = tauCoast * Math.log((w - target) / (high - target))
    if (rem <= tCross) {
      const s = expStep(w, target, tauCoast, rem)
      return { speed: s.speed, delta: s.delta }
    }
    const s = expStep(w, target, tauCoast, tCross)
    delta += s.delta
    w = high
    rem -= tCross
  }

  const s = expStep(w, target, tauUp, rem)
  delta += s.delta
  const settled = Math.abs(s.speed - target) < 1e-6 * nominalSpeed ? target : s.speed
  return { speed: settled, delta }
}

/**
 * Pure haptic tick gate for Android: fires a crisp catch tick on grabbing a moving disc, and a
 * short reversal tick when active dragging reverses direction after a real excursion.
 * @param {{ vibrate?: ((ms: number) => unknown) | null, still?: () => boolean }} [how]
 */
export function createReversalHaptics({ vibrate = null, still = () => false } = {}) {
  let lastTickAt = -Infinity
  /** @type {-1 | 0 | 1} */
  let dir = 0
  let arcSinceDir = 0

  /** @param {number} ms @param {number} atMs */
  function fire(ms, atMs) {
    if (still() || atMs - lastTickAt < HAPTIC_GAP_MS) return false
    lastTickAt = atMs
    vibrate?.(ms)
    return true
  }

  return {
    /** Called when a finger lands on the disc. @param {number} currentRate @param {number} atMs @returns {'catch' | null} */
    onGrab(currentRate, atMs) {
      dir = 0
      arcSinceDir = 0
      if (Math.abs(currentRate) > 0.15 && fire(HAPTIC_CATCH_MS, atMs)) return 'catch'
      return null
    },
    /** Called on each hand-driven angular delta while grabbed. @param {number} deltaAngle @param {number} atMs @returns {'reverse' | null} */
    onMove(deltaAngle, atMs) {
      if (Math.abs(deltaAngle) < JITTER_RAD) return null
      /** @type {-1 | 1} */
      const nextDir = deltaAngle > 0 ? 1 : -1
      if (dir === 0) {
        dir = nextDir
        arcSinceDir = Math.abs(deltaAngle)
        return null
      }
      if (nextDir === dir) {
        arcSinceDir += Math.abs(deltaAngle)
        return null
      }
      // Direction changed: only tick if the prior stroke covered a real arc.
      const crossed = arcSinceDir >= REVERSAL_MIN_ARC
      dir = nextDir
      arcSinceDir = Math.abs(deltaAngle)
      if (crossed && fire(HAPTIC_REVERSE_MS, atMs)) return 'reverse'
      return null
    },
    /** Resets stroke tracking on release. */
    onRelease() {
      dir = 0
      arcSinceDir = 0
    }
  }
}

/**
 * @typedef {{
 *   grab?: () => void,
 *   turn?: (deltaSeconds: number, atMilliseconds: number) => void,
 *   release?: (still: boolean, rate: number) => void
 * }} DeckContract
 * @typedef {{
 *   playing?: boolean,
 *   angle?: number,
 *   speed?: number,
 *   secondsPerTurn?: number,
 *   tauBrake?: number,
 *   tauUp?: number,
 *   tauCoast?: number,
 *   maxRate?: number,
 *   deck?: DeckContract | null,
 *   vibrate?: ((ms: number) => unknown) | null,
 *   still?: () => boolean
 * }} TurntableOptions
 * @typedef {{
 *   angle: number,
 *   speed: number,
 *   rate: number,
 *   grabbing: boolean,
 *   phase: 'steady' | 'braking' | 'scratching' | 'coasting' | 'catching' | 'stopped',
 *   blur: number,
 *   blurAngle: number,
 *   shine: number,
 *   caseTiltX: number,
 *   caseTiltY: number,
 *   caseSink: number
 * }} TurntableState
 */

/**
 * Pure frame-rate-independent DJ disc motion & visual-feel engine.
 * Hand angle & time go in; disc angle, speed, visual sheen/blur/case-yield and contract callbacks come out.
 * @param {TurntableOptions} [options]
 */
export function createTurntable(options = {}) {
  const secondsPerTurn = options.secondsPerTurn ?? SECONDS_PER_TURN
  const nominalSpeed = TURN / secondsPerTurn
  const tauBrake = options.tauBrake ?? TAU_BRAKE
  const tauUp = options.tauUp ?? TAU_UP
  const tauCoast = options.tauCoast ?? TAU_COAST
  const maxRate = options.maxRate ?? MAX_RATE
  const maxSpeed = maxRate * nominalSpeed
  const deck = options.deck ?? null
  const haptics = createReversalHaptics({ vibrate: options.vibrate, still: options.still })

  let playing = options.playing ?? true
  let angle = options.angle ?? 0
  let speed = options.speed ?? (playing ? nominalSpeed : 0)
  let grabbing = false
  let locked = false
  let lastHandAngle = 0
  let lastMoveMs = 0
  let lastStepMs = 0
  /** @type {{ angle: number, time: number }[]} */
  let samples = []
  /** Current normalized touch coordinates on the disc for case yield. */
  let touchX = 0
  let touchY = 0
  let tiltX = 0
  let tiltXV = 0
  let tiltY = 0
  let tiltYV = 0
  let sink = 0
  let sinkV = 0

  const toSeconds = (/** @type {number} */ rad) => (rad / TURN) * secondsPerTurn
  const clampSpeed = (/** @type {number} */ w) => Math.max(-maxSpeed, Math.min(maxSpeed, w))
  const targetSpeed = () => (playing ? nominalSpeed : 0)

  /**
   * How fast the hand went as it lifted, or 0 if it had stopped. A telephone puts several places of a finger in one event, with
   * the time of the first and the last place: that place is of a moment before the next event, or before the lift.
   * @param {number} atMs
   */
  function releaseVelocity(atMs) {
    if (!locked || samples.length < 2) return 0
    const last = samples.length - 1
    let longest = 0
    let i = last
    do {
      i--
      longest = Math.max(longest, samples[i + 1].time - samples[i].time)
    } while (i > 0 && atMs - samples[i + 1].time < RELEASE_WINDOW_MS)
    // With events that far apart, that long without one is no rest yet.
    if (atMs - lastMoveMs >= Math.max(RELEASE_STILL_MS, 1.5 * longest)) return 0
    const seconds = (atMs - samples[i + 1].time) / 1000
    return clampSpeed(seconds < 0.002 ? speed : (samples[last].angle - samples[i].angle) / seconds)
  }

  /** @returns {TurntableState['phase']} */
  function phaseOf() {
    if (grabbing) return locked ? 'scratching' : 'braking'
    const target = targetSpeed()
    if (Math.abs(speed - target) < 0.002 * nominalSpeed) return playing ? 'steady' : 'stopped'
    if (!playing) return 'coasting'
    const r = speed / nominalSpeed
    return r < CATCH_LOW_RATE || r > CATCH_HIGH_RATE ? 'coasting' : 'catching'
  }

  /** @returns {TurntableState} */
  function state() {
    const rate = speed / nominalSpeed
    const blur = smoothstep(BLUR_START_RATE, BLUR_FULL_RATE, Math.abs(rate))
    return {
      angle,
      speed,
      rate,
      grabbing,
      phase: phaseOf(),
      blur,
      blurAngle: blur * MAX_BLUR_RAD * Math.sign(speed || 1),
      shine: Math.tanh(rate / 3.5),
      caseTiltX: tiltX,
      caseTiltY: tiltY,
      caseSink: sink
    }
  }

  /**
   * Begins grabbing the disc at a hand angle & normalized radius.
   * Rejects grabs inside the central spindle hole (r < HUB_RADIUS).
   * @param {{ angle: number, radius?: number, x?: number, y?: number, atMs: number }} input
   * @returns {{ accepted: boolean, haptic: 'catch' | null }}
   */
  function grab(input) {
    const radius = input.radius ?? 0.7
    if (radius < HUB_RADIUS) return { accepted: false, haptic: null }
    const haptic = haptics.onGrab(speed / nominalSpeed, input.atMs)
    grabbing = true
    locked = Math.abs(speed) <= STOP_SPEED
    lastHandAngle = input.angle
    lastMoveMs = input.atMs
    lastStepMs = input.atMs
    touchX = input.x ?? Math.sin(input.angle) * Math.min(1, radius)
    touchY = input.y ?? Math.cos(input.angle) * Math.min(1, radius)
    samples = [{ angle, time: input.atMs }]
    deck?.grab?.()
    return { accepted: true, haptic }
  }

  /**
   * Moves the hand across the disc while grabbed.
   * @param {{ angle: number, radius?: number, x?: number, y?: number, atMs: number }} input
   * @returns {{ deltaAngle: number, deltaSeconds: number, speed: number, rate: number, haptic: 'reverse' | null }}
   */
  function move(input) {
    if (!grabbing) return { deltaAngle: 0, deltaSeconds: 0, speed, rate: speed / nominalSpeed, haptic: null }
    const radius = input.radius ?? 0.7
    touchX = input.x ?? Math.sin(input.angle) * Math.min(1, radius)
    touchY = input.y ?? Math.cos(input.angle) * Math.min(1, radius)

    const gain = radialGain(radius)
    if (gain === 0) {
      // Crossing the spindle centre: keep reference angle current so exiting the hub never jumps by pi.
      lastHandAngle = input.angle
      return { deltaAngle: 0, deltaSeconds: 0, speed, rate: speed / nominalSpeed, haptic: null }
    }

    const rawDelta = wrapDelta(input.angle - lastHandAngle)
    const guarded = radius < 0.22 ? Math.max(-0.75, Math.min(0.75, rawDelta)) : rawDelta
    const scaled = guarded * gain

    if (!locked) {
      if (Math.abs(scaled) < GRAB_DEADBAND) {
        return { deltaAngle: 0, deltaSeconds: 0, speed, rate: speed / nominalSpeed, haptic: null }
      }
      locked = true
    } else if (Math.abs(scaled) < JITTER_RAD) {
      // Keep lastHandAngle unconsumed so steady slow drags at 120-240 Hz accumulate without loss,
      // while symmetric sub-pixel tremor around a still finger stays cleanly at 0.
      return { deltaAngle: 0, deltaSeconds: 0, speed, rate: speed / nominalSpeed, haptic: null }
    }

    lastHandAngle = input.angle
    const gapMs = Math.max(0, input.atMs - lastMoveMs)
    if (gapMs > VEL_WINDOW_MS * 2) {
      // Starting a fresh stroke after pausing on the disc: reset the velocity window so old idle time
      // does not dilute a subsequent flick.
      samples = [{ angle, time: input.atMs }]
      speed = 0
    }
    const dtSec = gapMs / 1000
    angle += scaled
    if (dtSec > 0.0005 && gapMs <= VEL_WINDOW_MS * 2) {
      const inst = clampSpeed(scaled / dtSec)
      const alpha = 1 - Math.exp(-dtSec / TAU_VEL)
      speed = clampSpeed(speed + (inst - speed) * alpha)
    }
    lastMoveMs = input.atMs
    samples.push({ angle, time: input.atMs })
    while (samples.length > 24 || (samples.length > 2 && input.atMs - samples[0].time > VEL_WINDOW_MS * 2)) {
      samples.shift()
    }

    const deltaSeconds = toSeconds(scaled)
    deck?.turn?.(deltaSeconds, input.atMs)
    const haptic = haptics.onMove(scaled, input.atMs)
    return { deltaAngle: scaled, deltaSeconds, speed, rate: speed / nominalSpeed, haptic }
  }

  /**
   * Releases the disc. With `flick: false` (e.g., two-finger cancel), drops cleanly with zero throw.
   * @param {number} atMs @param {{ flick?: boolean }} [opts]
   */
  function release(atMs, { flick = true } = {}) {
    if (!grabbing) return state()
    const thrown = flick && locked
    if (flick) {
      if (locked) speed = releaseVelocity(atMs)
    } else if (locked) {
      speed = 0
    }
    grabbing = false
    locked = false
    samples = []
    haptics.onRelease()
    deck?.release?.(!flick, thrown ? speed / nominalSpeed : 0)
    return state()
  }

  /**
   * Advances disc angle, speed and jewel-case spring by `dt` seconds (frame-rate independent).
   * @param {number} dt seconds @param {number} [atMs] optional wall timestamp for contract & idle decay
   * @returns {TurntableState}
   */
  function step(dt, atMs) {
    if (dt > 0) {
      const nowMs = atMs ?? lastStepMs + dt * 1000
      lastStepMs = nowMs

      if (grabbing) {
        if (!locked) {
          // Exponential touch-brake while finger rests without dragging.
          const braked = expStep(speed, 0, tauBrake, dt)
          angle += braked.delta
          speed = Math.abs(braked.speed) < STOP_SPEED ? 0 : braked.speed
          if (Math.abs(braked.delta) > 0) deck?.turn?.(toSeconds(braked.delta), nowMs)
          samples = [{ angle, time: nowMs }]
          lastMoveMs = nowMs
          if (speed === 0) locked = true
        } else if (nowMs - lastMoveMs > 30) {
          // Hand is held still on the disc: decay displayed/visual speed smoothly to 0.
          const decay = Math.exp(-dt / TAU_VEL)
          speed = Math.abs(speed * decay) < STOP_SPEED ? 0 : speed * decay
        }
      } else {
        const next = freeSpinStep(speed, targetSpeed(), dt, { tauUp, tauCoast, nominalSpeed })
        angle += next.delta
        speed = next.speed
      }

      // Subtle jewel-case yield under the fingertip (exact critically-damped spring).
      const goalTiltX = grabbing ? -Math.max(-1, Math.min(1, touchY)) * MAX_CASE_TILT : 0
      const goalTiltY = grabbing ? Math.max(-1, Math.min(1, touchX)) * MAX_CASE_TILT : 0
      const goalSink = grabbing ? MAX_CASE_SINK : 0
      const springRate = grabbing ? CASE_SPRING_PRESS : CASE_SPRING_RELEASE
      ;[tiltX, tiltXV] = springStep(tiltX, tiltXV, goalTiltX, springRate, dt)
      ;[tiltY, tiltYV] = springStep(tiltY, tiltYV, goalTiltY, springRate, dt)
      ;[sink, sinkV] = springStep(sink, sinkV, goalSink, springRate, dt)
    }
    return state()
  }

  /** Sets whether the deck is playing or paused. @param {boolean} isPlaying */
  function setPlaying(isPlaying) {
    playing = isPlaying
  }

  /**
   * Reconciles external playback position/rate reported by the audio side when not grabbed.
   * @param {number} positionSeconds @param {number} rate
   */
  function sync(positionSeconds, rate) {
    if (grabbing) return
    angle = (positionSeconds / secondsPerTurn) * TURN
    speed = clampSpeed(rate * nominalSpeed)
  }

  return { grab, move, release, cancel: (/** @type {number} */ atMs) => release(atMs, { flick: false }), step, state, setPlaying, sync }
}

/**
 * Pure pointer & multi-touch arbiter connecting mouse/touch events to `createTurntable`:
 * - Single pointer starting on the disc (r in [HUB_RADIUS, 1]) scratches the disc.
 * - Single pointer starting anywhere outside the disc routes to `onOrbit(dx, dy, dt)`.
 * - A second finger arriving mid-scratch cancels the scratch cleanly (no flick) and hands off to
 *   `onPinch(scale, dx, dy)` until all fingers lift.
 * @param {{
 *   turntable: ReturnType<typeof createTurntable>,
 *   projectToDisc: (x: number, y: number) => { x: number, y: number, onDisc: boolean } | null,
 *   onOrbit?: (dx: number, dy: number, dt: number) => void,
 *   onPinch?: (scale: number, dx: number, dy: number) => void,
 *   onTapDisc?: (x: number, y: number) => void,
 *   tapSlop?: number
 * }} hooks
 */
export function createDiscPointer(hooks) {
  const tapSlop = hooks.tapSlop ?? 12
  /** @type {Map<number, { x: number, y: number, startX: number, startY: number, time: number }>} */
  const pointers = new Map()
  /** @type {'idle' | 'disc' | 'orbit' | 'pinch'} */
  let mode = 'idle'
  let activeId = /** @type {number | null} */ (null)
  let travel = 0
  let afterPinch = false
  let pinchDist = 1
  let pinchX = 0
  let pinchY = 0

  function pair() {
    const [a, b] = [...pointers.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
  }

  /** @param {{ id: number, x: number, y: number, time: number }} e */
  function down(e) {
    pointers.set(e.id, { x: e.x, y: e.y, startX: e.x, startY: e.y, time: e.time })
    if (pointers.size === 1) {
      afterPinch = false
      activeId = e.id
      travel = 0
      const hit = hooks.projectToDisc(e.x, e.y)
      if (hit && hit.onDisc) {
        const pt = discPoint(hit.x, hit.y)
        if (hooks.turntable.grab({ ...pt, atMs: e.time }).accepted) {
          mode = 'disc'
          return mode
        }
      }
      mode = 'orbit'
      return mode
    }
    if (pointers.size === 2) {
      // Two fingers: cancel any active disc scratch cleanly without flick and hand off to pinch/pan.
      if (mode === 'disc') hooks.turntable.cancel(e.time)
      mode = 'pinch'
      const p = pair()
      pinchDist = p.dist
      pinchX = p.x
      pinchY = p.y
    }
    return mode
  }

  /** @param {{ id: number, x: number, y: number, time: number }} e */
  function move(e) {
    const ptr = pointers.get(e.id)
    if (!ptr) return mode
    const dx = e.x - ptr.x
    const dy = e.y - ptr.y
    const dt = Math.max(0.001, (e.time - ptr.time) / 1000)
    ptr.x = e.x
    ptr.y = e.y
    ptr.time = e.time

    if (mode === 'pinch') {
      if (pointers.size < 2) return mode
      const p = pair()
      const scale = p.dist / pinchDist
      hooks.onPinch?.(scale, p.x - pinchX, p.y - pinchY)
      pinchDist = p.dist
      pinchX = p.x
      pinchY = p.y
      return mode
    }
    if (afterPinch || e.id !== activeId) return mode

    travel += Math.hypot(dx, dy)
    if (mode === 'disc') {
      const hit = hooks.projectToDisc(e.x, e.y)
      if (hit) {
        const pt = discPoint(hit.x, hit.y)
        hooks.turntable.move({ ...pt, atMs: e.time })
      }
      return mode
    }
    if (mode === 'orbit') {
      hooks.onOrbit?.(dx, dy, dt)
    }
    return mode
  }

  /** @param {{ id: number, x: number, y: number, time: number, cancel?: boolean }} e */
  function up(e) {
    if (!pointers.has(e.id)) return mode
    pointers.delete(e.id)
    if (mode === 'pinch') {
      if (pointers.size >= 2) {
        const p = pair()
        pinchDist = p.dist
        pinchX = p.x
        pinchY = p.y
      } else {
        mode = 'idle'
        activeId = null
        afterPinch = pointers.size > 0
      }
      return mode
    }
    if (e.id === activeId) {
      if (mode === 'disc') {
        if (e.cancel) {
          hooks.turntable.cancel(e.time)
        } else {
          hooks.turntable.release(e.time)
          if (travel < tapSlop) hooks.onTapDisc?.(e.x, e.y)
        }
      }
      mode = 'idle'
      activeId = null
    }
    if (pointers.size === 0) afterPinch = false
    return mode
  }

  return { down, move, up, mode: () => mode }
}
