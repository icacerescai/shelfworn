import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSkin, DEFAULT_SKIN, discLook, isSkin, needsRedraw, SKINS } from '../src/skin.js'

/** A storage that keeps one value, and what was written. @param {string | null} [kept] */
function memory(kept = null) {
  const store = { kept, writes: /** @type {string[]} */ ([]) }
  return { store, read: () => store.kept, write: (/** @type {string} */ name) => (store.kept = name, store.writes.push(name)) }
}

test('a new install has the translucent skin, which is the current look', () => {
  assert.deepEqual([...SKINS], ['translucent', 'classic'])
  assert.equal(DEFAULT_SKIN, 'translucent')
  assert.equal(createSkin(memory()).get(), 'translucent')
})

test('the skin chosen is kept, and is there again the next time', () => {
  const m = memory()
  const first = createSkin(m)
  assert.equal(first.set('classic'), true)
  assert.equal(m.store.kept, 'classic')
  assert.equal(createSkin(m).get(), 'classic')
})

test('what is kept that is no skin is left out, and so is a choice that is not one', () => {
  assert.equal(createSkin(memory('chrome')).get(), 'translucent')
  const m = memory('classic')
  const skin = createSkin(m)
  assert.equal(skin.set('chrome'), false)
  assert.equal(skin.set('classic'), false) // already
  assert.equal(skin.get(), 'classic')
  assert.deepEqual(m.store.writes, [])
  assert.ok(isSkin('translucent') && !isSkin('') && !isSkin(undefined))
})

test('whoever listens is told of each change, and only of changes, until it stops', () => {
  const skin = createSkin(memory())
  /** @type {string[]} */
  const told = []
  const stop = skin.on((name) => told.push(name))
  skin.set('classic')
  skin.set('classic')
  skin.set('translucent')
  stop()
  skin.set('classic')
  assert.deepEqual(told, ['classic', 'translucent'])
})

test('the classic skin prints the disc\'s own art, or plain silver without it, and never the cover; translucent always prints the cover', () => {
  assert.equal(discLook('classic', true), 'art')
  assert.equal(discLook('classic', false), 'silver')
  assert.equal(discLook('translucent', true), 'cover')
  assert.equal(discLook('translucent', false), 'cover')
})

test('disc art changes redraw the classic skin live without redrawing translucent', () => {
  const before = { hasCover: true, hasDiscArt: false }
  const after = { hasCover: true, hasDiscArt: true }
  assert.equal(needsRedraw(before, after, 'classic'), true)
  assert.equal(needsRedraw(after, before, 'classic'), true)
  assert.equal(needsRedraw(before, after, 'translucent'), false)
  assert.equal(needsRedraw({ hasCover: false, hasDiscArt: false }, { hasCover: true, hasDiscArt: false }, 'translucent'), true)
})
