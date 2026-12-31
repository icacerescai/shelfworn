// What the bar says of a file.
import assert from 'node:assert/strict'
import test from 'node:test'
import { qualityOf } from '../src/bar.js'

test('a file says its kind, and its bits and kilohertz only where they are more than those of a CD', () => {
  assert.equal(qualityOf({ codec: 'FLAC' }), 'FLAC')
  assert.equal(qualityOf({ codec: 'FLAC', bits: 24, hz: 96000 }), 'FLAC 24/96')
  assert.equal(qualityOf({ codec: 'ALAC', bits: 24, hz: 44100 }), 'ALAC 24/44.1')
  assert.equal(qualityOf(undefined), '')
})
