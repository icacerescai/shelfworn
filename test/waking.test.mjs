import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHaste, createWaking } from '../src/waking.js'

/** Moves for some pictures at sixty a second. @param {ReturnType<typeof createWaking>} w @param {{ now: number }} clock @param {number} n @param {(step: number, i: number) => boolean} soon */
const move = (w, clock, n, soon) => Array.from({ length: n }, (_, i) => {
  const step = w.next((clock.now += 1000 / 60))
  w.done(step, soon(step, i))
  return step
})

test('a movement after a rest starts light, and is whole once the card answers soon', () => {
  const [w, clock] = [createWaking(), { now: 0 }]
  const asleep = (/** @type {number} */ _, /** @type {number} */ i) => i >= 24
  for (let round = 0; round < 3; round++) {
    const steps = move(w, clock, 60, asleep)
    assert.ok(steps.slice(0, 24).every((s) => s === 3))
    assert.ok(steps.slice(31).every((s) => s === 0), steps.join(' '))
    assert.deepEqual([...steps].sort((a, b) => b - a), steps, 'and never goes back')
    clock.now += 5000
  }
})

test('a card that is awake is whole after six pictures', () => {
  const [w, clock] = [createWaking(), { now: 0 }]
  assert.equal(move(w, clock, 60, () => true).filter(Boolean).length, 6)
  clock.now += 300
  assert.ok(move(w, clock, 10, () => false).every((s) => s === 0), 'a short pause is not a rest')
})

test('a card that is never soon gets whole pictures all the same', () => {
  const steps = move(createWaking(), { now: 0 }, 200, () => false)
  assert.equal(steps.at(-1), 0)
})

test('a movement that slows down is whole from there to its end, though it goes over and under', () => {
  const [w, clock] = [createWaking(), { now: 0 }]
  const go = (/** @type {number} */ far) => w.next((clock.now += 1000 / 60), far)
  assert.deepEqual([1.2, 3, 8, 3].map(go), [3, 3, 3, 3], 'from rest, it starts light however slow')
  assert.deepEqual([0.9, 1.1, 0.8, 2.5, 1.2, 0.3].map(go), [0, 0, 0, 0, 0, 0])
  assert.equal(go(9), 3, 'pushed again')
  go(0.2)
  clock.now += 5000
  assert.equal(go(1.2), 3)
})

test('what moves is hasty from its first picture, and whole again soon after it stops', () => {
  const haste = createHaste()
  assert.equal(haste.next(0), false, 'a still shelf is whole')
  assert.ok([5, 9, 30].every((far) => haste.next(far)))
  assert.deepEqual([0.2, 0.1, 0].map((far) => haste.next(far)), [true, true, false])
  assert.equal(haste.next(0), false)
})

test('a hand that slows down for a moment, or hardly moves, does not change how it is drawn', () => {
  const haste = createHaste()
  assert.equal(haste.next(1.4), false, 'so slow that the eye looks at it: it stays whole')
  haste.next(6)
  assert.ok([0.5, 0.3, 3, 0.8, 0.2, 2, 1.3, 1.1].every((far) => haste.next(far)))
})
