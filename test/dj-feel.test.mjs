import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BLUR_START_RATE,
  CATCH_LOW_RATE,
  HAPTIC_CATCH_MS,
  HAPTIC_GAP_MS,
  HAPTIC_REVERSE_MS,
  HUB_RADIUS,
  MAX_CASE_SINK,
  MAX_CASE_TILT,
  MAX_RATE,
  NOMINAL_SPEED,
  SECONDS_PER_TURN,
  TAU_BRAKE,
  TAU_UP,
  TURN,
  createDiscPointer,
  createReversalHaptics,
  createTurntable,
  discPoint,
  radialGain,
  radiansToSeconds,
  secondsToRadians
} from '../src/dj-feel.js'

/** Helper to check floating-point proximity. @param {number} actual @param {number} expected @param {number} eps @param {string} [label] */
function approx(actual, expected, eps, label = '') {
  assert.ok(Math.abs(actual - expected) <= eps, `${label}: expected ${expected} ± ${eps}, got ${actual}`)
}

test('scale & sign: one full clockwise turn equals 1.8 s of forward music', () => {
  approx(SECONDS_PER_TURN, 1.8, 1e-12)
  approx(radiansToSeconds(TURN), 1.8, 1e-12)
  approx(radiansToSeconds(-TURN / 2), -0.9, 1e-12)
  approx(secondsToRadians(1.8), TURN, 1e-12)

  const deck = createTurntable({ playing: true })
  const s = deck.step(1.8)
  approx(s.angle, TURN, 1e-10, 'one full turn in 1.8 s')
  approx(s.rate, 1, 1e-10, 'nominal rate = 1')
  assert.equal(s.phase, 'steady')

  // Clockwise coordinates from top (+y -> +x) produce positive angles matching Shelfworn uSpin.
  const top = discPoint(0, 0.8)
  const right = discPoint(0.8, 0)
  approx(top.angle, 0, 1e-12)
  approx(right.angle, Math.PI / 2, 1e-12)
})

test('touch brake slows a spinning disc exponentially under a still hand', () => {
  const deck = createTurntable({ playing: true })
  const res = deck.grab({ angle: 0, radius: 0.75, atMs: 0 })
  assert.equal(res.accepted, true)
  assert.equal(res.haptic, 'catch')

  const atTau = deck.step(TAU_BRAKE, TAU_BRAKE * 1000)
  approx(atTau.rate, Math.exp(-1), 0.01, '1/e speed at TAU_BRAKE')
  assert.equal(atTau.phase, 'braking')

  const atThreeTau = deck.step(TAU_BRAKE * 2, TAU_BRAKE * 3000)
  approx(atThreeTau.rate, Math.exp(-3), 0.01, '~5% speed at 3*TAU_BRAKE')

  const stopped = deck.step(0.15, 222)
  assert.equal(stopped.speed, 0)
  assert.equal(stopped.rate, 0)
  assert.equal(stopped.phase, 'scratching')
  // Total brake slip is small (~4.8 deg = 0.084 rad)
  approx(stopped.angle, NOMINAL_SPEED * TAU_BRAKE, 0.01, 'brake slip arc')
})

test('sticking to the hand: 1:1 angle tracking across +/-pi wraps and high-Hz slow drags', () => {
  /** @type {Array<[string, ...number[]]>} */
  const calls = []
  const deck = createTurntable({
    playing: true,
    speed: 0,
    deck: {
      grab: () => calls.push(['grab']),
      turn: (s, t) => calls.push(['turn', s, t]),
      release: () => calls.push(['release'])
    }
  })

  deck.grab({ angle: Math.PI - 0.1, radius: 0.8, atMs: 0 })
  // Drag +2.5 full clockwise turns in tiny 240 Hz increments (crosses +/-pi wrap multiple times).
  const totalAngle = TURN * 2.5
  const steps = 600
  for (let i = 1; i <= steps; i++) {
    const a = Math.PI - 0.1 + (totalAngle * i) / steps
    const wrapped = Math.atan2(Math.sin(a), Math.cos(a))
    deck.move({ angle: wrapped, radius: 0.8, atMs: (i * 1000) / 240 })
  }
  approx(deck.state().angle, totalAngle, 0.004, 'exact 1:1 unwrapped multi-turn angle')

  // Contract turns sum to exact signed music seconds for 2.5 turns = 4.5 s.
  const summedSeconds = calls.filter((c) => c[0] === 'turn').reduce((acc, c) => acc + c[1], 0)
  approx(summedSeconds, 4.5, 0.002, 'shared contract deltaSeconds sum')
  assert.equal(calls[0][0], 'grab')

  // Sub-pixel symmetric tremor around a still finger produces 0 movement.
  const before = deck.state().angle
  for (let i = 0; i < 20; i++) {
    const jitter = (i % 2 === 0 ? 1 : -1) * 0.002
    const lastWrapped = Math.atan2(Math.sin(Math.PI - 0.1 + totalAngle + jitter), Math.cos(Math.PI - 0.1 + totalAngle + jitter))
    deck.move({ angle: lastWrapped, radius: 0.8, atMs: 2600 + i * 10 })
  }
  assert.equal(deck.state().angle, before, 'symmetric micro-jitter does not drift disc')

  deck.release(2900)
  assert.equal(calls[calls.length - 1][0], 'release')
})

