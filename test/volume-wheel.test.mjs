// The wheel and the volume, with made-up controls: it is moved from its own control and from nowhere else.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { turnedOver } from '../src/parts.js'

function panel() {
  const all = new EventTarget()
  const [volume, list] = [{}, {}]
  /** @type {number[]} */
  const moved = []
  turnedOver(/** @type {any} */ ({ contains: (/** @type {unknown} */ e) => e === volume }), (by) => void moved.push(Math.round(by * 1000) / 1000), all)
  const wheel = (/** @type {unknown} */ over, /** @type {number} */ time, /** @type {object} */ how = {}) => {
    const e = Object.assign(new Event('wheel', { cancelable: true }), { deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, ...how })
    Object.defineProperty(e, 'timeStamp', { value: time })
    Object.defineProperty(e, 'target', { value: over })
    all.dispatchEvent(e)
    return e.defaultPrevented
  }
  return { moved, volume, list, wheel }
}

test('a notch of the wheel over the volume is 5 in 100, up is louder, and the panel under it stays', () => {
  const { moved, volume, wheel } = panel()
  assert.equal(wheel(volume, 1000, { deltaY: -100 }), true)
  assert.equal(wheel(volume, 1050, { deltaY: 100 }), true)
  assert.equal(wheel(volume, 1100, { deltaX: 100 }), true)
  assert.deepEqual(moved, [0.05, -0.05, 0.05])
})

test('over anything else the wheel leaves the volume alone, and so does the one with Ctrl, which is the size', () => {
  const { moved, volume, list, wheel } = panel()
  assert.equal(wheel(list, 1000, { deltaY: -100 }), false)
  assert.equal(wheel(volume, 2000, { deltaY: -100, ctrlKey: true }), false)
  assert.deepEqual(moved, [])
})

test('a turn that goes down a panel and comes by the volume goes on being for the panel', () => {
  const { moved, volume, list, wheel } = panel()
  wheel(list, 1000, { deltaY: 100 })
  for (const time of [1100, 1200, 1300]) assert.equal(wheel(volume, time, { deltaY: 100 }), false)
  assert.deepEqual(moved, [])
  assert.equal(wheel(volume, 1700, { deltaY: 100 }), true, 'another turn, begun on it, is for it')
  assert.deepEqual(moved, [-0.05])
})
