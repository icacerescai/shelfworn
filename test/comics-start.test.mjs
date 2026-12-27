import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startComics } from '../tools/comics/start.mjs'

test('the comic shelf is requested while the transition is idle', () => {
  /** @type {string[]} */
  const calls = []
  const cds = { state: { then: /** @type {(() => void) | null} */ (() => {}) }, comics: { state: () => ({ volumes: 25 }) }, showCollection: (/** @type {string} */ name) => { assert.equal(cds.state.then, null); calls.push(name) } }
  assert.equal(startComics(cds, { open: false }, 25), false)
  assert.deepEqual(calls, [])
  cds.state.then = null
  assert.equal(startComics(cds, { open: true }, 25), false)
  assert.equal(startComics(cds, { open: false }, 24), false)
  assert.equal(startComics(cds, { open: false }, 25), true)
  assert.deepEqual(calls, ['comics'])
})
