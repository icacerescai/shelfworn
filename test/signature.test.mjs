import assert from 'node:assert/strict'
import test from 'node:test'
import { holdControllers, watchControllers } from '../src/controller-input.js'
import { hold } from '../src/signature.js'

/** A window with an app listening in it, and what reached the app. */
function page() {
  const target = new EventTarget()
  let skips = 0
  const { release } = hold(target, () => skips++)
  /** @type {string[]} */
  const reached = []
  for (const type of ['pointerdown', 'pointerup', 'click', 'wheel', 'keydown', 'keyup']) target.addEventListener(type, () => reached.push(type))
  const send = (/** @type {string} */ type, more = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), more)
    target.dispatchEvent(event)
    return event
  }
  return { send, reached, release, skips: () => skips }
}

test('a click skips it and does nothing else, also when it ends after the signature', () => {
  const { send, reached, release, skips } = page()
  assert.equal(send('pointerdown').defaultPrevented, true)
  assert.equal(skips(), 1)
  release()
  send('pointerup')
  send('click')
  assert.deepEqual(reached, [])
  for (const type of ['pointerdown', 'pointerup', 'click']) send(type)
  assert.deepEqual(reached, ['pointerdown', 'pointerup', 'click'], 'the next one is the app’s')
  assert.equal(skips(), 1)
})

test('a key skips it and does nothing else, however long it is held', () => {
  const { send, reached, release, skips } = page()
  send('keydown', { code: 'ArrowRight', key: 'ArrowRight' })
  assert.equal(skips(), 1)
  release()
  send('keydown', { code: 'ArrowRight', key: 'ArrowRight', repeat: true })
  send('keyup', { code: 'ArrowRight', key: 'ArrowRight' })
  assert.deepEqual(reached, [])
  send('keydown', { code: 'ArrowRight', key: 'ArrowRight' })
  send('keyup', { code: 'ArrowRight', key: 'ArrowRight' })
  assert.deepEqual(reached, ['keydown', 'keyup'])
})

test('the wheel waits without skipping, and the window’s own keys keep working', () => {
  const { send, reached, release, skips } = page()
  send('wheel')
  assert.equal(skips(), 0)
  assert.equal(send('keydown', { code: 'F5', key: 'F5' }).defaultPrevented, false)
  release()
  send('wheel')
  assert.deepEqual(reached, ['wheel'])
})

/** A controller, and somebody in the app who watches it: each `frame` is one look at it. */
function controller() {
  /** @type {FrameRequestCallback[]} */
  let waiting = []
  let down = false
  const environment = {
    events: new EventTarget(),
    document: null,
    getPads: () => [/** @type {Gamepad} */ (/** @type {unknown} */ ({ connected: true, buttons: [{ pressed: down }] }))],
    request: (/** @type {FrameRequestCallback} */ then) => waiting.push(then),
    cancel: () => {}
  }
  let skips = 0
  const { release } = holdControllers(() => skips++, environment)
  /** @type {boolean[]} */
  let seen = []
  watchControllers(() => void seen.push(down), environment)
  /** @param {boolean} pressed @returns {boolean[]} what the app saw of the button */
  const frame = (pressed) => {
    down = pressed
    seen = []
    const now = waiting
    waiting = []
    for (const then of now) then(0)
    return seen
  }
  return { frame, release, skips: () => skips }
}

test('a button of the controller skips it, and the app does not see it until it has been let go', () => {
  const { frame, release, skips } = controller()
  assert.deepEqual(frame(false), [])
  assert.deepEqual(frame(true), [])
  assert.deepEqual(frame(true), [])
  assert.equal(skips(), 1)
  release()
  assert.deepEqual(frame(true), [], 'still the press that skipped it')
  assert.deepEqual(frame(false), [false])
  assert.deepEqual(frame(true), [true], 'the next one is the app’s')
  assert.equal(skips(), 1)
})
