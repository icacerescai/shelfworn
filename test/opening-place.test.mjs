import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openingPlace } from '../web/app/engine/opening-place.js'

const row = (/** @type {string} */ spelt) => [...spelt].map((c) => (c === 'b' ? 'book' : c === 'c' ? 'comic' : c === 'm' ? 'manga' : undefined))

test('with discs only, the shelf opens where it was going to', () => {
  assert.equal(openingPlace(row('dddddddddddd'), 7), 7)
})

test('the five middle places are discs, the ones round the row included', () => {
  for (const spelt of ['ddddddddcdbddd', 'bddddddcdd', 'dddbdddcdddddm']) {
    const shelf = row(spelt)
    for (let wanted = 0; wanted < shelf.length; wanted++) {
      const at = openingPlace(shelf, wanted)
      for (const o of [-2, -1, 0, 1, 2]) assert.equal(shelf[(at + o + shelf.length) % shelf.length], undefined, `${spelt} from ${wanted}: ${at}`)
    }
  }
})

test('it opens with a comic and a book as near as they can be', () => {
  // The only run of five discs between the comic at 2 and the book at 8 is centred on 5.
  assert.equal(openingPlace(row('ddcdddddbdddddddddddd'), 18), 5)
})

test('with no five discs together, the place is the one it was going to', () => {
  assert.equal(openingPlace(row('ddcddbdd'), 3), 3)
})
