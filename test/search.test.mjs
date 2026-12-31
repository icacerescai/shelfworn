import assert from 'node:assert/strict'
import { test } from 'node:test'
import { search, searchIndex, searchText } from '../src/search.js'

const entries = [
  { id: 'album', medium: /** @type {const} */ ('music'), names: ['Árbol Azul', 'Canción de luz'] },
  { id: 'comic', medium: /** @type {const} */ ('comics'), names: ['La serie', 'Tomo 2', 'Zoë'] },
  { id: 'book', medium: /** @type {const} */ ('books'), names: ['ΜΟΥΣΙΚΉ', '作者'] }
]
const index = searchIndex(entries)
const ids = (/** @type {typeof entries} */ results) => results.map(({ id }) => id)

test('finds any supplied name without case or accents, also within words and across scripts', () => {
  assert.deepEqual(ids(search(index, 'CANCION', 'all')), ['album'])
  assert.deepEqual(ids(search(index, 'zoe', 'all')), ['comic'])
  assert.deepEqual(ids(search(index, 'μουσικη', 'all')), ['book'])
  assert.deepEqual(ids(search(index, '作者', 'all')), ['book'])
  assert.deepEqual(ids(search(index, 'not here', 'all')), [])
})

test('combines the medium with the query and keeps the supplied order', () => {
  assert.deepEqual(ids(search(index, '', 'all')), ['album', 'comic', 'book'])
  assert.deepEqual(ids(search(index, 'o', 'comics')), ['comic'])
  assert.deepEqual(ids(search(index, 'o', 'books')), [])
})

test('case folding also matches final Greek sigma and German sharp s', () => {
  assert.equal(searchText('ΟΣ'), searchText('οσ'))
  assert.equal(searchText('Straße'), searchText('STRASSE'))
})
