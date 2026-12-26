import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openingsOf, openingWith, placeOf, sidesOf, soundOf, startOf, wanted } from '../src/reader/book.js'

const seen = (/** @type {import('../src/reader/book.js').Opening[]} */ all) => all.map(({ before, after }) => [before, after])

test('a volume of 400 pages or more, or of text, sounds soft, and any other, or one nobody counted, sounds crisp', () => {
  assert.deepEqual([400, 1200].map((pages) => soundOf({ pages })), ['soft', 'soft'])
  assert.deepEqual([399, 32, 0, null, undefined].map((pages) => soundOf({ pages })), Array(5).fill('crisp'))
  assert.equal(soundOf({ pages: 90, text: true }), 'soft')
})

test('one page at a time, every page is an opening', () => {
  assert.deepEqual(seen(openingsOf(3)), [[null, 0], [null, 1], [null, 2]])
})

test('two at a time: the cover alone, then in twos, and what is left at the end alone', () => {
  assert.deepEqual(seen(openingsOf(6, { two: true })), [[null, 0], [1, 2], [3, 4], [5, null]])
})

test('a drawing over two is by itself, and what comes after it begins again', () => {
  assert.deepEqual(seen(openingsOf(8, { two: true, wide: new Set([4]) })), [[null, 0], [1, 2], [3, null], [4, 4], [5, 6], [7, null]])
})

test('finding out about a wide page farther back does not move the two that are being read', () => {
  const before = openingsOf(12, { two: true })
  const reading = before[openingWith(before, 7)]
  assert.deepEqual(reading, { before: 7, after: 8 })
  const after = openingsOf(12, { two: true, wide: new Set([2]), from: 7 })
  assert.deepEqual(after[openingWith(after, 7)], reading)
  assert.deepEqual([...new Set(seen(after).flat().filter((n) => n !== null))], Array.from({ length: 12 }, (_, n) => n), 'no page is lost')
})

test('a volume opens where it was left, and one that was finished from the first page', () => {
  assert.equal(startOf({ at: 87, pages: 200 }), 87)
  assert.equal(startOf({ at: 199, pages: 200 }), 0)
  assert.equal(startOf({ at: 0, pages: 1 }), 0)
  assert.equal(startOf({ at: 500, pages: 200 }), 0, 'the file has fewer pages than it had')
  assert.equal(startOf({ at: Number.NaN, pages: 200 }), 0)
})

test('with the last page in sight beside another, the volume is finished', () => {
  const two = openingsOf(5, { two: true })
  assert.equal(placeOf(two, 2, 5), 4)
  assert.equal(placeOf(two, 1, 5), 1)
})

test('a sheet has a page on each side', () => {
  const two = openingsOf(6, { two: true })
  assert.deepEqual(sidesOf(two, 0), { front: 0, back: 1 })
  assert.deepEqual(sidesOf(two, 1), { front: 2, back: 3 })
})

test('the page in sight is wanted first, then the next ones, on the side where the reader goes', () => {
  assert.deepEqual(wanted(openingsOf(20), 10, 1), [10, 11, 12, 9])
  assert.deepEqual(wanted(openingsOf(20), 10, -1), [10, 9, 8, 11])
  assert.deepEqual(wanted(openingsOf(20), 0, 1), [0, 1, 2])
})
