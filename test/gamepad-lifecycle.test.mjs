import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import * as input from '../src/controller-input.js'

/** @param {any[]} initial */
function harness(initial = []) {
  let pads = initial
  let next = 0
  const frames = new Map()
  const events = new EventTarget()
  const request = (/** @type {FrameRequestCallback} */ fn) => { const id = ++next; frames.set(id, fn); return id }
  const cancel = (/** @type {number} */ id) => frames.delete(id)
  const set = (/** @type {any[]} */ value, /** @type {string} */ event) => { pads = value; events.dispatchEvent(new Event(event)) }
  const step = () => { const pending = [...frames.values()]; frames.clear(); for (const fn of pending) fn(16) }
  return { events, request, cancel, getPads: () => pads, set, step, frames }
}

test('controller polling sleeps without a pad and follows connection changes', () => {
  assert.equal(typeof input.watchControllers, 'function')
  const h = harness()
  const seen = []
  let held = false
  let presses = 0
  input.watchControllers((time) => {
    seen.push(time)
    const pressed = Boolean(h.getPads().find((pad) => pad?.connected)?.buttons[0]?.pressed)
    if (pressed && !held) presses++
    held = pressed
  }, h)
  assert.equal(h.frames.size, 0)
  const one = { index: 0, id: 'one', connected: true, buttons: [{ pressed: true }] }
  h.set([one], 'gamepadconnected')
  assert.equal(h.frames.size, 1)
  h.step()
  assert.equal(seen.length, 1, 'the button that made the browser announce the controller is read')
  assert.equal(presses, 1)
  h.step()
  assert.equal(presses, 1, 'holding the first press does not repeat it')
  const two = { index: 1, id: 'two', connected: true, buttons: [] }
  h.set([one, two], 'gamepadconnected')
  assert.equal(h.frames.size, 1)
  h.set([null, two], 'gamepaddisconnected')
  h.step()
  assert.equal(h.frames.size, 1, 'the other controller keeps polling')
  h.set([], 'gamepaddisconnected')
  h.step()
  assert.equal(h.frames.size, 0)
  h.set([one], 'gamepadconnected')
  h.step()
  assert.equal(h.frames.size, 1, 'reconnection wakes polling')
})

test('a controller present before load is polled and first-run can stop on handover', () => {
  const h = harness([{ index: 0, id: 'one', connected: true }])
  let firstRun = true
  let calls = 0
  input.watchControllers(() => { calls++; return firstRun }, h)
  assert.equal(h.frames.size, 1)
  h.step()
  assert.equal(calls, 1)
  firstRun = false
  h.step()
  assert.equal(h.frames.size, 0)
  h.set([], 'gamepaddisconnected')
  h.set([{ index: 0, id: 'one', connected: true }], 'gamepadconnected')
  assert.equal(h.frames.size, 0, 'first-run does not restart after menu handover')
})

test('first-run and menu both use the controller lifecycle', async () => {
  for (const file of ['library.js', 'menu.js']) {
    const text = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8')
    assert.match(text, /watchControllers\(/, file)
  }
})

test('controller polling pauses when unfocused or hidden and wakes on the first frame back', () => {
  const one = { index: 0, id: 'one', connected: true, buttons: [{ pressed: false }] }
  const doc = Object.assign(new EventTarget(), { hidden: false, focused: true, hasFocus() { return this.focused } })
  const h = harness([one])
  let calls = 0
  let presses = 0
  input.watchControllers(() => {
    calls++
    if (h.getPads()[0]?.buttons[0]?.pressed) presses++
  }, { ...h, document: doc })
  assert.equal(h.frames.size, 1)
  h.step()
  assert.equal(calls, 1)
  assert.equal(h.frames.size, 1)

  // Unfocused window: stops immediately with zero frames queued.
  doc.focused = false
  h.events.dispatchEvent(new Event('blur'))
  assert.equal(h.frames.size, 0)
  h.step()
  assert.equal(calls, 1)

  // First press as soon as focus returns answers on the very next frame,
  // and tick must not call getPads() before read() (one-shot snapshots stay intact).
  let pulse = false
  const oneShot = () => {
    const pressed = pulse
    pulse = false
    return [{ ...one, buttons: [{ pressed }] }]
  }
  const h2 = harness([one])
  let seenOneShot = 0
  input.watchControllers(() => {
    if (oneShot()[0]?.buttons[0]?.pressed) seenOneShot++
  }, { ...h2, getPads: /** @type {any} */ (oneShot), document: doc })
  one.buttons[0].pressed = true
  doc.focused = true
  h.events.dispatchEvent(new Event('focus'))
  h2.events.dispatchEvent(new Event('focus'))
  pulse = true
  assert.equal(h.frames.size, 1)
  h.step()
  h2.step()
  assert.equal(presses, 1)
  assert.equal(seenOneShot, 1, 'read sees a one-shot press before tick checks connection state')

  // Hidden page: stops immediately, wakes immediately when visible again.
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(h.frames.size, 0)
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(h.frames.size, 1)

  // With no controller connected, focus and visibility changes schedule zero frames.
  h.set([], 'gamepaddisconnected')
  h.step()
  assert.equal(h.frames.size, 0)
  const before = calls
  doc.focused = false
  h.events.dispatchEvent(new Event('blur'))
  doc.focused = true
  h.events.dispatchEvent(new Event('focus'))
  doc.hidden = true
  doc.dispatchEvent(new Event('visibilitychange'))
  doc.hidden = false
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(h.frames.size, 0)
  assert.equal(calls, before)
})
