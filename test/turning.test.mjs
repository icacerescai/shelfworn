import assert from 'node:assert/strict'
import { test } from 'node:test'
import { come, PACE } from '../src/spring.js'
import { stepTurn, stopTurn, turns } from '../src/turning.js'

const made = (/** @type {Partial<import('../src/turning.js').Turning>} */ more = {}) => ({ yaw: 0, pitch: 0, dyaw: 0, dpitch: 0, open: 0, openSpeed: 0, opening: false, settles: false, ...more })
const DT = 1 / 60
/** As the page does it: the lid, and then the turn. @param {ReturnType<typeof made>} c @param {number} seconds @param {{ held?: boolean, still?: boolean }} [how] */
function pass(c, seconds, { held = false, still = false } = {}) {
  let moves = false
  for (let t = 0; t < seconds; t += DT) {
    ;[c.open, c.openSpeed] = still ? [c.opening ? 1 : 0, 0] : come(c.open, c.openSpeed, c.opening ? 1 : 0, DT, PACE.lid)
    moves = stepTurn(c, DT, { held, still })
  }
  return moves
}

test('opened from any angle it comes to its front with its lid, by the short way', () => {
  for (const [yaw, pitch] of [[0.6, 0], [-1.5, 1.35], [3, -1], [-3.1, 0.4], [7, 0], [-20, 1]]) {
    const c = made({ yaw, pitch, opening: true })
    const near = Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw)))
    stepTurn(c, 0, { held: false, still: false })
    assert.ok(Math.abs(c.yaw) <= near + 1e-9, `${yaw}: not round the long way`)
    let last = Infinity
    while (c.open < 1) {
      pass(c, DT)
      assert.ok(Math.hypot(c.yaw, c.pitch) <= last, `${yaw}: it does not turn away on its way`)
      last = Math.hypot(c.yaw, c.pitch)
      if (c.open > 0.95) assert.ok(last < 0.3, `${yaw}: the lid is open and the case is still turned ${last}`)
    }
    assert.equal(pass(c, 0.5), false)
    assert.deepEqual([c.yaw, c.pitch], [0, 0])
  }
})

test('while it is open, or its lid is on its way, nothing turns it; shut again it does, from its front', () => {
  const c = made({ yaw: 1, opening: true })
  assert.equal(turns(c), false, 'from the touch that opens it')
  pass(c, 2)
  assert.equal(turns(c), false)
  c.opening = false
  assert.equal(turns(c), false, 'as the lid comes down')
  pass(c, 2)
  assert.deepEqual([turns(c), c.yaw, c.pitch], [true, 0, 0])
})

test('opened and shut again at once it ends straight, and not where that left it', () => {
  const c = made({ yaw: 3, pitch: 1, opening: true })
  pass(c, 0.15)
  c.opening = false
  assert.ok(Math.abs(c.yaw) > 0.5)
  pass(c, 3)
  assert.deepEqual([turns(c), c.yaw, c.pitch], [true, 0, 0])
})

test('a hand on it as it goes to its front neither stops it nor keeps it; shut, it does', () => {
  const c = made({ yaw: 2, opening: true })
  pass(c, 0.1, { held: true })
  const { dyaw } = c
  stopTurn(c)
  assert.equal(c.dyaw, dyaw)
  pass(c, 3, { held: true })
  assert.equal(c.yaw, 0)
  const shut = made({ dyaw: 2 })
  stopTurn(shut)
  assert.equal(shut.dyaw, 0)
})

test('shut, it goes on when the hand lets go and dies away where that leaves it', () => {
  const c = made({ yaw: 0.2, dyaw: 2 })
  pass(c, 0.2, { held: true })
  assert.equal(c.yaw, 0.2)
  assert.equal(pass(c, 4), false)
  assert.ok(c.yaw > 0.6 && c.yaw < 1)
})

test('with less motion it is at its front at once, and shut there too', () => {
  const c = made({ yaw: 2, pitch: -1, opening: true })
  stepTurn(c, DT, { held: false, still: true })
  assert.deepEqual([c.yaw, c.pitch], [0, 0])
  c.opening = false
  pass(c, DT, { still: true })
  assert.equal(turns(c), true)
})
