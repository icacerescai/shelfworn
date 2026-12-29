import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTaste } from '../src/reader/taste.js'

const USUAL = { size: 19, margin: 'medium', theme: 'light' }
const turn = () => new Promise((resolve) => setImmediate(resolve))
/** A storage that answers when it is told to, over what was saved. @param {any} saved */
function slow(saved) {
  /** @type {{ done: () => void, fail: () => void }[]} */
  const asked = []
  /** @type {any[]} */
  const written = []
  return {
    asked, written, saved: () => saved,
    get: () => new Promise((resolve, reject) => { const now = saved; asked.push({ done: () => resolve(now), fail: () => reject(new Error('The base does not answer')) }) }),
    put: async (/** @type {string} */ _, /** @type {any} */ value) => { written.push(value); saved = value }
  }
}

test('a change made before the saved ones are read keeps the others', async () => {
  const keep = slow({ size: 24, margin: 'wide', theme: 'dark' })
  const taste = createTaste(keep, 'text-tastes', USUAL, () => {})
  taste.read()
  taste.change({ theme: 'sepia' })
  taste.change({ size: 25 })
  assert.deepEqual(taste.now(), { size: 25, margin: 'medium', theme: 'sepia' }, 'what is asked for is seen at once')
  await turn()
  assert.deepEqual(keep.written, [], 'nothing is written over what was not read')
  keep.asked[0].done()
  await turn()
  assert.deepEqual(keep.saved(), { size: 25, margin: 'wide', theme: 'sepia' })
  assert.deepEqual(taste.now(), keep.saved())
})

test('a change with nobody having read reads first, and one after that is written at once', async () => {
  const keep = slow({ size: 24, margin: 'wide' })
  const taste = createTaste(keep, 'text-tastes', USUAL, () => {})
  taste.change({ size: 20 })
  assert.equal(keep.asked.length, 1)
  keep.asked[0].done()
  await turn()
  assert.deepEqual(keep.saved(), { size: 20, margin: 'wide', theme: 'light' })
  taste.change({ size: 21 })
  assert.equal(keep.saved().size, 21)
  assert.equal(keep.asked.length, 1)
})

test('a read that fails writes nothing, and the change is kept once one goes well', async () => {
  const keep = slow({ size: 24, margin: 'wide', theme: 'dark' })
  const taste = createTaste(keep, 'text-tastes', USUAL, () => {})
  taste.change({ size: 20 })
  keep.asked[0].fail()
  await turn()
  assert.deepEqual(keep.written, [])
  taste.read()
  keep.asked[1].done()
  await turn()
  assert.deepEqual(keep.saved(), { size: 20, margin: 'wide', theme: 'dark' })
})

test('read again, it has what the reader changed meanwhile', async () => {
  const keep = slow({ size: 24 })
  let drawn = 0
  const taste = createTaste(keep, 'text-tastes', USUAL, () => drawn++)
  taste.read()
  taste.read()
  assert.equal(keep.asked.length, 1, 'one read at a time')
  keep.asked[0].done()
  await turn()
  await keep.put('', { size: 30 })
  taste.read()
  keep.asked[1].done()
  await turn()
  assert.deepEqual([taste.now().size, drawn], [30, 2])
})
