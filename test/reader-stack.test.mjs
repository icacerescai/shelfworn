import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createStack, MOST, stackFrameTime } from '../src/reader/stack.js'

/** @param {ReturnType<typeof createStack>} stack @param {number} seconds */
const run = (stack, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) stack.step(dt) }
const inAir = (/** @type {ReturnType<typeof createStack>} */ stack) => stack.sheets().filter(({ edge }) => Math.abs(edge) < 1)

test('the thumb comes to rest in real time even when drawing has long gaps', () => {
  const stack = createStack()
  stack.set(200, 50)
  stack.touchEdge()
  for (let i = 0; i < 90; i++) {
    stack.slide(4.6 / 90)
    stack.step(1 / 60)
  }
  for (const elapsed of [0.12, 0.12, 0.11]) stack.step(stackFrameTime(elapsed, true))
  assert.equal(stack.place(), 55)
  assert.equal(inAir(stack).length, 0, 'a page is left in the air')
  assert.equal(stack.step(stackFrameTime(0.016, true)), false, 'it moves with the thumb still')
  assert.equal(stackFrameTime(0.12, false), 0.05, 'ordinary page motion stays bounded')
})

test('a slow thumb stops within 350 ms even when its last movements arrive together', () => {
  const stack = createStack()
  stack.set(200, 50)
  stack.touchEdge()
  for (let i = 0; i < 90; i++) {
    stack.slide(3.6 / 90)
    stack.step(1 / 60)
  }
  stack.slide(1)
  for (let i = 0; i < 21; i++) stack.step(1 / 60)
  assert.equal(stack.place(), 55)
  assert.equal(inAir(stack).length, 0, 'a page is left in the air')
  assert.equal(stack.step(1 / 60), false, 'it moves with the thumb still')
})

test('the edge of the page comes to the finger and stays under it', () => {
  const stack = createStack()
  stack.set(10, 3)
  assert.ok(stack.take(1, 0.8, 0.5))
  run(stack, 0.3)
  for (const at of [0.8, 0.3, -0.2, 0.6]) {
    stack.pull(at, 0)
    stack.step(1 / 60)
    assert.ok(Math.abs(inAir(stack)[0].edge - at) < 0.005)
  }
})

test('with a finger that does not move, nothing does', () => {
  const stack = createStack()
  stack.set(10, 3)
  stack.take(1, 0.8, 0.5)
  stack.pull(0.3, 0)
  run(stack, 0.6)
  assert.equal(stack.step(1 / 60), false)
})

test('let go, the page goes to the side it is nearer to, or where it was thrown', () => {
  for (const [at, speed, place] of [[0.3, 0, 3], [-0.3, 0, 4], [0.7, -3, 4], [-0.6, 3, 3]]) {
    const stack = createStack()
    stack.set(10, 3)
    stack.take(1, 0.9, 0.5)
    stack.pull(at, 0)
    run(stack, 0.3)
    stack.release(speed)
    assert.equal(stack.place(), place, `from ${at} at ${speed}`)
    run(stack, 0.6)
    assert.equal(inAir(stack).length, 0)
  }
})

test('a tap turns at once, is over in a quarter of a second, and none is lost', () => {
  const stack = createStack()
  stack.set(10, 0)
  for (let i = 1; i <= 4; i++) {
    assert.ok(stack.turn(1))
    assert.equal(stack.place(), i)
    run(stack, 0.05)
  }
  assert.ok(inAir(stack).length > 1, 'each waited for the one before')
  run(stack, 0.25)
  assert.equal(stack.step(1 / 60), false)
})

test('there is no page before the first nor after the last', () => {
  const stack = createStack()
  stack.set(3, 0)
  assert.equal(stack.turn(-1), false)
  assert.equal(stack.take(-1, 0, 0.5), false)
  stack.set(3, 2)
  assert.equal(stack.turn(1), false)
  // The last one gives a little under a finger, and falls back however hard it was thrown.
  assert.ok(stack.take(1, 0.9, 0.5))
  stack.pull(-1, 0)
  run(stack, 0.4)
  assert.ok(inAir(stack)[0].edge > 0.6)
  stack.release(-9)
  run(stack, 0.6)
  assert.equal(stack.place(), 2)
})

test('pages follow the thumb both ways and lie down where it stops', () => {
  const stack = createStack()
  stack.set(200, 50)
  stack.touchEdge()
  for (let i = 0; i < 30; i++) {
    stack.slide(1)
    stack.step(1 / 60)
  }
  assert.ok(stack.sheets().length > 4, 'they do not go by in a fan')
  run(stack, 0.5)
  assert.equal(stack.place(), 80)
  assert.equal(inAir(stack).length, 0)
  assert.equal(stack.step(1 / 60), false, 'it moves with the thumb still')
  for (let i = 0; i < 20; i++) {
    stack.slide(-1)
    stack.step(1 / 60)
  }
  run(stack, 0.5)
  assert.equal(stack.place(), 60)
  stack.leaveEdge()
  run(stack, 0.5)
  assert.equal(stack.place(), 60)
})

test('a page is under a slow thumb the whole way, and many small movements are worth a large one', () => {
  const stack = createStack()
  stack.set(200, 50)
  stack.touchEdge()
  for (let i = 0; i < 60; i++) {
    stack.slide(0.05)
    stack.step(1 / 60)
  }
  run(stack, 0.4)
  assert.equal(stack.place(), 53)
})

test('each page that goes by is told once', () => {
  let many = 0
  const stack = createStack({ passed: (n) => { many += n } })
  stack.set(200, 0)
  stack.touchEdge()
  for (let i = 0; i < 40; i++) {
    stack.slide(MOST / 60)
    stack.step(1 / 60)
  }
  run(stack, 0.5)
  assert.equal(many, stack.place())
})

test('sheets do not go through one another', () => {
  const stack = createStack()
  stack.set(200, 20)
  stack.touchEdge()
  for (let i = 0; i < 40; i++) {
    stack.slide(i < 20 ? 1.3 : -0.7)
    stack.step(1 / 60)
    const edges = stack.sheets().map(({ edge }) => edge)
    assert.deepEqual(edges, [...edges].sort((a, b) => a - b))
  }
})

test('with less movement asked for, nothing is ever in the air', () => {
  const stack = createStack({ still: () => true })
  stack.set(50, 10)
  stack.turn(1)
  assert.equal(inAir(stack).length, 0)
  stack.take(1, 0.9, 0.5)
  stack.pull(-0.5, 0)
  assert.equal(inAir(stack).length, 0)
  stack.release(0)
  assert.equal(stack.place(), 12)
  stack.touchEdge()
  stack.slide(5)
  run(stack, 0.5)
  assert.equal(inAir(stack).length, 0)
  assert.equal(stack.place(), 17)
})
