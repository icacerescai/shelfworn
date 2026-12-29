import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { FILES, rareFor } from '../src/lettering.js'

test('the letters the app\'s face has in a file of their own are asked for by the records that have them, and by no other', () => {
  for (const words of ['Łódź', 'Işık', 'Dvořák', 'Ősz', 'Œuvres', 'Dvořák'.normalize('NFD'), 'Cœur', 'Ștefan']) assert.equal(rareFor(words).length, 1, words)
  for (const words of ['The Long Bridge', 'Canción del Mañana, ¿Qué?', 'Motörhead', 'Straße', 'Кино', '夜のドライブ', '']) assert.equal(rareFor(words).length, 0, words)
})

test('every face is where it is asked for', async () => {
  for (const [, file] of FILES) assert.equal((await readFile(new URL(`../public${file}`, import.meta.url))).subarray(0, 4).toString(), 'wOF2', file)
})
