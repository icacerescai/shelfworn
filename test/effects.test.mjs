import assert from 'node:assert/strict'
import test from 'node:test'
import { effectsLevel, effectsOn, openingOn } from '../src/effects.js'

const from = (/** @type {Record<string, string>} */ kept) => (/** @type {string} */ key) => kept[key] ?? null

test('who never chose has the effects on, as loud as they go', () => {
  assert.equal(effectsOn(from({})), true)
  assert.equal(effectsLevel(from({})), 1)
})

test('off is off, and the volume is kept meanwhile', () => {
  const read = from({ touches: 'off', 'touch-volume': '0.4' })
  assert.equal(effectsOn(read), false)
  assert.equal(effectsLevel(read), 0.4)
})

test('the opening alone can be silent, and all of them off is the opening too', () => {
  assert.equal(openingOn(from({})), true)
  assert.deepEqual([openingOn(from({ 'opening-sound': 'off' })), effectsOn(from({ 'opening-sound': 'off' }))], [false, true])
  assert.equal(openingOn(from({ touches: 'off' })), false)
  assert.equal(openingOn(from({ touches: 'off', 'opening-sound': 'on' })), false)
})

test('what cannot be a volume is no sound, and never more than all of it', () => {
  assert.equal(effectsLevel(from({ 'touch-volume': 'loud' })), 0)
  assert.equal(effectsLevel(from({ 'touch-volume': '3' })), 1)
  assert.equal(effectsLevel(from({ 'touch-volume': '-1' })), 0)
})
