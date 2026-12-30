import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDirectionRepeater, createPresses, createRightStick, spendPress, watchControllers } from '../src/controller-input.js'

test('D-pad and left stick share a dead zone and controlled repeat without double steps', () => {
  const input = createDirectionRepeater()
  const buttons = Array(17).fill(false)
  assert.deepEqual(input.read(buttons, [0.3, 0], 0), [])
  assert.deepEqual(input.read(buttons, [0.8, 0], 1), [15])
  buttons[15] = true
  assert.deepEqual(input.read(buttons, [0.8, 0], 2), [])
  assert.deepEqual(input.read(buttons, [0.8, 0], 360), [])
  assert.deepEqual(input.read(buttons, [0.8, 0], 361), [15])
  assert.deepEqual(input.read(buttons, [0.8, 0], 480), [])
  assert.deepEqual(input.read(buttons, [0.8, 0], 481), [15])
  buttons[15] = false
  assert.deepEqual(input.read(buttons, [0, 0], 500), [])
  buttons[12] = true
  assert.deepEqual(input.read(buttons, [0, 0], 501), [12])
  input.reset()
  assert.deepEqual(input.read(buttons, [0, 0], 502), [12])
})

/** @returns {any} */
const pad = (/** @type {number[]} */ down = [], id = 'one', index = 0, /** @type {Record<number, number>} */ values = {}) => ({
  id, index, connected: true, axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) || (values[i] ?? 0) > 0.12, value: values[i] ?? 0 }))
})
const hits = (/** @type {{ hit: (i: number) => boolean }} */ read) => Array.from({ length: 17 }, (_, i) => i).filter(read.hit)

test('a button is one press however long it is held, and another pad brings nothing already pressed', () => {
  const presses = createPresses()
  assert.deepEqual(hits(presses.read(pad([0]))), [0], 'the press that made the pad known counts')
  assert.deepEqual(hits(presses.read(pad([0]))), [])
  assert.deepEqual(hits(presses.read(pad([0, 1], 'two', 1))), [], 'the pad that takes over was already holding them')
  assert.deepEqual(hits(presses.read(pad([], 'two', 1))), [])
  assert.deepEqual(hits(presses.read(pad([1], 'two', 1))), [1])
  assert.deepEqual(hits(presses.read(null)), [])
  assert.deepEqual(hits(presses.read(pad([1], 'two', 1))), [1], 'after none at all, a press is a press')
  // Two pads of one make say the same name: they are still two.
  assert.deepEqual(hits(presses.read(pad([1, 2], 'two', 0))), [])
})

test('what a pad holds as its reader opens was for whoever opened it', () => {
  const presses = createPresses(pad([0, 9]))
  assert.deepEqual(hits(presses.read(pad([0, 9]))), [])
  assert.deepEqual(hits(presses.read(pad([]))), [])
  assert.deepEqual(hits(presses.read(pad([0]))), [0])
})

test('a trigger that rests half way presses once', () => {
  const presses = createPresses()
  const at = (/** @type {number} */ v) => hits(presses.read(pad([], 'one', 0, { 7: v })))
  assert.deepEqual([at(0.13), at(0.49), at(0.55), at(0.3), at(0.5), at(0.3), at(0.1), at(0.6)], [[], [], [7], [], [], [], [], [7]])
  // A pad, or a check, that only says pressed.
  assert.deepEqual(hits(createPresses().read(pad([6]))), [6])
})

test('the right stick turns or sets the volume, never both, until it rests', () => {
  const stick = createRightStick()
  assert.deepEqual(stick.read(0.1, -0.1, 0), { turn: 0, volume: 0 })
  assert.deepEqual(stick.read(0.1, -0.9, 10), { turn: 0, volume: 1 }, 'up is louder')
  assert.deepEqual(stick.read(0.9, -0.3, 20), { turn: 0, volume: 0 }, 'gone sideways without resting: still the volume’s')
  assert.deepEqual(stick.read(0, 0, 30), { turn: 0, volume: 0 })
  const turned = stick.read(0.9, 0.5, 40)
  assert.ok(turned.turn > 0.5 && turned.volume === 0, 'sideways turns')
  assert.equal(stick.read(0.2, -0.95, 50).volume, 0, 'gone up without resting: still the turn’s')
  assert.equal(stick.read(0, 0, 60).turn, 0)
  assert.equal(stick.read(0, 0.9, 70).volume, -1, 'down is quieter')
})

test('a right stick held up or down goes on by steps, as the D-pad does', () => {
  const stick = createRightStick()
  const at = (/** @type {number} */ time, y = -0.9) => stick.read(0, y, time).volume
  assert.deepEqual([at(0), at(100), at(359), at(360), at(400), at(480)], [1, 0, 0, 1, 0, 1])
  assert.equal(at(490, -0.45), 0)
  assert.equal(at(500), 0, 'a tremble at the edge is not another push')
  assert.equal(at(510, 0.9), -1, 'the other way at once is another push')
  stick.reset()
  assert.equal(at(520), 1)
})

test('a right stick that no longer comes back to its middle still does both of its things', () => {
  const stick = createRightStick()
  assert.ok(stick.read(0.9, 0, 0).turn > 0)
  assert.equal(stick.read(0.24, 0, 10).turn, 0, 'it rests a little off the middle')
  assert.equal(stick.read(0.24, -0.9, 20).volume, 1)
})

test('a direction held as something opens does nothing there until it is let go', () => {
  const holding = pad([15])
  const input = createDirectionRepeater(holding)
  const buttons = holding.buttons.map((/** @type {{ pressed: boolean }} */ b) => b.pressed)
  assert.deepEqual([input.read(buttons, [0, 0], 0), input.read(buttons, [0, 0], 5000)], [[], []])
  assert.deepEqual(input.read(Array(17).fill(false), [0, 0], 5010), [])
  assert.deepEqual(input.read(buttons, [0, 0], 5020), [15])
})

test('the press that closes something is kept until that pad lets go, whatever another pad holds', () => {
  const [one, two] = [pad([1]), pad([0], 'two', 1)]
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  /** @type {FrameRequestCallback[]} */
  let frames = []
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => [one, two] } })
  Object.assign(globalThis, { window: new EventTarget(), requestAnimationFrame: (/** @type {FrameRequestCallback} */ fn) => frames.push(fn), cancelAnimationFrame: () => {} })
  const step = () => { const now = frames; frames = []; for (const fn of now) fn(0) }
  try {
    let reads = 0
    const stop = watchControllers(() => { reads++ })
    spendPress()
    step()
    step()
    assert.equal(reads, 0, 'kept while it is down')
    one.buttons[1] = { pressed: false, value: 0 }
    step()
    step()
    assert.ok(reads > 0, 'and given back though the second pad still holds a button')
    stop()
  } finally {
    Object.defineProperty(globalThis, 'navigator', /** @type {PropertyDescriptor} */ (before))
    for (const name of ['window', 'requestAnimationFrame', 'cancelAnimationFrame']) delete (/** @type {any} */ (globalThis))[name]
  }
})