test('a finger at an even speed is let go at that speed, though Android says the time of the first of the places it puts together, and the last place', () => {
  // As a telephone said them: when, in milliseconds, and where, in degrees. The finger did 200 degrees a second, up to the end.
  const said = [[8, 7], [40, 13], [73, 20], [104, 23], [121, 30], [153, 33], [168, 43], [217, 46], [233, 53], [273, 60], [305, 67], [336, 73], [368, 80], [400, 87], [441, 90], [456, 96], [488, 103], [520, 110], [552, 117], [584, 123], [625, 126], [634, 133], [673, 137], [689, 147], [736, 153], [768, 160]]
  for (let last = 4; last <= said.length; last++) for (const times of [1, 2, -1]) {
    const deck = createTurntable({ speed: 0 })
    deck.grab({ angle: 0, atMs: 0 })
    for (const [ms, degrees] of said.slice(0, last)) deck.move({ angle: (times * degrees * TURN) / 360, atMs: ms })
    const { rate } = deck.release(said[last - 1][1] * 5 + 2)
    assert.ok(Math.abs(rate / times - 1) < 0.25, `${times} times, let go after ${last}: ${rate}`)
  }
})

test('spin-up on release accelerates smoothly from standstill to 1x along TAU_UP', () => {
  const deck = createTurntable({ playing: true, speed: 0 })
  deck.grab({ angle: 0, radius: 0.7, atMs: 0 })
  deck.release(100)

  const atTau = deck.step(TAU_UP)
  approx(atTau.rate, 1 - Math.exp(-1), 1e-4, '63.2% speed at TAU_UP')
  assert.equal(atTau.phase, 'catching')

  const atThreeTau = deck.step(TAU_UP * 2)
  approx(atThreeTau.rate, 1 - Math.exp(-3), 1e-4, '95% speed at 3*TAU_UP')

  const settled = deck.step(1.0)
  approx(settled.rate, 1, 1e-6, 'settled cleanly to 1x')
  assert.equal(settled.phase, 'steady')
})

