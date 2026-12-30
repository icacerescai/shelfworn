import assert from 'node:assert/strict'
import { test } from 'node:test'
import { begunWays, sideFrom, wayOf } from '../src/reading-side.js'

const said = new Map([['Turned', true]])
const volume = (/** @type {string} */ series, /** @type {boolean | null} */ rtl, id = series) => ({ id, series, rtl })

test('what was chosen for a series stays; then the side wanted for new ones; then what the file says', () => {
  for (const side of /** @type {const} */ (['auto', 'ltr', 'rtl'])) assert.equal(wayOf(volume('Turned', false), said, side), true)
  assert.deepEqual(['auto', 'ltr', 'rtl'].map((side) => wayOf(volume('Manga', true), said, sideFrom(side))), [true, false, true])
  assert.deepEqual(['auto', 'ltr', 'rtl'].map((side) => wayOf(volume('Comic', false), said, sideFrom(side))), [false, false, true])
  assert.deepEqual(['auto', 'ltr', 'rtl'].map((side) => wayOf(volume('Unknown', null), said, sideFrom(side))), [null, false, true], 'automatic asks when nothing says')
})

test('anything but a known choice is automatic', () => {
  assert.deepEqual([undefined, null, 'sideways', 'rtl'].map(sideFrom), ['auto', 'auto', 'auto', 'rtl'])
})

test('choosing for new ones leaves those already begun as they were read', () => {
  const volumes = [volume('Manga', true, 'a'), volume('Manga', true, 'b'), volume('Comic', false, 'c'), volume('Unread', true, 'd'), volume('Turned', false, 'e'), volume('Unknown', null, 'f')]
  const begun = new Set(['a', 'b', 'c', 'e', 'f'])
  assert.deepEqual(begunWays(volumes, begun, said, 'auto'), [['Manga', true], ['Comic', false]])
  assert.deepEqual(begunWays(volumes, begun, said, 'ltr'), [['Manga', false], ['Comic', false], ['Unknown', false]])
})
