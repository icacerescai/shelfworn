import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTray, TURNED } from '../src/tray.js'

const PICTURE = 1 / 60
/** Goes on until it is there. @param {ReturnType<typeof createTray>} tray @returns {number[]} where it was in each picture */
function rest(tray) {
  const seen = [tray.at]
  for (let n = 0; n < 200; n++) {
    const goes = tray.step(PICTURE)
    seen.push(tray.at)
    if (!goes) return seen
  }
  throw new Error('it never rests')
}
const steps = (/** @type {number[]} */ seen) => seen.slice(1).map((at, i) => at - seen[i])

test('it turns from one CD to the other and back, and starts and lands gently', () => {
  const tray = createTray()
  assert.deepEqual([tray.cd, tray.at, tray.rests], [0, TURNED[0], true])
  tray.turn(1, false)
  assert.equal(tray.cd, 1)
  const by = steps(rest(tray))
  assert.equal(tray.at, 1)
  assert.ok(by.every((step) => step >= 0), 'it does not go back on its way')
  assert.ok(Math.max(...by) < 0.03, `no picture skips a part of the turn: ${Math.max(...by)}`)
  assert.ok(by[0] < 0.001 && Number(by.at(-1)) < 0.001, `it starts and lands gently: ${by[0]}, ${by.at(-1)}`)
  tray.turn(0, false)
  rest(tray)
  assert.deepEqual([tray.cd, tray.at], [0, TURNED[0]])
})

test('turned again at any moment of a turn, it bends its path without a jerk and never stays half way', () => {
  for (let at = 0; at < 70; at++) {
    const tray = createTray()
    tray.turn(1, false)
    for (let n = 0; n < at; n++) tray.step(PICTURE)
    const before = tray.at
    tray.step(PICTURE)
    const speed = tray.at - before
    tray.turn(0, false)
    const seen = rest(tray)
    assert.ok(Math.abs(seen[1] - seen[0] - speed) < 0.006, `it keeps the speed it had, turned after ${at} pictures`)
    assert.ok(seen.every((v) => v >= 0 && v <= 1), 'it goes through neither the lid nor the case')
    assert.deepEqual([tray.cd, tray.at, tray.rests], [0, TURNED[0], true])
  }
})

test('under a mouse its edge comes up a little, towards the other side', () => {
  const tray = createTray()
  assert.equal(tray.lift(true, false), true)
  assert.equal(tray.lift(true, false), false, 'which is news once')
  rest(tray)
  assert.ok(tray.at > TURNED[0] && tray.at < TURNED[0] + 0.03 && tray.rests)
  tray.turn(1, false)
  rest(tray)
  assert.equal(tray.at, 1, 'turned, it lies flat')
  tray.lift(true, false)
  rest(tray)
  assert.ok(tray.at < 1 && tray.at > 0.97 && tray.rests)
  tray.lift(false, false)
  rest(tray)
  assert.equal(tray.at, 1)
})

test('for who asks for less motion it is there at once', () => {
  const tray = createTray()
  tray.turn(1, true)
  assert.deepEqual([tray.at, tray.step(PICTURE)], [1, false])
})