test('flick, small backspin, strong backspin, and stop-and-lift drop', () => {
  // Small backspin (~-3x): coasts backward then catches smoothly forward to +1x.
  const back = createTurntable({ playing: true, speed: 0 })
  back.grab({ angle: 0, radius: 0.85, atMs: 0 })
  const backSpeed = -3.0 * NOMINAL_SPEED
  for (let ms = 8; ms <= 80; ms += 8) {
    back.move({ angle: backSpeed * (ms / 1000), radius: 0.85, atMs: ms })
  }
  const rel = back.release(84)
  assert.ok(rel.rate < -2.5 && rel.rate > -3.5, `backspin release rate expected ~-3x, got ${rel.rate}`)
  assert.equal(rel.phase, 'coasting')

  // Still moving backward 150 ms later
  const midBack = back.step(0.15)
  assert.ok(midBack.rate < 0, 'still spinning backward during coast')
  assert.ok(midBack.angle < rel.angle, 'angle moved further negative during backspin')

  // Eventually catches and settles to +1x
  const afterBack = back.step(1.2)
  approx(afterBack.rate, 1, 0.01, 'recovers to +1x after backspin')

  // Forward flick (+4x): coasts smoothly down to +1x.
  const fwd = createTurntable({ playing: true, speed: 0 })
  fwd.grab({ angle: 0, radius: 0.85, atMs: 0 })
  const fwdSpeed = 4.0 * NOMINAL_SPEED
  for (let ms = 8; ms <= 80; ms += 8) {
    fwd.move({ angle: fwdSpeed * (ms / 1000), radius: 0.85, atMs: ms })
  }
  const fwdRel = fwd.release(82)
  assert.ok(fwdRel.rate > 3.5 && fwdRel.rate <= MAX_RATE)
  const fwdMid = fwd.step(0.2)
  assert.ok(fwdMid.rate > 1.5 && fwdMid.rate < fwdRel.rate, 'forward flick decelerates smoothly')
  const fwdEnd = fwd.step(1.5)
  approx(fwdEnd.rate, 1, 0.01)

  // Stop-and-lift (> 50 ms idle after fast move): drops with 0 release speed, no accidental flick.
  const stopLift = createTurntable({ playing: true, speed: 0 })
  stopLift.grab({ angle: 0, radius: 0.8, atMs: 0 })
  for (let ms = 8; ms <= 48; ms += 8) {
    stopLift.move({ angle: -4 * NOMINAL_SPEED * (ms / 1000), radius: 0.8, atMs: ms })
  }
  const cleanDrop = stopLift.release(110) // 62 ms idle
  assert.equal(cleanDrop.rate, 0, 'stop-and-lift has zero flick')
})

test('frame-rate independence across 30 Hz, 60 Hz, 120 Hz, 144 Hz and single-step', () => {
  /** Simulates a backspin + recovery + case spring across different frame rates. @param {number} hz */
  function runAt(hz) {
    const deck = createTurntable({ playing: true, speed: -4.2 * NOMINAL_SPEED })
    // Grab briefly (exercises touch-brake + press spring), then release into strong backspin & catch.
    const free = createTurntable({ playing: true, speed: -4.2 * NOMINAL_SPEED })
    const total = 1.2
    const n = Math.round(total * hz)
    const dt = total / n
    for (let i = 0; i < n; i++) free.step(dt)

    // Also test grabbing + braking + spring yield.
    deck.grab({ angle: Math.PI / 4, radius: 0.8, x: 0.6, y: 0.5, atMs: 0 })
    const brakeTotal = 0.06
    const bn = Math.max(1, Math.round(brakeTotal * hz))
    const bdt = brakeTotal / bn
    for (let i = 0; i < bn; i++) deck.step(bdt, (i + 1) * bdt * 1000)

    return { free: free.state(), braked: deck.state() }
  }

  const ref = runAt(1) // exact single-step analytic reference!
  for (const hz of [30, 60, 90, 120, 144]) {
    const cur = runAt(hz)
    approx(cur.free.angle, ref.free.angle, 1e-6, `free angle @ ${hz}Hz`)
    approx(cur.free.speed, ref.free.speed, 1e-6, `free speed @ ${hz}Hz`)
    approx(cur.braked.angle, ref.braked.angle, 1e-6, `braked angle @ ${hz}Hz`)
    approx(cur.braked.speed, ref.braked.speed, 1e-6, `braked speed @ ${hz}Hz`)
    approx(cur.braked.caseTiltX, ref.braked.caseTiltX, 1e-6, `caseTiltX @ ${hz}Hz`)
    approx(cur.braked.caseTiltY, ref.braked.caseTiltY, 1e-6, `caseTiltY @ ${hz}Hz`)
    approx(cur.braked.caseSink, ref.braked.caseSink, 1e-6, `caseSink @ ${hz}Hz`)
  }
})

