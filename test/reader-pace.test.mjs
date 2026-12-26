import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPace, LEVELS } from '../src/reader/pace.js'

const feed = (/** @type {ReturnType<typeof createPace>} */ pace, /** @type {number} */ many, /** @type {(i: number) => number} */ ms) => { for (let i = 0; i < many; i++) pace.took(ms(i)) }

test('a book whose pictures are on time keeps everything, also when one of them is late now and then', () => {
  const pace = createPace()
  feed(pace, 300, (i) => (i % 9 === 0 ? 70 : 16.7))
  assert.deepEqual(pace.now(), LEVELS[0])
})

test('where they are late it does with less, one step at a time, and what is only seen by looking for it goes first', () => {
  const pace = createPace()
  feed(pace, 14, () => 33)
  assert.deepEqual(pace.now(), { extras: false, part: 1 })
  feed(pace, 14, () => 28)
  assert.equal(pace.now().extras, false)
  assert.ok(pace.now().part < 1)
  feed(pace, 200, () => 50)
  assert.equal(pace.level(), LEVELS.length - 1, 'and there it stays')
})

test('with less, on time again, it does not go back up in the middle of a page', () => {
  const pace = createPace()
  feed(pace, 14, () => 33)
  feed(pace, 500, () => 16)
  assert.equal(pace.level(), 1)
})
