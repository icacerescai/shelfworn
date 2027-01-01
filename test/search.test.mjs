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

test('a plain letter finds ñ and the accented ones: the keyboard of a controller has none of them', () => {
  // The last name is written as some disks write it, the mark apart from its letter.
  const spanish = searchIndex([{ id: 'one', medium: /** @type {const} */ ('music'), names: ['Señal', 'Ñandú', 'Pingüino', 'Águila', 'corazón'.normalize('NFD')] }])
  for (const typed of ['n', 'senal', 'nandu', 'pinguino', 'aguila', 'corazon', 'ñandú']) assert.equal(search(spanish, typed, 'all').length, 1, typed)
})

test('combines the medium with the query and keeps the supplied order', () => {
  assert.deepEqual(ids(search(index, '', 'all')), ['album', 'comic', 'book'])
  assert.deepEqual(ids(search(index, 'o', 'comics')), ['comic'])
  assert.deepEqual(ids(search(index, 'o', 'books')), [])
})

test('discs and volumes come before any song, and of each what begins with what was typed before what only holds it', () => {
  const songs = searchIndex([
    { id: 'holds-song', medium: /** @type {const} */ ('music'), song: true, names: ['Deep Blue'] },
    { id: 'begins-song', medium: /** @type {const} */ ('music'), song: true, names: ['Blue Sky'] },
    { id: 'holds-disc', medium: /** @type {const} */ ('music'), names: ['Deep Blue', 'Somebody'] },
    { id: 'begins-comic', medium: /** @type {const} */ ('comics'), names: ['Amber', 'Blue Moon'] },
    { id: 'holds-book', medium: /** @type {const} */ ('books'), names: ['Out of the blue'] }
  ])
  assert.deepEqual(search(songs, 'blue', 'all').map(({ id }) => id), ['begins-comic', 'holds-disc', 'holds-book', 'begins-song', 'holds-song'])
})

test('case folding also matches final Greek sigma and German sharp s', () => {
  assert.equal(searchText('ΟΣ'), searchText('οσ'))
  assert.equal(searchText('Straße'), searchText('STRASSE'))
})

test('each word may be in any of the names, in any order; what holds the whole of it as typed comes first', () => {
  const across = searchIndex([
    { id: 'scattered', medium: /** @type {const} */ ('music'), names: ['Nights', 'Árbol Azul'] },
    { id: 'together', medium: /** @type {const} */ ('music'), names: ['Blue nights azul arbol'] }
  ])
  for (const typed of ['arbol nights', 'nights  ARBOL', 'azul nig']) assert.equal(search(across, typed, 'all').some(({ id }) => id === 'scattered'), true, typed)
  assert.deepEqual(search(across, 'azul arbol', 'all').map(({ id }) => id), ['together', 'scattered'])
  assert.deepEqual(search(across, 'arbol nowhere', 'all'), [])
})

test('a song is found with its artist or its record, and not by them alone', () => {
  const songs = searchIndex([{ id: 'song', medium: /** @type {const} */ ('music'), song: true, names: ['Harbour Lights', 'Made Up Band', 'Night Record'] }])
  for (const typed of ['band harbour', 'lights night record', 'harbour']) assert.equal(search(songs, typed, 'all').length, 1, typed)
  for (const typed of ['made up band', 'night record']) assert.equal(search(songs, typed, 'all').length, 0, typed)
})
