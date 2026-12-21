import assert from 'node:assert/strict'
import { test } from 'node:test'
import { showDiscGauge, showFrontSpineLabel, showSideSpineLabel } from '../src/case-display.js'

test('the closed classic booklet hides disc overlays until the lid opens', () => {
  assert.equal(showDiscGauge(true, 0), false)
  assert.equal(showDiscGauge(true, 0.55), false)
  assert.equal(showDiscGauge(true, 0.56), true)
  assert.equal(showDiscGauge(false, 0), true)
})

test('single-disc classic cases show the label on one face, whichever faces the viewer', () => {
  assert.equal(showFrontSpineLabel(true, false, false), true)
  assert.equal(showSideSpineLabel(true, false, false), false)
  assert.equal(showFrontSpineLabel(true, false, true), false)
  assert.equal(showSideSpineLabel(true, false, true), true)
  assert.equal(showSideSpineLabel(true, true, false), true)
  assert.equal(showSideSpineLabel(false, false, false), true)
})
