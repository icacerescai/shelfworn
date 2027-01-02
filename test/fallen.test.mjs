import assert from 'node:assert/strict'
import test from 'node:test'
import { fallenPage, tooMany } from '../desktop/fallen.mjs'

const MINUTE = 60000
test('a page that falls is opened again, unless it falls three times in five minutes', () => {
  assert.equal(tooMany([0]), false)
  assert.equal(tooMany([0, MINUTE]), false)
  assert.equal(tooMany([0, MINUTE, 2 * MINUTE]), true)
})
test('falls that are far apart never add up, however long the program is open', () => {
  assert.equal(tooMany(Array.from({ length: 50 }, (_, n) => n * 10 * MINUTE)), false)
})
test('what is shown then speaks the language of the system and leads back', () => {
  const page = (/** @type {string} */ locale) => decodeURIComponent(fallenPage('http://127.0.0.1:47810', locale))
  assert.match(page('es-AR'), /Probar de nuevo/)
  assert.match(page('ja-JP'), /再試行/)
  assert.match(page('fr'), /Try again/)
  assert.match(page('en-US'), /href="http:\/\/127\.0\.0\.1:47810\/"/)
})
