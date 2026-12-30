import assert from 'node:assert/strict'
import test from 'node:test'
import { createReopen, placeIn } from '../src/reopen.js'

/** A phone's memory, and a page that starts on it. */
function phone() {
  let kept = /** @type {string | null} */ (null)
  return (/** @type {boolean} */ returned) => createReopen({ returned, read: () => kept, write: (what) => { kept = what } })
}

test('the book is opened again after the system ended the page, and not after the person did', () => {
  const start = phone()
  start(false).reads('comic:1')
  assert.equal(start(true).start(), 'comic:1')
  const other = phone()
  other(false).reads('comic:1')
  assert.equal(other(false).start(), null)
  assert.equal(other(true).start(), null, 'what the person left is not kept for later')
})

test('a book that was shut is not opened again', () => {
  const start = phone()
  const page = start(false)
  page.reads('comic:1')
  page.reads(null)
  assert.equal(start(true).start(), null)
})

test('a book that ends the page twice leaves the shelf, until the person opens it again', () => {
  const start = phone()
  start(false).reads('comic:1')
  const second = start(true)
  assert.equal(second.start(), 'comic:1')
  second.reads(null) // it opens by itself: first it is in the hand
  second.reads('comic:1')
  assert.equal(start(true).start(), null)
  assert.equal(start(true).start(), null)
  const later = start(false)
  later.start()
  later.reads('comic:1')
  assert.equal(start(true).start(), 'comic:1')
})

test('shut and opened by the person, it counts anew', () => {
  const start = phone()
  start(false).reads('comic:1')
  const second = start(true)
  second.start()
  second.reads('comic:1')
  second.reads(null)
  second.reads('comic:1')
  assert.equal(start(true).start(), 'comic:1')
})

test('what is not ours is let be', () => {
  for (const kept of ['', '{', '3', '{"id":4}']) assert.equal(createReopen({ returned: true, read: () => kept, write() {} }).start(), null)
})

test('Settings is found where it was, and nothing that is not a place of it is', () => {
  assert.deepEqual(placeIn('{"id":"sound","top":40}'), { id: 'sound', top: 40 })
  assert.deepEqual(placeIn('{"id":null,"top":0}'), { id: null, top: 0 }, 'the list of a telephone')
  for (const not of ['', null, undefined, '{', '7', '{"id":3,"top":0}', '{"id":"sound"}']) assert.equal(placeIn(not), null)
})
