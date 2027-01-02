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

const still = { x: 0, y: 0, volume: 0 }

test('on the shelf the right stick is the volume, and a push that began sideways is not', () => {
  const stick = createRightStick()
  assert.deepEqual(stick.read(0.1, -0.1, 0), still)
  assert.deepEqual(stick.read(0.1, -0.9, 10), { x: 0, y: 0, volume: 1 }, 'up is louder')
  assert.deepEqual(stick.read(0, 0, 20), still)
  assert.deepEqual(stick.read(0.9, 0.3, 30), still, 'sideways does nothing')
  assert.deepEqual(stick.read(0.2, -0.95, 40), still, 'gone up without resting: not the volume')
  assert.deepEqual(stick.read(0, 0, 50), still)
  assert.equal(stick.read(0, 0.9, 60).volume, -1, 'down is quieter')
})

test('sideways brings a view closer only where that was asked for, and a push is one thing or the other', () => {
  const stick = createRightStick()
  const at = (/** @type {number} */ x, /** @type {number} */ y, closer = true) => stick.read(x, y, 0, false, closer)
  assert.deepEqual(at(1, 0.2), { x: 1, y: 0, volume: 0 })
  assert.ok(at(-0.5, 0).x < 0 && at(-0.5, 0).x > -1, 'slower the less it is pushed')
  assert.deepEqual(at(0.2, -0.95), { x: 0, y: 0, volume: 0 }, 'gone up without resting: not the volume')
  assert.deepEqual(at(0, 0), still)
  assert.deepEqual(at(0.3, -0.9), { x: 0, y: 0, volume: 1 }, 'up is still the volume')
  assert.deepEqual(at(0, 0), still)
  assert.deepEqual(at(1, 0, false), still)
})

test('with something in the hand it looks around, both ways at once and faster the further it is pushed', () => {
  const stick = createRightStick()
  const at = (/** @type {number} */ x, /** @type {number} */ y) => stick.read(x, y, 0, true)
  assert.deepEqual(at(0.3, 0.1), still, 'not yet a push')
  const half = at(0.5, -0.5)
  assert.ok(half.x > 0 && half.y < 0 && half.volume === 0, `${JSON.stringify(half)}`)
  const full = at(0.71, -0.71)
  assert.ok(full.x > half.x && full.y < half.y)
  assert.ok(Math.hypot(full.x, full.y) <= 1.0001)
  assert.ok(Math.hypot(at(1, -1).x, at(1, -1).y) <= 1.0001, 'a square gate goes no faster aslant')
  const up = at(0, -0.9)
  assert.ok(up.x === 0 && up.y < 0 && up.volume === 0, 'up and down is not the volume')
  assert.deepEqual(at(0.1, 0.2), still, 'at rest again')
})

test('what the stick does changes only once it has come back to the middle', () => {
  const stick = createRightStick()
  assert.equal(stick.read(0, -0.9, 0).volume, 1)
  // Something is taken out with the stick still pushed: it neither looks nor goes on as the volume.
  assert.deepEqual([stick.read(0, -0.9, 500, true), stick.read(0.9, 0, 600, true), stick.read(0.35, 0, 700, true)], [still, still, still])
  assert.deepEqual(stick.read(0, 0, 800, true), still)
  assert.ok(stick.read(0.9, 0, 900, true).x > 0)
  // And put back the same way.
  assert.deepEqual([stick.read(0.9, 0, 1000), stick.read(0, -0.9, 2000)], [still, still])
  assert.deepEqual(stick.read(0, 0, 2100), still)
  assert.equal(stick.read(0, -0.9, 2200).volume, 1)
  // Taken and put back with the stick at rest, there is nothing to wait for.
  stick.read(0, 0, 2300)
  assert.ok(stick.read(0, -0.9, 2400, true).y < 0)
})

test('a right stick held up or down goes on by steps, as the D-pad does', () => {
  const stick = createRightStick()
  const at = (/** @type {number} */ time, y = -0.9) => stick.read(0, y, time).volume
  assert.deepEqual([at(0), at(100), at(359), at(360), at(400), at(480)], [1, 0, 0, 1, 0, 1])
  assert.equal(at(490, -0.45), 0)
  assert.equal(at(500), 0, 'a tremble at the edge is not another push')
  assert.equal(at(510, 0.9), -1, 'the other way at once is another push')
  assert.equal(at(520), 1, 'and back again')
})

test('a right stick that no longer comes back to its middle still does both of its things', () => {
  const stick = createRightStick()
  assert.deepEqual(stick.read(0.9, 0, 0), still)
  assert.deepEqual(stick.read(0.24, 0, 10), still, 'it rests a little off the middle')
  assert.equal(stick.read(0.24, -0.9, 20).volume, 1)
  stick.read(0, 0, 30, true)
  assert.ok(stick.read(0.9, 0, 40, true).x > 0)
  assert.deepEqual(stick.read(0.24, 0, 50, true), still, 'and nothing creeps')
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
