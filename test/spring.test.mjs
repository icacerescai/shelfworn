import assert from 'node:assert/strict'
import { test } from 'node:test'
import { come, restFor, PACE, pull, speedOf, THROW, stepOf } from '../src/spring.js'

/** Lets it go its way, sixty pictures a second. @param {number} at @param {number} speed @param {number} goal @param {number} pace */
function way(at, speed, goal, pace) {
  const all = [at]
  for (let i = 0; i < 600 && (at !== goal || speed); i++) {
    ;[at, speed] = come(at, speed, goal, 1 / 60, pace)
    all.push(at)
  }
  return all
}

test('what is on its way moves in the first picture, never goes past, and ends in the exact place', () => {
  for (const pace of Object.values(PACE)) {
    const all = way(0, 0, 1, pace)
    assert.ok(all[1] > 0, `nothing in the first picture at ${pace}`)
    assert.ok(all.every((v, i) => !i || v >= all[i - 1]) && all.at(-1) === 1, `it wobbles or does not arrive at ${pace}`)
  }
})

test('sent back half way, it bends its path: its speed does not change at once', () => {
  let [at, speed] = [0, 0]
  for (let i = 0; i < 10; i++) [at, speed] = pull(at, speed, 1, 1 / 60, PACE.out)
  const [next] = pull(at, speed, 0, 1 / 60, PACE.out)
  assert.ok(next > at, 'it turned round without slowing down first')
  assert.equal(way(at, speed, 0, PACE.out).at(-1), 0)
})

test('the same way at thirty pictures a second as at sixty', () => {
  const once = pull(0, 3, 1, 1 / 30, PACE.step)
  const twice = pull(...pull(0, 3, 1, 1 / 60, PACE.step), 1, 1 / 60, PACE.step)
  once.forEach((v, i) => assert.ok(Math.abs(v - twice[i]) < 1e-9))
})

test('a throw comes to rest at a place, on the side it was thrown to, and not farther than there is', () => {
  assert.equal(restFor(3.4, 0), 3)
  assert.equal(restFor(3.6, 0), 4)
  assert.equal(restFor(3.1, 2), 4) // the least throw goes one on
  assert.equal(restFor(2.9, -2), 2)
  assert.equal(restFor(3, 30), 9)
  assert.equal(restFor(0, 1000), THROW)
  // It goes on at the hand's speed and slows down to nothing just as it gets there.
  const all = way(0, 20, restFor(0, 20), PACE.glide)
  assert.ok(Math.abs(all[1] - 20 / 60) < 0.05, `the first picture went ${all[1]}`)
  assert.ok(Math.max(...all) < 4.02 && all.at(-1) === 4)
})

test('the speed of a hand is that of its last moments, and none once it has rested', () => {
  const trail = [0, 20, 40, 60, 80, 100, 120].map((time) => ({ x: Math.max(0, time - 40), y: 0, time }))
  assert.equal(speedOf(trail, 120).vx, 1)
  assert.equal(speedOf(trail, 230).vx, 0)
  assert.equal(speedOf([trail[0]], 0).vx, 0)
  // A busy phone: two places, a long way apart.
  assert.equal(speedOf([{ x: 0, y: 0, time: 0 }, { x: 50, y: 0, time: 100 }], 110).vx, 0.5)
})

test('a stall is not leapt over, and a computer that is always slow takes no longer than another', () => {
  assert.equal(stepOf(16, 16), 0.016)
  assert.equal(stepOf(900, 16), 0.05, 'one late picture')
  /** Seconds until a case is out, where each picture takes so many milliseconds. @param {number} ms */
  const takes = (ms) => {
    let [at, speed, was, n] = [0, 0, 0, 0]
    for (; at < 0.99; n++) {
      [at, speed] = come(at, speed, 1, stepOf(ms, was), PACE.out)
      was = ms
    }
    return (n * ms) / 1000
  }
  assert.ok(takes(150) < takes(16) + 0.3, `${takes(150)} s against ${takes(16)}`)
})
