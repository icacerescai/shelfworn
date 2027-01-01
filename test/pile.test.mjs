import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pilePlace } from '../web/app/engine/pile.js'

const row = (/** @type {string} */ spelt) => [...spelt].map((c) => (c === 'b' ? 'book' : c === 'c' ? 'comic' : c === 'm' ? 'manga' : undefined))

test('with discs only, the entrance piles up where it was going to', () => {
  assert.equal(pilePlace(row('dddddddddddd'), 7), 7)
})

test('the five piled places are discs, the ones round the row included', () => {
  for (const spelt of ['ddddddddcdbddd', 'bddddddcdd', 'dddbdddcdddddm']) {
    const shelf = row(spelt)
    for (let wanted = 0; wanted < shelf.length; wanted++) {
      const at = pilePlace(shelf, wanted)
      for (const o of [-2, -1, 0, 1, 2]) assert.equal(shelf[(at + o + shelf.length) % shelf.length], undefined, `${spelt} from ${wanted}: ${at}`)
    }
  }
})

test('it piles up with a comic and a book as near as they can be', () => {
  // The only run of five discs between the comic at 2 and the book at 8 is centred on 5.
  assert.equal(pilePlace(row('ddcdddddbdddddddddddd'), 18), 5)
})

test('with no five discs together, the place is the one it was going to', () => {
  assert.equal(pilePlace(row('ddcddbdd'), 3), 3)
})