test('edge vs centre: full leverage on outer face, damped near hub, centre-crossing never flips by pi', () => {
  assert.equal(radialGain(0.95), 1)
  assert.equal(radialGain(0.36), 1)
  assert.ok(radialGain(0.24) > 0.35 && radialGain(0.24) < 1)
  assert.equal(radialGain(0.03), 0)

  // Initial grab inside spindle hole is rejected.
  const deck = createTurntable({ playing: true })
  assert.equal(deck.grab({ angle: 0, radius: HUB_RADIUS - 0.02, atMs: 0 }).accepted, false)

  // Compare equal angular sweep at outer rim vs inner ring.
  const outer = createTurntable({ playing: false, speed: 0 })
  outer.grab({ angle: 0, radius: 0.9, atMs: 0 })
  const outMove = outer.move({ angle: 0.5, radius: 0.9, atMs: 50 })

  const inner = createTurntable({ playing: false, speed: 0 })
  inner.grab({ angle: 0, radius: 0.2, atMs: 0 })
  const inMove = inner.move({ angle: 0.5, radius: 0.2, atMs: 50 })
  approx(outMove.deltaAngle, 0.5, 1e-9)
  assert.ok(inMove.deltaAngle > 0.15 && inMove.deltaAngle < 0.35, `inner ring damped, got ${inMove.deltaAngle}`)

  // Dragging straight across the centre (from +0.5 to -0.5 through 0) must NOT inject a pi jump!
  const cross = createTurntable({ playing: false, speed: 0 })
  const p0 = discPoint(0.5, 0)
  cross.grab({ ...p0, atMs: 0 })
  for (let i = 1; i <= 10; i++) {
    const x = 0.5 - i * 0.1 // crosses (0, 0) at i = 5
    const pt = discPoint(x, 0.001)
    cross.move({ ...pt, atMs: i * 16 })
  }
  assert.ok(Math.abs(cross.state().angle) < 0.4, `crossing hub did not flip by pi: got ${cross.state().angle}`)
})

test('visual feel: blur stays 0 at 1x, rises smoothly when fast; case yields under finger and springs back', () => {
  const deck = createTurntable({ playing: true })
  const steady = deck.step(0.016)
  assert.equal(steady.blur, 0, 'razor sharp at 1x')
  assert.ok(steady.shine > 0 && steady.shine < 0.5)

  // Fast backspin engages blur and flips shine sign.
  const fast = createTurntable({ playing: true, speed: -5.0 * NOMINAL_SPEED })
  const fs = fast.state()
  assert.ok(Math.abs(fs.rate) > BLUR_START_RATE)
  assert.ok(fs.blur > 0.5 && fs.blur < 1)
  assert.ok(fs.blurAngle < 0, 'blur direction matches reverse rotation')
  assert.ok(fs.shine < -0.5, 'shine lean flips on reverse')

  // Pressing bottom-right of disc yields case away from finger (+tiltY, +tiltX) and sinks it.
  deck.grab({ angle: 2.3, radius: 0.8, x: 0.7, y: -0.7, atMs: 100 })
  const pressed = deck.step(0.4, 500)
  approx(pressed.caseTiltY, 0.7 * MAX_CASE_TILT, 0.002)
  approx(pressed.caseTiltX, 0.7 * MAX_CASE_TILT, 0.002)
  approx(pressed.caseSink, MAX_CASE_SINK, 0.002)

  // Releasing springs case cleanly back to rest.
  deck.release(500)
  const relaxed = deck.step(0.8, 1300)
  approx(relaxed.caseTiltX, 0, 0.001)
  approx(relaxed.caseTiltY, 0, 0.001)
  approx(relaxed.caseSink, 0, 0.001)
})

test('Android reversal haptics: fires on catch and real reversals, respects gap and reduced motion', () => {
  /** @type {number[]} */
  const pulses = []
  const h = createReversalHaptics({ vibrate: (ms) => pulses.push(ms) })

  assert.equal(h.onGrab(1.0, 0), 'catch')
  assert.deepEqual(pulses, [HAPTIC_CATCH_MS])

  // Move forward > 0.04 rad then reverse after gap -> fires reversal tick.
  assert.equal(h.onMove(0.1, 20), null)
  assert.equal(h.onMove(-0.08, 20 + HAPTIC_GAP_MS), 'reverse')
  assert.deepEqual(pulses, [HAPTIC_CATCH_MS, HAPTIC_REVERSE_MS])

  // Reversing again inside refractory gap is suppressed (no motor buzz).
  assert.equal(h.onMove(0.08, 20 + HAPTIC_GAP_MS + 15), null)
  assert.equal(pulses.length, 2)

  // Tiny stroke (< 0.04 rad) followed by reversal is suppressed.
  h.onRelease()
  assert.equal(h.onMove(0.015, 300), null)
  assert.equal(h.onMove(-0.015, 380), null)
  assert.equal(pulses.length, 2)

  // Reduced motion silences all ticks.
  /** @type {number[]} */
  const muted = []
  const stillH = createReversalHaptics({ vibrate: (ms) => muted.push(ms), still: () => true })
  assert.equal(stillH.onGrab(1.0, 0), null)
  assert.equal(stillH.onMove(0.2, 20), null)
  assert.equal(stillH.onMove(-0.2, 120), null)
  assert.deepEqual(muted, [])
})

test('pointer arbitration: on-disc scratches, off-disc orbits, second finger cancels cleanly to pinch', () => {
  const deck = createTurntable({ playing: true })
  /** @type {string[]} */
  const events = []
  const ptr = createDiscPointer({
    turntable: deck,
    projectToDisc: (x, y) => {
      // Disc centred at (200, 200), radius 100
      const nx = (x - 200) / 100
      const ny = (200 - y) / 100
      return { x: nx, y: ny, onDisc: Math.hypot(nx, ny) <= 1 }
    },
    onOrbit: (dx, dy) => events.push(`orbit:${dx},${dy}`),
    onPinch: (scale) => events.push(`pinch:${scale.toFixed(2)}`),
    onTapDisc: () => events.push('tapDisc')
  })

  // Off-disc drag orbits the case without touching the turntable.
  assert.equal(ptr.down({ id: 1, x: 50, y: 200, time: 0 }), 'orbit')
  ptr.move({ id: 1, x: 80, y: 210, time: 16 })
  ptr.up({ id: 1, x: 80, y: 210, time: 32 })
  assert.deepEqual(events, ['orbit:30,10'])
  assert.equal(deck.state().grabbing, false)

  // On-disc scratch, interrupted by a 2nd finger -> cancels scratch with ZERO flick and enters pinch.
  events.length = 0
  assert.equal(ptr.down({ id: 2, x: 200, y: 120, time: 100 }), 'disc')
  assert.equal(deck.state().grabbing, true)
  ptr.move({ id: 2, x: 260, y: 150, time: 116 })
  ptr.move({ id: 2, x: 280, y: 200, time: 132 })
  assert.equal(ptr.down({ id: 3, x: 140, y: 260, time: 140 }), 'pinch')
  assert.equal(deck.state().grabbing, false, '2nd finger released disc cleanly')
  assert.equal(deck.state().rate, 0, '2nd finger cancel injected zero flick velocity')
  assert.ok(deck.step(0.1).rate > 0, 'disc glides smoothly back forward after pinch handoff')

  // Pinch moves fire onPinch, not scratch.
  const angleBeforePinch = deck.state().angle
  ptr.move({ id: 3, x: 100, y: 280, time: 160 })
  assert.ok(events.some((e) => e.startsWith('pinch:')))
  assert.equal(deck.state().angle, angleBeforePinch)

  // Lifting finger 3 leaves finger 2 down, guarded by afterPinch until all fingers lift.
  ptr.up({ id: 3, x: 100, y: 280, time: 180 })
  ptr.move({ id: 2, x: 290, y: 210, time: 200 })
  assert.equal(deck.state().grabbing, false)
  ptr.up({ id: 2, x: 290, y: 210, time: 220 })
  assert.equal(ptr.mode(), 'idle')
})

test('paused free-spin coasts smoothly to a stop and sync reconciles external rate', () => {
  const deck = createTurntable({ playing: false, speed: 0 })
  deck.grab({ angle: 0, radius: 0.8, atMs: 0 })
  for (let ms = 10; ms <= 60; ms += 10) {
    deck.move({ angle: 3 * NOMINAL_SPEED * (ms / 1000), radius: 0.8, atMs: ms })
  }
  const rel = deck.release(62)
  assert.ok(rel.rate > 2)
  assert.equal(rel.phase, 'coasting')
  const later = deck.step(2.5)
  assert.equal(later.speed, 0)
  assert.equal(later.phase, 'stopped')

  // Sync from audio engine sets position & rate when not grabbed, ignored while grabbed.
  deck.sync(0.9, 1)
  approx(deck.state().angle, Math.PI, 1e-9)
  approx(deck.state().rate, 1, 1e-9)
  deck.grab({ angle: 0, radius: 0.7, atMs: 3000 })
  deck.sync(3.6, 1)
  approx(deck.state().angle, Math.PI, 1e-9, 'sync ignored while hand holds disc')
  assert.ok(CATCH_LOW_RATE < 0)
})
